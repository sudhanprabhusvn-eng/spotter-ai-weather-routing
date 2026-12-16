"""Tests for Open-Meteo client, unit conversions, exact thresholds, load rules, ranking, and API."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone as dt_timezone

import httpx
import pytest
import respx
from rest_framework.test import APIClient

from apps.core.exceptions import WeatherDataUnavailableError
from apps.routing.providers.base import Coordinate, RouteResult
from apps.weather.client import (
    OpenMeteoWeatherClient,
    convert_rain_to_inches_per_hr,
    convert_snow_to_inches_per_hr,
    convert_wind_to_mph,
    match_forecast_to_eta,
)
from apps.weather.risk import (
    RISK_SCORE_SCALE,
    RiskLevel,
    RouteRiskSummary,
    assess_checkpoint_risk,
    classify_rain_risk,
    classify_snow_risk,
    classify_wind_risk,
    rank_evaluated_routes,
    summarize_route_risk,
)
from apps.weather.serializers import WeatherRouteEvaluateResponseSerializer


def test_open_meteo_unit_conversions() -> None:
    assert convert_wind_to_mph(40.2336, "km/h") == pytest.approx(25.0, abs=1e-3)
    assert convert_rain_to_inches_per_hr(25.4, "mm") == pytest.approx(1.0, abs=1e-4)
    assert convert_snow_to_inches_per_hr(2.54, "cm") == pytest.approx(1.0, abs=1e-4)


@pytest.mark.parametrize(
    ("wind", "expected"),
    [
        (24.99, RiskLevel.LOW),
        (25.0, RiskLevel.MODERATE),
        (34.99, RiskLevel.MODERATE),
        (35.0, RiskLevel.HIGH),
        (44.99, RiskLevel.HIGH),
        (45.0, RiskLevel.SEVERE),
        (54.99, RiskLevel.SEVERE),
        (55.0, RiskLevel.NO_TRAVEL),
    ],
)
def test_wind_thresholds(wind: float, expected: RiskLevel) -> None:
    assert classify_wind_risk(wind) == expected


@pytest.mark.parametrize(
    ("rain", "expected"),
    [
        (0.099, RiskLevel.LOW),
        (0.10, RiskLevel.MODERATE),
        (0.249, RiskLevel.MODERATE),
        (0.25, RiskLevel.HIGH),
        (0.499, RiskLevel.HIGH),
        (0.50, RiskLevel.SEVERE),
        (1.00, RiskLevel.SEVERE),
        (1.001, RiskLevel.NO_TRAVEL),
    ],
)
def test_rain_thresholds(rain: float, expected: RiskLevel) -> None:
    assert classify_rain_risk(rain) == expected


@pytest.mark.parametrize(
    ("snow", "expected"),
    [
        (0.499, RiskLevel.LOW),
        (0.50, RiskLevel.MODERATE),
        (0.999, RiskLevel.MODERATE),
        (1.00, RiskLevel.HIGH),
        (1.999, RiskLevel.HIGH),
        (2.00, RiskLevel.SEVERE),
        (3.00, RiskLevel.SEVERE),
        (3.001, RiskLevel.NO_TRAVEL),
    ],
)
def test_snow_thresholds(snow: float, expected: RiskLevel) -> None:
    assert classify_snow_risk(snow) == expected


def test_truck_load_adjustments_exact_boundaries() -> None:
    # Wind >= 55 -> No Travel for light and heavy loads
    assert assess_checkpoint_risk(wind_mph=55.0, rain_in_per_hr=0.0, snow_in_per_hr=0.0, load_weight_lbs=10000).no_travel is True

    # Wind 45-54 AND load > 30,000 lb -> No Travel (<= 30,000 stays Severe)
    r_30k = assess_checkpoint_risk(wind_mph=48.0, rain_in_per_hr=0.0, snow_in_per_hr=0.0, load_weight_lbs=30000)
    assert r_30k.load_adjusted_risk == RiskLevel.SEVERE and r_30k.no_travel is False
    r_31k = assess_checkpoint_risk(wind_mph=48.0, rain_in_per_hr=0.0, snow_in_per_hr=0.0, load_weight_lbs=30001)
    assert r_31k.load_adjusted_risk == RiskLevel.NO_TRAVEL and r_31k.no_travel is True

    # Wind 35-44 AND load > 40,000 lb -> Severe (<= 40,000 stays High)
    r_40k = assess_checkpoint_risk(wind_mph=38.0, rain_in_per_hr=0.0, snow_in_per_hr=0.0, load_weight_lbs=40000)
    assert r_40k.load_adjusted_risk == RiskLevel.HIGH
    r_41k = assess_checkpoint_risk(wind_mph=38.0, rain_in_per_hr=0.0, snow_in_per_hr=0.0, load_weight_lbs=40001)
    assert r_41k.load_adjusted_risk == RiskLevel.SEVERE and r_41k.load_adjustment_applied is True


def test_non_overlapping_mileage_and_ranking_priority() -> None:
    o = Coordinate(38.9, -77.0)
    d = Coordinate(40.7, -74.0)
    geom = {"type": "LineString", "coordinates": [[-77.0, 38.9], [-74.0, 40.7]]}

    def mk_route(rid: str, dur: float) -> RouteResult:
        return RouteResult(o, d, 160934.4, dur * 60, 100.0, dur, geom, "OpenRouteService", "driving-hgv", route_id=rid)

    s_rec = summarize_route_risk(
        total_distance_miles=100.0,
        segment_distances_and_risks=[(50.0, RiskLevel.LOW), (50.0, RiskLevel.MODERATE)],
        checkpoint_assessments=[],
    )
    assert s_rec.low_miles + s_rec.moderate_miles == pytest.approx(100.0)
    assert s_rec.average_risk_score == pytest.approx(1.5)

    s_severe = RouteRiskSummary(100.0, 75.0, 0.0, 0.0, 25.0, 0.0, 1.75, RiskLevel.SEVERE, False, ())
    s_unsafe = RouteRiskSummary(100.0, 100.0, 0.0, 0.0, 0.0, 0.0, 1.0, RiskLevel.NO_TRAVEL, True, ("Wind >= 55 mph",))

    ranked, safe_avail, status, rec_id, _ = rank_evaluated_routes([
        (mk_route("r-unsafe", 90.0), s_unsafe, ()),
        (mk_route("r-severe", 100.0), s_severe, ()),
        (mk_route("r-safe", 150.0), s_rec, ()),
    ])
    assert safe_avail is True
    assert status == "SAFE_ROUTE_RECOMMENDED"
    assert rec_id == "r-safe"
    assert [r.route.route_id for r in ranked] == ["r-safe", "r-severe", "r-unsafe"]
    assert ranked[2].is_safe is False

    # All No Travel never recommends any route as safe
    _, all_safe, all_status, all_rec, _ = rank_evaluated_routes([(mk_route("r-u", 90.0), s_unsafe, ())])
    assert all_safe is False and all_status == "NO_SAFE_ROUTE_AVAILABLE" and all_rec is None


@pytest.mark.django_db
@respx.mock
def test_open_meteo_per_hour_null_resilience() -> None:
    respx.get("https://api.open-meteo.com/v1/forecast").mock(
        return_value=httpx.Response(
            200,
            json={
                "hourly_units": {"wind_speed_10m": "km/h", "rain": "mm", "snowfall": "cm"},
                "hourly": {
                    "time": ["2026-12-16T12:00", "2026-12-16T13:00"],
                    "wind_speed_10m": [16.09344, None],
                    "rain": [0.0, 0.0],
                    "snowfall": [0.0, 0.0],
                },
            },
        )
    )
    batch = OpenMeteoWeatherClient().fetch_hourly_series_for_points([(38.9, -77.0)])
    series, units, cached = batch[(38.9, -77.0)]

    valid = match_forecast_to_eta(
        series,
        datetime(2026, 12, 16, 12, 15, tzinfo=dt_timezone.utc),
        source_units=units,
        cached=cached,
    )
    assert valid.wind_speed_mph == pytest.approx(10.0, abs=1e-2)

    with pytest.raises(WeatherDataUnavailableError):
        match_forecast_to_eta(
            series,
            datetime(2026, 12, 16, 13, 0, tzinfo=dt_timezone.utc),
            source_units=units,
            cached=cached,
        )


def _hourly_block(*, wind_kmh: float, rain_mm: float, snow_cm: float) -> dict:
    base = datetime(2026, 12, 16, 0, 0)
    times = [(base + timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M") for h in range(72)]
    return {
        "hourly_units": {"wind_speed_10m": "km/h", "rain": "mm", "snowfall": "cm"},
        "hourly": {
            "time": times,
            "wind_speed_10m": [wind_kmh] * 72,
            "rain": [rain_mm] * 72,
            "snowfall": [snow_cm] * 72,
        },
    }


@pytest.mark.django_db
@respx.mock
def test_weather_evaluate_api_end_to_end_ranking_and_schema(settings) -> None:
    settings.ORS_API_KEY = "test-key"
    respx.post("https://geocoding.geo.census.gov/geocoder/locations/addressbatch").mock(
        return_value=httpx.Response(
            200,
            text="\n".join([
                '"0","4600 Silver Hill Road, Washington, DC 20233","Match","Exact","4600 SILVER HILL RD","-76.92743,38.845985","1","L"',
                '"1","350 Fifth Avenue, New York, NY 10118","Match","Exact","350 5TH AVE","-73.985428,40.748817","2","R"',
            ]),
        )
    )
    respx.post("https://api.heigit.org/openrouteservice/v2/directions/driving-hgv/geojson").mock(
        side_effect=[
            httpx.Response(200, json={"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": {"type": "LineString", "coordinates": [[-76.92743, 38.845985], [-75.5, 39.75], [-73.985428, 40.748817]]}, "properties": {"summary": {"distance": 321868.8, "duration": 10800.0}}}]}),
            httpx.Response(200, json={"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": {"type": "LineString", "coordinates": [[-76.92743, 38.845985], [-75.8, 39.95], [-73.985428, 40.748817]]}, "properties": {"summary": {"distance": 354055.68, "duration": 13200.0}}}]}),
            httpx.Response(200, json={"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": {"type": "LineString", "coordinates": [[-76.92743, 38.845985], [-75.1, 39.35], [-73.985428, 40.748817]]}, "properties": {"summary": {"distance": 337962.24, "duration": 12000.0}}}]}),
        ]
    )

    def _weather(request: httpx.Request) -> httpx.Response:
        lats = [float(v) for v in request.url.params["latitude"].split(",")]
        lons = [float(v) for v in request.url.params["longitude"].split(",")]
        items = []
        for lat, lon in zip(lats, lons, strict=True):
            if abs(lat - 39.35) < 0.3 and abs(lon - (-75.1)) < 0.3:
                items.append(_hourly_block(wind_kmh=20.0, rain_mm=0.0, snow_cm=8.89))  # No Travel snow
            elif abs(lat - 39.75) < 0.3 and abs(lon - (-75.5)) < 0.3:
                items.append(_hourly_block(wind_kmh=64.37376, rain_mm=0.0, snow_cm=0.0))  # 40 mph High -> Severe for 45k lb
            else:
                items.append(_hourly_block(wind_kmh=16.09344, rain_mm=0.0, snow_cm=0.0))
        return httpx.Response(200, json=items if len(items) > 1 else items[0])

    respx.get("https://api.open-meteo.com/v1/forecast").mock(side_effect=_weather)

    resp = APIClient().post(
        "/api/v1/weather/routes/evaluate/",
        data={
            "start": {"address": "4600 Silver Hill Road, Washington, DC 20233"},
            "destination": {"address": "350 Fifth Avenue, New York, NY 10118"},
            "departure_time": "2026-12-16T08:00:00-05:00",
            "forecast_offset_hours": 24,
            "load_weight_lbs": 45000,
            "checkpoint_interval_miles": 50,
        },
        format="json",
    )
    assert resp.status_code == 200
    body = resp.json()
    assert WeatherRouteEvaluateResponseSerializer(data=body).is_valid()
    assert body["recommendation"]["safe_route_available"] is True
    r1, r2, r3 = body["routes"]
    assert r1["strategy"] == "ors_shortest" and r1["is_recommended"] is True
    assert r2["strategy"] == "ors_recommended" and r2["risk_summary"]["severe_miles"] > 0.0
    assert r3["strategy"] == "ors_via_corridor_side_a" and r3["is_safe"] is False
    assert r1["risk_summary"]["score_scale"] == RISK_SCORE_SCALE


@pytest.mark.django_db
@respx.mock
def test_open_meteo_batch_cache_upsert_inserts_and_updates_conflicts() -> None:
    from django.utils import timezone
    from apps.weather.models import WeatherForecastCache

    route_mock = respx.get("https://api.open-meteo.com/v1/forecast").mock(
        side_effect=[
            httpx.Response(
                200,
                json=[
                    _hourly_block(wind_kmh=16.0, rain_mm=0.0, snow_cm=0.0),
                    _hourly_block(wind_kmh=24.0, rain_mm=0.0, snow_cm=0.0),
                ],
            ),
            httpx.Response(
                200,
                json=[
                    _hourly_block(wind_kmh=32.0, rain_mm=0.0, snow_cm=0.0),
                    _hourly_block(wind_kmh=40.0, rain_mm=0.0, snow_cm=0.0),
                ],
            ),
        ]
    )

    client = OpenMeteoWeatherClient(cache_ttl_minutes=30)
    pts = [(40.71, -74.01), (42.36, -71.06)]
    first = client.fetch_hourly_series_for_points(pts)
    assert route_mock.call_count == 1
    assert first[(40.71, -74.01)][2] is False
    assert WeatherForecastCache.objects.count() == 2

    # Second read within TTL hits cache without calling Open-Meteo
    cached_hit = client.fetch_hourly_series_for_points(pts)
    assert route_mock.call_count == 1
    assert cached_hit[(40.71, -74.01)][2] is True

    # Expire entries and verify batch upsert updates existing rows cleanly on conflict
    WeatherForecastCache.objects.all().update(expires_at=timezone.now() - timedelta(minutes=1))
    refreshed = client.fetch_hourly_series_for_points(pts)
    assert route_mock.call_count == 2
    assert WeatherForecastCache.objects.count() == 2
    assert refreshed[(40.71, -74.01)][2] is False
