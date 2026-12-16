"""Abstract routing contracts and GeoJSON validation helpers."""

from __future__ import annotations

import hashlib
import json
import math
from dataclasses import dataclass, field
from typing import Any, Protocol

from apps.core.exceptions import RoutingProviderError

METERS_PER_MILE = 1609.344


@dataclass(frozen=True, slots=True)
class Coordinate:
    latitude: float
    longitude: float


@dataclass(frozen=True, slots=True)
class RouteResult:
    origin: Coordinate
    destination: Coordinate
    distance_meters: float
    duration_seconds: float
    distance_miles: float
    duration_minutes: float
    geometry: dict[str, Any]
    provider: str
    profile: str
    cached: bool = False
    raw_metadata: dict[str, Any] = field(default_factory=dict)
    route_id: str = ""
    summary: str = ""
    strategy: str = "primary"


@dataclass(frozen=True, slots=True)
class AlternativeRoutesResult:
    origin: Coordinate
    destination: Coordinate
    routes: tuple[RouteResult, ...]
    requested_count: int
    provider: str
    profile: str
    cached: bool = False
    limitations: tuple[str, ...] = ()

    @property
    def returned_count(self) -> int:
        return len(self.routes)

    @property
    def has_requested_count(self) -> bool:
        return len(self.routes) >= self.requested_count


class RoutingProvider(Protocol):
    provider_name: str

    def get_alternative_routes(
        self,
        origin: Coordinate,
        destination: Coordinate,
        *,
        count: int = 3,
        profile: str = "driving-hgv",
    ) -> AlternativeRoutesResult: ...


def build_route_geometry_id(geometry: dict[str, Any], *, index: int) -> str:
    """Create a deterministic human-readable route identifier from route geometry."""
    encoded = json.dumps(geometry.get("coordinates", []), separators=(",", ":"))
    digest = hashlib.sha256(encoded.encode("utf-8")).hexdigest()[:10]
    return f"route-{index}-{digest}"


def validate_geojson_linestring(raw: Any) -> dict[str, Any]:
    """Validate and normalize a GeoJSON LineString geometry ([lon, lat] pairs)."""
    if not isinstance(raw, dict) or raw.get("type") != "LineString":
        raise RoutingProviderError("Routing provider returned invalid GeoJSON geometry type.")
    coords_raw = raw.get("coordinates")
    if not isinstance(coords_raw, list) or len(coords_raw) < 2:
        raise RoutingProviderError("Route LineString must contain at least two coordinate points.")

    cleaned: list[list[float]] = []
    for pt in coords_raw:
        if not isinstance(pt, (list, tuple)) or len(pt) < 2:
            raise RoutingProviderError("Route LineString contains malformed coordinate tuple.")
        lon, lat = pt[0], pt[1]
        if isinstance(lon, bool) or isinstance(lat, bool):
            raise RoutingProviderError("Route LineString contains boolean coordinate.")
        try:
            lon_f, lat_f = float(lon), float(lat)
        except (TypeError, ValueError) as exc:
            raise RoutingProviderError("Route LineString contains non-numeric coordinate.") from exc
        if not (math.isfinite(lon_f) and math.isfinite(lat_f)):
            raise RoutingProviderError("Route LineString contains non-finite coordinate.")
        if not (-180.0 <= lon_f <= 180.0 and -90.0 <= lat_f <= 90.0):
            raise RoutingProviderError("Route LineString contains out-of-range coordinate.")
        cleaned.append([lon_f, lat_f])

    return {"type": "LineString", "coordinates": cleaned}
