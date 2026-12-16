"""DRF view for Weather-Aware Truck Routing."""

from __future__ import annotations

from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.weather.risk import RISK_SCORE_SCALE
from apps.weather.services import WeatherRouteEvaluationService, build_methodology_metadata

from .serializers import (
    WeatherRouteEvaluateRequestSerializer,
    WeatherRouteEvaluateResponseSerializer,
)


class WeatherRouteEvaluateView(APIView):
    """Evaluate up to three alternative driving routes for weather and load-adjusted risk."""

    authentication_classes = []
    permission_classes = []

    @extend_schema(
        request=WeatherRouteEvaluateRequestSerializer,
        responses={200: WeatherRouteEvaluateResponseSerializer},
        summary="Evaluate truck routes with Open-Meteo weather and load risk rules",
    )
    def post(self, request: Request) -> Response:
        serializer = WeatherRouteEvaluateRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        v = serializer.validated_data
        result = WeatherRouteEvaluationService().evaluate_routes(
            v["start"]["address"],
            v["destination"]["address"],
            departure_time=v["departure_time"],
            load_weight_lbs=v["load_weight_lbs"],
            checkpoint_interval_miles=v["checkpoint_interval_miles"],
            forecast_offset_hours=v["forecast_offset_hours"],
            profile=v["profile"],
            route_count=v["count"],
        )

        return Response(
            {
                "success": True,
                "query": {
                    "origin": {
                        "latitude": result.origin.latitude,
                        "longitude": result.origin.longitude,
                    },
                    "destination": {
                        "latitude": result.destination.latitude,
                        "longitude": result.destination.longitude,
                    },
                    "departure_time": result.departure_time.isoformat(),
                    "effective_departure_time": result.effective_departure_time.isoformat(),
                    "forecast_offset_hours": result.forecast_offset_hours,
                    "load_weight_lbs": result.load_weight_lbs,
                    "checkpoint_interval_miles": result.checkpoint_interval_miles,
                    "profile": result.profile,
                },
                "routing": {
                    "provider": result.routing_provider,
                    "cached": result.routing_cached,
                    "requested_count": result.requested_count,
                    "returned_count": result.returned_count,
                    "has_three_routes": result.has_three_routes,
                    "limitations": list(result.routing_limitations),
                },
                "weather_provider": result.weather_provider,
                "recommendation": {
                    "safe_route_available": result.safe_route_available,
                    "status": result.recommendation_status,
                    "recommended_route_id": result.recommended_route_id,
                    "message": result.recommendation_message,
                    "ranking_priority": [
                        "Safe routes before No Travel routes",
                        "Fewest Severe miles",
                        "Fewest High miles",
                        "Lowest average risk",
                        "Shortest travel time",
                    ],
                },
                "methodology": build_methodology_metadata(),
                "routes": [
                    {
                        "rank": item.rank,
                        "is_recommended": item.is_recommended,
                        "is_safe": item.is_safe,
                        "travel_status": item.travel_status,
                        "route_id": item.route.route_id,
                        "summary": item.route.summary,
                        "strategy": item.route.strategy,
                        "distance_miles": round(item.route.distance_miles, 4),
                        "duration_minutes": round(item.route.duration_minutes, 4),
                        "geometry": item.route.geometry,
                        "risk_summary": {
                            "total_distance_miles": item.risk_summary.total_distance_miles,
                            "low_miles": item.risk_summary.low_miles,
                            "moderate_miles": item.risk_summary.moderate_miles,
                            "high_miles": item.risk_summary.high_miles,
                            "severe_miles": item.risk_summary.severe_miles,
                            "no_travel_miles": item.risk_summary.no_travel_miles,
                            "average_risk_score": item.risk_summary.average_risk_score,
                            "overall_risk": item.risk_summary.overall_risk.label,
                            "overall_risk_score": int(item.risk_summary.overall_risk),
                            "no_travel": item.risk_summary.no_travel,
                            "no_travel_reasons": list(item.risk_summary.no_travel_reasons),
                            "score_scale": RISK_SCORE_SCALE,
                        },
                        "checkpoints": [
                            {
                                "sequence_number": cp.sequence_number,
                                "route_id": cp.route_id,
                                "latitude": cp.latitude,
                                "longitude": cp.longitude,
                                "cumulative_distance_miles": cp.cumulative_distance_miles,
                                "segment_distance_miles": cp.segment_distance_miles,
                                "is_origin": cp.is_origin,
                                "is_destination": cp.is_destination,
                                "estimated_elapsed_minutes": cp.estimated_elapsed_minutes,
                                "estimated_arrival_time": cp.estimated_arrival_time.isoformat(),
                                "estimated_arrival_utc": cp.estimated_arrival_utc.isoformat().replace(
                                    "+00:00", "Z"
                                ),
                                "weather": {
                                    "forecast_timestamp": cp.weather.forecast_timestamp_utc.isoformat().replace(
                                        "+00:00", "Z"
                                    ),
                                    "wind_speed_mph": cp.weather.wind_speed_mph,
                                    "rain_in_per_hr": cp.weather.rain_in_per_hr,
                                    "snow_in_per_hr": cp.weather.snow_in_per_hr,
                                    "source_units": cp.weather.source_units,
                                    "cached": cp.weather.cached,
                                },
                                "risks": {
                                    "wind_risk": cp.risk.wind_risk.label,
                                    "wind_risk_score": int(cp.risk.wind_risk),
                                    "rain_risk": cp.risk.rain_risk.label,
                                    "rain_risk_score": int(cp.risk.rain_risk),
                                    "snow_risk": cp.risk.snow_risk.label,
                                    "snow_risk_score": int(cp.risk.snow_risk),
                                    "base_risk": cp.risk.base_risk.label,
                                    "base_risk_score": int(cp.risk.base_risk),
                                    "load_adjusted_risk": cp.risk.load_adjusted_risk.label,
                                    "load_adjusted_risk_score": int(cp.risk.load_adjusted_risk),
                                    "load_adjustment_applied": cp.risk.load_adjustment_applied,
                                    "no_travel": cp.risk.no_travel,
                                    "no_travel_reasons": list(cp.risk.no_travel_reasons),
                                    "explanation": cp.risk.explanation,
                                },
                            }
                            for cp in item.checkpoints
                        ],
                    }
                    for item in result.routes
                ],
            },
            status=status.HTTP_200_OK,
        )
