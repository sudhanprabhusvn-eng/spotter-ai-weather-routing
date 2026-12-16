"""Weather route evaluation service orchestrating routes, checkpoints, ETAs, Open-Meteo, and ranking."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone as dt_timezone

from apps.core.exceptions import InvalidWeatherRequestError
from apps.routing.providers.base import AlternativeRoutesResult, Coordinate, RouteResult
from apps.routing.services.checkpoints import (
    ALLOWED_CHECKPOINT_INTERVALS,
    generate_route_checkpoints,
)
from apps.routing.services.eta import (
    ETA_DISCLAIMER,
    ETA_METHOD,
    compute_checkpoints_with_etas,
)
from apps.routing.services.route_service import RouteOrchestrationService
from apps.weather.client import (
    UNIT_CONVERSION_DOCUMENTATION,
    MatchedCheckpointWeather,
    OpenMeteoWeatherClient,
    match_forecast_to_eta,
    round_weather_grid_coord,
)
from apps.weather.risk import (
    RANKING_CRITERIA,
    RISK_SCORE_SCALE,
    SEGMENT_MILEAGE_RULE,
    CheckpointRiskAssessment,
    RankedRouteEvaluation,
    RouteRiskSummary,
    assess_checkpoint_risk,
    rank_evaluated_routes,
    summarize_route_risk,
)

MAX_FORECAST_OFFSET_HOURS = 48.0


@dataclass(frozen=True, slots=True)
class EvaluatedCheckpoint:
    route_id: str
    sequence_number: int
    latitude: float
    longitude: float
    cumulative_distance_miles: float
    segment_distance_miles: float
    is_origin: bool
    is_destination: bool
    estimated_elapsed_minutes: float
    estimated_arrival_time: datetime
    estimated_arrival_utc: datetime
    weather: MatchedCheckpointWeather
    risk: CheckpointRiskAssessment


@dataclass(frozen=True, slots=True)
class WeatherRouteEvaluationResult:
    origin: Coordinate
    destination: Coordinate
    departure_time: datetime
    effective_departure_time: datetime
    forecast_offset_hours: float
    load_weight_lbs: float
    checkpoint_interval_miles: int
    profile: str
    requested_count: int
    returned_count: int
    has_three_routes: bool
    routing_provider: str
    routing_cached: bool
    routing_limitations: tuple[str, ...]
    weather_provider: str
    safe_route_available: bool
    recommendation_status: str
    recommended_route_id: str | None
    recommendation_message: str
    routes: tuple[RankedRouteEvaluation, ...]


class WeatherRouteEvaluationService:
    """Orchestrates multi-route generation, checkpoints, ETAs, Open-Meteo forecasts, and risk ranking."""

    def __init__(
        self,
        *,
        route_service: RouteOrchestrationService | None = None,
        weather_client: OpenMeteoWeatherClient | None = None,
    ) -> None:
        self.route_service = route_service or RouteOrchestrationService()
        self.weather_client = weather_client or OpenMeteoWeatherClient()

    def evaluate_routes(
        self,
        origin_address: str,
        destination_address: str,
        *,
        departure_time: datetime,
        load_weight_lbs: float,
        checkpoint_interval_miles: int = 25,
        forecast_offset_hours: float = 0.0,
        profile: str = "driving-hgv",
        route_count: int = 3,
    ) -> WeatherRouteEvaluationResult:
        if not isinstance(departure_time, datetime) or departure_time.tzinfo is None or departure_time.utcoffset() is None:
            raise InvalidWeatherRequestError("departure_time must be a timezone-aware datetime.")

        if (
            isinstance(forecast_offset_hours, bool)
            or not math.isfinite(forecast_offset_hours)
            or forecast_offset_hours < 0.0
            or forecast_offset_hours > MAX_FORECAST_OFFSET_HOURS
        ):
            raise InvalidWeatherRequestError("forecast_offset_hours must be between 0 and 48.")

        if isinstance(load_weight_lbs, bool) or not math.isfinite(load_weight_lbs) or load_weight_lbs < 0.0:
            raise InvalidWeatherRequestError("load_weight_lbs must be a finite non-negative number.")

        if isinstance(checkpoint_interval_miles, bool) or checkpoint_interval_miles not in ALLOWED_CHECKPOINT_INTERVALS:
            raise InvalidWeatherRequestError(
                f"checkpoint_interval_miles must be one of {ALLOWED_CHECKPOINT_INTERVALS}."
            )

        effective_departure_utc = departure_time.astimezone(dt_timezone.utc) + timedelta(
            hours=float(forecast_offset_hours)
        )
        effective_departure = effective_departure_utc.astimezone(departure_time.tzinfo)

        alt_routes: AlternativeRoutesResult = self.route_service.get_alternative_routes(
            origin_address,
            destination_address,
            count=route_count,
            profile=profile,
        )

        return self.evaluate_existing_routes(
            alt_routes,
            departure_time=departure_time,
            effective_departure_time=effective_departure,
            forecast_offset_hours=float(forecast_offset_hours),
            load_weight_lbs=float(load_weight_lbs),
            checkpoint_interval_miles=checkpoint_interval_miles,
        )

    def evaluate_existing_routes(
        self,
        alt_routes: AlternativeRoutesResult,
        *,
        departure_time: datetime,
        effective_departure_time: datetime,
        forecast_offset_hours: float,
        load_weight_lbs: float,
        checkpoint_interval_miles: int,
    ) -> WeatherRouteEvaluationResult:
        prepared: list[tuple[RouteResult, list, dict[int, object]]] = []
        all_points: list[tuple[float, float]] = []

        for route in alt_routes.routes:
            cp_res = generate_route_checkpoints(
                route_id=route.route_id,
                geometry=route.geometry,
                interval_miles=checkpoint_interval_miles,
                total_distance_miles=route.distance_miles,
            )
            etas = compute_checkpoints_with_etas(
                cp_res.checkpoints,
                departure_time=effective_departure_time,
                total_duration_minutes=route.duration_minutes,
                total_distance_miles=cp_res.total_distance_miles,
            )
            eta_by_seq = {eta.sequence_number: eta for eta in etas}
            prepared.append((route, list(cp_res.checkpoints), eta_by_seq))
            for cp in cp_res.checkpoints:
                all_points.append((cp.latitude, cp.longitude))

        weather_by_grid = self.weather_client.fetch_hourly_series_for_points(all_points)

        evaluated_items: list[tuple[RouteResult, RouteRiskSummary, tuple[EvaluatedCheckpoint, ...]]] = []

        for route, checkpoints, eta_by_seq in prepared:
            evaluated_cps: list[EvaluatedCheckpoint] = []
            assessments: list[CheckpointRiskAssessment] = []

            for cp in checkpoints:
                eta = eta_by_seq[cp.sequence_number]
                grid_coord = round_weather_grid_coord(cp.latitude, cp.longitude)
                series, units, cached = weather_by_grid[grid_coord]
                matched_weather = match_forecast_to_eta(
                    series,
                    eta.estimated_arrival_utc,
                    source_units=units,
                    cached=cached,
                )
                risk = assess_checkpoint_risk(
                    wind_mph=matched_weather.wind_speed_mph,
                    rain_in_per_hr=matched_weather.rain_in_per_hr,
                    snow_in_per_hr=matched_weather.snow_in_per_hr,
                    load_weight_lbs=load_weight_lbs,
                )
                assessments.append(risk)
                evaluated_cps.append(
                    EvaluatedCheckpoint(
                        route_id=cp.route_id,
                        sequence_number=cp.sequence_number,
                        latitude=cp.latitude,
                        longitude=cp.longitude,
                        cumulative_distance_miles=cp.cumulative_distance_miles,
                        segment_distance_miles=cp.segment_distance_miles,
                        is_origin=cp.is_origin,
                        is_destination=cp.is_destination,
                        estimated_elapsed_minutes=eta.estimated_elapsed_minutes,
                        estimated_arrival_time=eta.estimated_arrival_time,
                        estimated_arrival_utc=eta.estimated_arrival_utc,
                        weather=matched_weather,
                        risk=risk,
                    )
                )

            segment_pairs = [
                (
                    evaluated_cps[idx].segment_distance_miles,
                    max(
                        evaluated_cps[idx - 1].risk.load_adjusted_risk,
                        evaluated_cps[idx].risk.load_adjusted_risk,
                    ),
                )
                for idx in range(1, len(evaluated_cps))
            ]
            summary = summarize_route_risk(
                total_distance_miles=route.distance_miles,
                segment_distances_and_risks=segment_pairs,
                checkpoint_assessments=assessments,
            )
            evaluated_items.append((route, summary, tuple(evaluated_cps)))

        (
            ranked_routes,
            safe_available,
            rec_status,
            rec_route_id,
            rec_message,
        ) = rank_evaluated_routes(evaluated_items)

        return WeatherRouteEvaluationResult(
            origin=alt_routes.origin,
            destination=alt_routes.destination,
            departure_time=departure_time,
            effective_departure_time=effective_departure_time,
            forecast_offset_hours=forecast_offset_hours,
            load_weight_lbs=load_weight_lbs,
            checkpoint_interval_miles=checkpoint_interval_miles,
            profile=alt_routes.profile,
            requested_count=alt_routes.requested_count,
            returned_count=alt_routes.returned_count,
            has_three_routes=alt_routes.returned_count == 3,
            routing_provider=alt_routes.provider,
            routing_cached=alt_routes.cached,
            routing_limitations=alt_routes.limitations,
            weather_provider=self.weather_client.provider_name,
            safe_route_available=safe_available,
            recommendation_status=rec_status,
            recommended_route_id=rec_route_id,
            recommendation_message=rec_message,
            routes=tuple(ranked_routes),
        )


def build_methodology_metadata() -> dict[str, object]:
    return {
        "eta_method": ETA_METHOD,
        "eta_disclaimer": ETA_DISCLAIMER,
        "weather_unit_conversions": UNIT_CONVERSION_DOCUMENTATION,
        "risk_score_scale": RISK_SCORE_SCALE,
        "segment_mileage_rule": SEGMENT_MILEAGE_RULE,
        "ranking_criteria": list(RANKING_CRITERIA),
    }
