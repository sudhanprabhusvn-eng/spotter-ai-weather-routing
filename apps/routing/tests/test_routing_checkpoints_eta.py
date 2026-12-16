"""Unit and API tests for ORS alternatives, 10/25/50-mile checkpoints, and DST-safe ETAs."""

from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

import httpx
import pytest
import respx
from rest_framework.test import APIClient

from apps.core.exceptions import RoutingProviderError
from apps.routing.providers.base import Coordinate
from apps.routing.providers.openrouteservice import OpenRouteServiceProvider
from apps.routing.services.checkpoints import generate_route_checkpoints
from apps.routing.services.eta import compute_checkpoints_with_etas


def _ors_feature(coords: list[list[float]], *, distance_m: float, duration_s: float) -> dict:
    return {
        "type": "Feature",
        "geometry": {"type": "LineString", "coordinates": coords},
        "properties": {"summary": {"distance": distance_m, "duration": duration_s}},
    }


@respx.mock
def test_ors_short_corridor_and_long_corridor_return_three_genuine_routes(settings) -> None:
    settings.ORS_API_KEY = "test-key"
    origin = Coordinate(latitude=38.845985, longitude=-76.92743)
    dest = Coordinate(latitude=40.748817, longitude=-73.985428)

    mock = respx.post(
        "https://api.heigit.org/openrouteservice/v2/directions/driving-hgv/geojson"
    ).mock(
        side_effect=[
            httpx.Response(
                200,
                json={
                    "type": "FeatureCollection",
                    "features": [
                        _ors_feature(
                            [[-76.92743, 38.845985], [-75.5, 39.75], [-73.985428, 40.748817]],
                            distance_m=362102.4,
                            duration_s=14400.0,
                        )
                    ],
                },
            ),
            httpx.Response(
                200,
                json={
                    "type": "FeatureCollection",
                    "features": [
                        _ors_feature(
                            [[-76.92743, 38.845985], [-75.8, 39.95], [-73.985428, 40.748817]],
                            distance_m=349227.6,
                            duration_s=16200.0,
                        )
                    ],
                },
            ),
            httpx.Response(
                200,
                json={
                    "type": "FeatureCollection",
                    "features": [
                        _ors_feature(
                            [[-76.92743, 38.845985], [-75.1, 39.35], [-73.985428, 40.748817]],
                            distance_m=386242.5,
                            duration_s=16800.0,
                        )
                    ],
                },
            ),
        ]
    )

    res = OpenRouteServiceProvider().get_alternative_routes(origin, dest, count=3, profile="driving-hgv")
    assert mock.call_count == 3
    assert res.returned_count == 3
    assert [r.strategy for r in res.routes] == [
        "ors_recommended",
        "ors_shortest",
        "ors_via_corridor_side_a",
    ]


@respx.mock
def test_ors_rejects_invalid_geometry_and_insufficient_routes_honestly(settings) -> None:
    settings.ORS_API_KEY = "test-key"
    origin = Coordinate(latitude=38.9072, longitude=-77.0369)
    dest = Coordinate(latitude=39.2904, longitude=-76.6122)

    identical = _ors_feature(
        [[-77.0369, 38.9072], [-76.85, 39.1], [-76.6122, 39.2904]],
        distance_m=64373.76,
        duration_s=3000.0,
    )
    respx.post("https://api.heigit.org/openrouteservice/v2/directions/driving-hgv/geojson").mock(
        return_value=httpx.Response(200, json={"type": "FeatureCollection", "features": [identical]})
    )
    res = OpenRouteServiceProvider().get_alternative_routes(origin, dest, count=3, profile="driving-hgv")
    assert res.returned_count == 1
    assert any("1 distinct drivable route" in m for m in res.limitations)

    respx.post("https://api.heigit.org/openrouteservice/v2/directions/driving-hgv/geojson").mock(
        return_value=httpx.Response(
            200,
            json={
                "type": "FeatureCollection",
                "features": [{"type": "Feature", "geometry": {"type": "Point", "coordinates": [0, 0]}}],
            },
        )
    )
    with pytest.raises(RoutingProviderError):
        OpenRouteServiceProvider().get_alternative_routes(origin, dest, count=1, profile="driving-hgv")


@pytest.mark.parametrize("interval", [10, 25, 50])
def test_checkpoint_sampling_intervals_and_short_route(interval: int) -> None:
    geom = {
        "type": "LineString",
        "coordinates": [[-77.0, 38.9], [-76.2, 39.4], [-75.2, 40.0]],
    }
    res = generate_route_checkpoints(
        route_id="r1",
        geometry=geom,
        interval_miles=interval,
        total_distance_miles=105.0,
    )
    assert res.checkpoints[0].is_origin is True
    assert res.checkpoints[0].cumulative_distance_miles == 0.0
    assert res.checkpoints[-1].is_destination is True
    assert res.checkpoints[-1].cumulative_distance_miles == pytest.approx(105.0)
    assert [cp.sequence_number for cp in res.checkpoints] == list(range(1, len(res.checkpoints) + 1))

    short = generate_route_checkpoints(
        route_id="short",
        geometry={"type": "LineString", "coordinates": [[-77.0, 38.9], [-76.95, 38.94]]},
        interval_miles=50,
        total_distance_miles=4.0,
    )
    assert len(short.checkpoints) == 2


def test_eta_handles_midnight_and_dst_spring_forward_via_utc() -> None:
    geom = {"type": "LineString", "coordinates": [[-77.0, 38.9], [-75.5, 39.9]]}
    cps = generate_route_checkpoints(
        route_id="dst",
        geometry=geom,
        interval_miles=50,
        total_distance_miles=100.0,
    ).checkpoints

    # 2026-03-08 01:30 EST -> 2 hours driving crosses 02:00->03:00 EDT spring-forward jump
    dep = datetime(2026, 3, 8, 1, 30, tzinfo=ZoneInfo("America/New_York"))
    etas = compute_checkpoints_with_etas(
        cps,
        departure_time=dep,
        total_duration_minutes=120.0,
        total_distance_miles=100.0,
    )
    assert etas[0].estimated_arrival_utc.isoformat().startswith("2026-03-08T06:30:00")
    assert etas[-1].estimated_arrival_utc.isoformat().startswith("2026-03-08T08:30:00")
    assert etas[-1].estimated_arrival_time.utcoffset().total_seconds() == -4 * 3600


@pytest.mark.django_db
def test_checkpoints_api_endpoint_validates_and_returns_etas() -> None:
    client = APIClient()
    resp = client.post(
        "/api/v1/routes/checkpoints/",
        data={
            "route_id": "route-1",
            "geometry": {"type": "LineString", "coordinates": [[-77.0, 38.9], [-75.5, 39.9]]},
            "distance_miles": 100.0,
            "duration_minutes": 120.0,
            "departure_time": "2026-12-16T23:00:00-05:00",
            "interval_miles": 50,
        },
        format="json",
    )
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["checkpoints"]) == 3
    assert body["checkpoints"][-1]["estimated_arrival_time"].startswith("2026-12-17T01:00:00")
