"""OpenRouteService Directions v2 GeoJSON routing provider."""

from __future__ import annotations

import logging
import math
from typing import Any

import httpx
from django.conf import settings
from tenacity import retry, retry_if_exception_type, stop_after_attempt, wait_exponential

from apps.core.exceptions import (
    NoRouteFoundError,
    RateLimitError,
    RoutingProviderError,
    RoutingTimeoutError,
)

from .base import (
    METERS_PER_MILE,
    AlternativeRoutesResult,
    Coordinate,
    RouteResult,
    build_route_geometry_id,
    validate_geojson_linestring,
)

logger = logging.getLogger("spotter.routing.ors")

_ORS_NO_ROUTE_CODES = frozenset({2009, 2010})
_ORS_ALTERNATIVE_MAX_STRAIGHT_LINE_MILES = 55.0  # Safe buffer below ORS 100 km server limit


class _TransientORSError(RuntimeError):
    """Internal marker for bounded retries on transient 5xx/transport failures."""


def haversine_miles(lat_a: float, lon_a: float, lat_b: float, lon_b: float) -> float:
    earth_radius_miles = 3958.7613
    phi_1 = math.radians(lat_a)
    phi_2 = math.radians(lat_b)
    d_phi = math.radians(lat_b - lat_a)
    d_lambda = math.radians(lon_b - lon_a)
    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi_1) * math.cos(phi_2) * math.sin(d_lambda / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return earth_radius_miles * c


def _format_duration_brief(minutes: float) -> str:
    rounded = max(0, round(minutes))
    hrs, mins = divmod(rounded, 60)
    if hrs == 0:
        return f"{mins} min"
    return f"{hrs} hr {mins} min"


def _compute_lateral_via_waypoints(
    origin: Coordinate,
    destination: Coordinate,
) -> list[tuple[str, Coordinate]]:
    """Compute orthogonal midpoint via-waypoints so ORS can calculate genuine alternative corridors."""
    mid_lat = (origin.latitude + destination.latitude) * 0.5
    mid_lon = (origin.longitude + destination.longitude) * 0.5

    cos_lat = max(0.2, math.cos(math.radians(mid_lat)))
    d_lat = destination.latitude - origin.latitude
    d_lon = (destination.longitude - origin.longitude) * cos_lat

    span = math.hypot(d_lat, d_lon)
    if span < 0.05:
        return []

    perp_lat = -d_lon / span
    perp_lon = (d_lat / span) / cos_lat
    offset_scale = min(max(span * 0.16, 0.15), 2.5)

    candidates: list[tuple[str, Coordinate]] = []
    for label, sign in (("ors_via_corridor_side_a", 1.0), ("ors_via_corridor_side_b", -1.0)):
        via_lat = max(-85.0, min(85.0, mid_lat + sign * perp_lat * offset_scale))
        via_lon = max(-179.5, min(179.5, mid_lon + sign * perp_lon * offset_scale))
        candidates.append((label, Coordinate(latitude=round(via_lat, 5), longitude=round(via_lon, 5))))
    return candidates


def _is_duplicate_route(candidate: RouteResult, existing: list[RouteResult]) -> bool:
    cand_coords = candidate.geometry["coordinates"]
    cand_mid = cand_coords[len(cand_coords) // 2]

    for prev in existing:
        prev_coords = prev.geometry["coordinates"]
        if cand_coords == prev_coords:
            return True
        dist_diff_ratio = abs(candidate.distance_miles - prev.distance_miles) / max(
            prev.distance_miles, 1.0
        )
        dur_diff_ratio = abs(candidate.duration_minutes - prev.duration_minutes) / max(
            prev.duration_minutes, 1.0
        )
        prev_mid = prev_coords[len(prev_coords) // 2]
        mid_sep_miles = haversine_miles(cand_mid[1], cand_mid[0], prev_mid[1], prev_mid[0])
        if dist_diff_ratio < 0.015 and dur_diff_ratio < 0.015 and mid_sep_miles < 1.0:
            return True
    return False


def _parse_retry_after(raw: str | None) -> int | None:
    if not raw:
        return None
    try:
        val = int(raw.strip())
        return val if val > 0 else None
    except ValueError:
        return None


class OpenRouteServiceProvider:
    """Client for OpenRouteService POST /v2/directions/{profile}/geojson."""

    provider_name = "OpenRouteService"

    def __init__(
        self,
        *,
        api_key: str | None = None,
        base_url: str | None = None,
        timeout: httpx.Timeout | None = None,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._explicit_api_key = api_key
        self.base_url = (base_url or settings.ORS_BASE_URL).rstrip("/")
        self.timeout = timeout or httpx.Timeout(20.0, connect=5.0)
        self.transport = transport

    def _get_api_key(self) -> str:
        key = (
            self._explicit_api_key
            if self._explicit_api_key is not None
            else settings.ORS_API_KEY
        ).strip()
        if not key:
            raise RoutingProviderError(
                "OpenRouteService API key is not configured.",
                configuration_missing=True,
            )
        return key

    def get_alternative_routes(
        self,
        origin: Coordinate,
        destination: Coordinate,
        *,
        count: int = 3,
        profile: str = "driving-hgv",
    ) -> AlternativeRoutesResult:
        """Retrieve up to `count` genuine alternative drivable routes from OpenRouteService."""
        if count < 1 or count > 3:
            raise ValueError("Route alternative count must be between 1 and 3.")

        api_key = self._get_api_key()
        url = f"{self.base_url}/v2/directions/{profile}/geojson"
        headers = self._build_headers(api_key)
        base_coords = [
            [origin.longitude, origin.latitude],
            [destination.longitude, destination.latitude],
        ]

        accepted: list[RouteResult] = []
        limitations: list[str] = []

        straight_miles = haversine_miles(
            origin.latitude, origin.longitude, destination.latitude, destination.longitude
        )

        with httpx.Client(timeout=self.timeout, transport=self.transport) as http_client:
            # 1. Use ORS native alternative_routes when within ~100 km corridor limit
            if count > 1 and straight_miles <= _ORS_ALTERNATIVE_MAX_STRAIGHT_LINE_MILES:
                alt_payload = {
                    "coordinates": base_coords,
                    "alternative_routes": {
                        "target_count": count,
                        "weight_factor": 1.4,
                        "share_factor": 0.6,
                    },
                }
                try:
                    data = self._post_with_retry(
                        url, json_body=alt_payload, headers=headers, client=http_client
                    )
                    parsed = self._parse_geojson_features(
                        data,
                        origin=origin,
                        destination=destination,
                        profile=profile,
                        strategy="ors_alternative_routes",
                    )
                    for route in parsed:
                        if not _is_duplicate_route(route, accepted):
                            accepted.append(route)
                except RoutingProviderError as exc:
                    limitations.append(
                        f"ORS alternative_routes unavailable for this corridor ({exc.message}); "
                        "falling back to distinct ORS-calculated route queries."
                    )
                except _TransientORSError as exc:
                    raise RoutingProviderError(
                        "OpenRouteService is temporarily unavailable."
                    ) from exc
            elif count > 1:
                limitations.append(
                    "ORS public alternative_routes API is capped at 100 km; longer corridors "
                    "use distinct ORS preference, avoidance, and ORS-routed via-waypoint queries."
                )

            # 2. Query distinct legitimate ORS strategies until `count` unique routes exist
            if len(accepted) < count:
                strategy_requests: list[tuple[str, dict[str, Any]]] = []
                if not accepted:
                    strategy_requests.append(
                        ("ors_recommended", {"coordinates": base_coords, "preference": "recommended"})
                    )
                if count > 1:
                    strategy_requests.append(
                        ("ors_shortest", {"coordinates": base_coords, "preference": "shortest"})
                    )
                    for via_label, via_coord in _compute_lateral_via_waypoints(origin, destination):
                        strategy_requests.append(
                            (
                                via_label,
                                {
                                    "coordinates": [
                                        [origin.longitude, origin.latitude],
                                        [via_coord.longitude, via_coord.latitude],
                                        [destination.longitude, destination.latitude],
                                    ],
                                    "preference": "recommended",
                                },
                            )
                        )
                    strategy_requests.append(
                        (
                            "ors_avoid_tollways",
                            {
                                "coordinates": base_coords,
                                "preference": "recommended",
                                "options": {"avoid_features": ["tollways"]},
                            },
                        )
                    )

                for strategy_name, payload in strategy_requests:
                    if len(accepted) >= count:
                        break
                    try:
                        data = self._post_with_retry(
                            url, json_body=payload, headers=headers, client=http_client
                        )
                        parsed = self._parse_geojson_features(
                            data,
                            origin=origin,
                            destination=destination,
                            profile=profile,
                            strategy=strategy_name,
                        )
                    except (NoRouteFoundError, RoutingProviderError, RoutingTimeoutError, RateLimitError) as exc:
                        if not accepted:
                            raise
                        limitations.append(f"Alternative query '{strategy_name}' skipped: {exc.message}")
                        if isinstance(exc, RateLimitError):
                            break
                        continue
                    except _TransientORSError as exc:
                        if not accepted:
                            raise RoutingProviderError(
                                "OpenRouteService is temporarily unavailable."
                            ) from exc
                        limitations.append(f"Alternative query '{strategy_name}' encountered transient error.")
                        break

                    for route in parsed:
                        if not _is_duplicate_route(route, accepted):
                            accepted.append(route)
                            if len(accepted) >= count:
                                break

        if not accepted:
            raise NoRouteFoundError("OpenRouteService returned no route between locations.")

        if len(accepted) < count:
            limitations.append(
                f"Routing provider returned {len(accepted)} distinct drivable route(s) "
                f"out of {count} requested."
            )

        finalized = tuple(
            RouteResult(
                origin=r.origin,
                destination=r.destination,
                distance_meters=r.distance_meters,
                duration_seconds=r.duration_seconds,
                distance_miles=r.distance_miles,
                duration_minutes=r.duration_minutes,
                geometry=r.geometry,
                provider=r.provider,
                profile=r.profile,
                cached=False,
                raw_metadata=r.raw_metadata,
                route_id=build_route_geometry_id(r.geometry, index=idx),
                summary=(
                    f"Route {idx} ({r.strategy}): "
                    f"{r.distance_miles:.1f} mi, {_format_duration_brief(r.duration_minutes)}"
                ),
                strategy=r.strategy,
            )
            for idx, r in enumerate(accepted[:count], start=1)
        )

        return AlternativeRoutesResult(
            origin=origin,
            destination=destination,
            routes=finalized,
            requested_count=count,
            provider=self.provider_name,
            profile=profile,
            cached=False,
            limitations=tuple(dict.fromkeys(limitations)),
        )

    @staticmethod
    def _build_headers(api_key: str) -> dict[str, str]:
        return {
            "Authorization": api_key,
            "Content-Type": "application/json",
            "Accept": "application/geo+json, application/json",
        }

    @retry(
        reraise=True,
        stop=stop_after_attempt(2),
        wait=wait_exponential(multiplier=0.5, min=0.5, max=2),
        retry=retry_if_exception_type(_TransientORSError),
    )
    def _post_with_retry(
        self,
        url: str,
        *,
        json_body: dict[str, Any],
        headers: dict[str, str],
        client: httpx.Client | None = None,
    ) -> dict[str, Any]:
        try:
            if client is not None:
                resp = client.post(url, json=json_body, headers=headers)
            else:
                with httpx.Client(timeout=self.timeout, transport=self.transport) as own_client:
                    resp = own_client.post(url, json=json_body, headers=headers)
        except httpx.TimeoutException as exc:
            raise RoutingTimeoutError("OpenRouteService routing request timed out.") from exc
        except httpx.TransportError as exc:
            raise _TransientORSError("OpenRouteService network transport error.") from exc

        if resp.status_code == 429:
            retry_after = _parse_retry_after(resp.headers.get("Retry-After"))
            raise RateLimitError(
                "OpenRouteService rate limit exceeded.",
                retry_after_seconds=retry_after,
            )
        if resp.status_code >= 500:
            raise _TransientORSError(f"OpenRouteService returned HTTP {resp.status_code}")
        if resp.status_code in (401, 403):
            raise RoutingProviderError("OpenRouteService authentication failed.")
        if resp.status_code == 404:
            raise NoRouteFoundError("No drivable route found between the specified locations.")
        if resp.status_code >= 400:
            self._raise_for_ors_4xx(resp)

        try:
            body = resp.json()
        except ValueError as exc:
            raise RoutingProviderError("OpenRouteService returned invalid JSON.") from exc
        if not isinstance(body, dict):
            raise RoutingProviderError("OpenRouteService returned non-object JSON payload.")
        return body

    @staticmethod
    def _raise_for_ors_4xx(resp: httpx.Response) -> None:
        msg = f"OpenRouteService rejected request with HTTP {resp.status_code}."
        code_val = None
        try:
            err_body = resp.json()
            if isinstance(err_body, dict) and isinstance(err_body.get("error"), dict):
                code_val = err_body["error"].get("code")
                inner_msg = err_body["error"].get("message")
                if inner_msg:
                    msg = str(inner_msg)
        except ValueError:
            pass
        if code_val in _ORS_NO_ROUTE_CODES:
            raise NoRouteFoundError(msg)
        raise RoutingProviderError(msg)

    def _parse_geojson_features(
        self,
        data: dict[str, Any],
        *,
        origin: Coordinate,
        destination: Coordinate,
        profile: str,
        strategy: str,
    ) -> list[RouteResult]:
        features = data.get("features")
        if not isinstance(features, list) or not features:
            raise NoRouteFoundError("OpenRouteService returned no route features.")

        results: list[RouteResult] = []
        for feat in features:
            if not isinstance(feat, dict):
                continue
            geom = validate_geojson_linestring(feat.get("geometry"))
            props = feat.get("properties") if isinstance(feat.get("properties"), dict) else {}
            summary = props.get("summary") if isinstance(props.get("summary"), dict) else {}
            try:
                dist_m = float(summary["distance"])
                dur_s = float(summary["duration"])
            except (KeyError, TypeError, ValueError) as exc:
                raise RoutingProviderError("OpenRouteService feature missing summary distance/duration.") from exc
            if not (math.isfinite(dist_m) and math.isfinite(dur_s)) or dist_m <= 0.0 or dur_s < 0.0:
                raise RoutingProviderError("OpenRouteService returned invalid route distance or duration.")
            results.append(
                RouteResult(
                    origin=origin,
                    destination=destination,
                    distance_meters=dist_m,
                    duration_seconds=dur_s,
                    distance_miles=dist_m / METERS_PER_MILE,
                    duration_minutes=dur_s / 60.0,
                    geometry=geom,
                    provider=self.provider_name,
                    profile=profile,
                    cached=False,
                    raw_metadata=summary,
                    strategy=strategy,
                )
            )
        if not results:
            raise NoRouteFoundError("OpenRouteService returned no valid route features.")
        return results
