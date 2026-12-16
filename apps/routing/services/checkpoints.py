"""Geodesic checkpoint generation along GeoJSON LineString routes at 10, 25, or 50 miles."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

from apps.core.exceptions import InvalidRoutingInputError
from apps.routing.providers.openrouteservice import haversine_miles

ALLOWED_CHECKPOINT_INTERVALS = (10, 25, 50)
_ENDPOINT_EPSILON_MILES = 1e-4


@dataclass(frozen=True, slots=True)
class RouteCheckpoint:
    route_id: str
    sequence_number: int
    latitude: float
    longitude: float
    cumulative_distance_miles: float
    segment_distance_miles: float
    is_origin: bool
    is_destination: bool


@dataclass(frozen=True, slots=True)
class CheckpointGenerationResult:
    route_id: str
    interval_miles: int
    total_distance_miles: float
    checkpoints: tuple[RouteCheckpoint, ...]


def _interpolate_point(
    lat_a: float, lon_a: float, lat_b: float, lon_b: float, fraction: float
) -> tuple[float, float]:
    t = max(0.0, min(1.0, fraction))
    return lat_a + (lat_b - lat_a) * t, lon_a + (lon_b - lon_a) * t


def generate_route_checkpoints(
    *,
    route_id: str,
    geometry: dict[str, Any],
    interval_miles: int = 25,
    total_distance_miles: float | None = None,
) -> CheckpointGenerationResult:
    """
    Sample checkpoints along actual polyline vertices at exact cumulative mileposts
    (10, 25, or 50 miles), always preserving origin and final destination without duplicates.
    """
    if interval_miles not in ALLOWED_CHECKPOINT_INTERVALS:
        raise InvalidRoutingInputError(
            f"checkpoint_interval_miles must be one of {ALLOWED_CHECKPOINT_INTERVALS}."
        )
    if not isinstance(geometry, dict) or geometry.get("type") != "LineString":
        raise InvalidRoutingInputError("geometry must be a valid GeoJSON LineString.")

    raw_coords = geometry.get("coordinates")
    if not isinstance(raw_coords, list) or len(raw_coords) < 2:
        raise InvalidRoutingInputError("geometry.coordinates must contain at least two points.")

    coords: list[tuple[float, float]] = []
    for pt in raw_coords:
        if not isinstance(pt, (list, tuple)) or len(pt) < 2:
            raise InvalidRoutingInputError("geometry contains malformed coordinate tuple.")
        lon, lat = float(pt[0]), float(pt[1])
        if not (math.isfinite(lon) and math.isfinite(lat)):
            raise InvalidRoutingInputError("geometry contains non-finite coordinates.")
        if not (-180.0 <= lon <= 180.0 and -90.0 <= lat <= 90.0):
            raise InvalidRoutingInputError("geometry contains out-of-range coordinates.")
        coords.append((lon, lat))

    # Build cumulative haversine polyline distances
    edge_lengths: list[float] = []
    geom_total = 0.0
    for idx in range(1, len(coords)):
        lon_a, lat_a = coords[idx - 1]
        lon_b, lat_b = coords[idx]
        seg_mi = haversine_miles(lat_a, lon_a, lat_b, lon_b)
        edge_lengths.append(seg_mi)
        geom_total += seg_mi

    if geom_total <= _ENDPOINT_EPSILON_MILES:
        raise InvalidRoutingInputError("Route geometry has zero length.")

    scale = 1.0
    if total_distance_miles is not None:
        if not math.isfinite(total_distance_miles) or total_distance_miles <= 0.0:
            raise InvalidRoutingInputError("total_distance_miles must be positive and finite.")
        scale = total_distance_miles / geom_total

    reported_total = total_distance_miles if total_distance_miles is not None else geom_total
    scaled_edges = [seg * scale for seg in edge_lengths]

    sampled_points: list[tuple[float, float, float, bool, bool]] = []
    origin_lon, origin_lat = coords[0]
    sampled_points.append((origin_lat, origin_lon, 0.0, True, False))

    step = float(interval_miles)
    next_target = step
    cum_dist = 0.0

    for idx, seg_len in enumerate(scaled_edges):
        if seg_len <= 0.0:
            continue
        lon_a, lat_a = coords[idx]
        lon_b, lat_b = coords[idx + 1]
        seg_end = cum_dist + seg_len

        while next_target < reported_total - _ENDPOINT_EPSILON_MILES and next_target <= seg_end + 1e-9:
            frac = (next_target - cum_dist) / seg_len
            lat_i, lon_i = _interpolate_point(lat_a, lon_a, lat_b, lon_b, frac)
            sampled_points.append((lat_i, lon_i, next_target, False, False))
            next_target += step

        cum_dist = seg_end

    dest_lon, dest_lat = coords[-1]
    sampled_points.append((dest_lat, dest_lon, reported_total, False, True))

    checkpoints: list[RouteCheckpoint] = []
    prev_cum = 0.0
    for seq, (lat, lon, cum_mi, is_orig, is_dest) in enumerate(sampled_points, start=1):
        seg_mi = 0.0 if seq == 1 else max(0.0, cum_mi - prev_cum)
        checkpoints.append(
            RouteCheckpoint(
                route_id=route_id,
                sequence_number=seq,
                latitude=round(lat, 6),
                longitude=round(lon, 6),
                cumulative_distance_miles=round(cum_mi, 4),
                segment_distance_miles=round(seg_mi, 4),
                is_origin=is_orig,
                is_destination=is_dest,
            )
        )
        prev_cum = cum_mi

    return CheckpointGenerationResult(
        route_id=route_id,
        interval_miles=interval_miles,
        total_distance_miles=round(reported_total, 4),
        checkpoints=tuple(checkpoints),
    )
