"""Route orchestration combining endpoint geocoding, ORS alternatives, and DB caching."""

from __future__ import annotations

import hashlib
import json
from datetime import timedelta

from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.core.exceptions import InvalidRoutingInputError
from apps.geocoding.services import EndpointGeocoderService
from apps.routing.models import AlternativeRouteCache
from apps.routing.providers.base import AlternativeRoutesResult, Coordinate, RouteResult
from apps.routing.providers.openrouteservice import OpenRouteServiceProvider

ALTERNATIVE_ROUTE_CACHE_TTL_HOURS = 24
ALLOWED_PROFILES = frozenset({"driving-hgv", "driving-car"})


class RouteOrchestrationService:
    """Orchestrates geocoding and multi-route generation with persistent caching."""

    def __init__(
        self,
        *,
        geocoder: EndpointGeocoderService | None = None,
        provider: OpenRouteServiceProvider | None = None,
        cache_ttl_hours: int = ALTERNATIVE_ROUTE_CACHE_TTL_HOURS,
    ) -> None:
        self.geocoder = geocoder or EndpointGeocoderService()
        self.provider = provider or OpenRouteServiceProvider()
        self.cache_ttl_hours = cache_ttl_hours

    def get_alternative_routes(
        self,
        origin_address: str,
        destination_address: str,
        *,
        count: int = 3,
        profile: str = "driving-hgv",
    ) -> AlternativeRoutesResult:
        if profile not in ALLOWED_PROFILES:
            raise InvalidRoutingInputError(f"Unsupported routing profile: {profile!r}.")
        if count < 1 or count > 3:
            raise InvalidRoutingInputError("count must be between 1 and 3.")

        start_pt, dest_pt = self.geocoder.geocode_endpoints(origin_address, destination_address)
        origin = Coordinate(latitude=start_pt.latitude, longitude=start_pt.longitude)
        destination = Coordinate(latitude=dest_pt.latitude, longitude=dest_pt.longitude)

        cache_key = self._build_cache_key(origin, destination, count=count, profile=profile)
        now = timezone.now()
        cached_row = AlternativeRouteCache.objects.filter(
            cache_key=cache_key,
            expires_at__gt=now,
        ).first()
        if cached_row is not None:
            routes = tuple(
                RouteResult(
                    origin=origin,
                    destination=destination,
                    distance_meters=float(item["distance_meters"]),
                    duration_seconds=float(item["duration_seconds"]),
                    distance_miles=float(item["distance_miles"]),
                    duration_minutes=float(item["duration_minutes"]),
                    geometry=item["geometry"],
                    provider=str(cached_row.provider),
                    profile=str(cached_row.profile),
                    cached=True,
                    raw_metadata=item.get("raw_metadata", {}),
                    route_id=str(item["route_id"]),
                    summary=str(item["summary"]),
                    strategy=str(item.get("strategy", "primary")),
                )
                for item in cached_row.routes_payload
            )
            return AlternativeRoutesResult(
                origin=origin,
                destination=destination,
                routes=routes,
                requested_count=count,
                provider=str(cached_row.provider),
                profile=str(cached_row.profile),
                cached=True,
                limitations=tuple(cached_row.limitations or []),
            )

        result = self.provider.get_alternative_routes(
            origin,
            destination,
            count=count,
            profile=profile,
        )
        self._save_cache(cache_key, result)
        return result

    @staticmethod
    def _build_cache_key(
        origin: Coordinate,
        destination: Coordinate,
        *,
        count: int,
        profile: str,
    ) -> str:
        raw = json.dumps(
            {
                "o": [round(origin.latitude, 5), round(origin.longitude, 5)],
                "d": [round(destination.latitude, 5), round(destination.longitude, 5)],
                "c": count,
                "p": profile,
                "v": 1,
            },
            sort_keys=True,
        )
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:48]

    def _save_cache(self, cache_key: str, result: AlternativeRoutesResult) -> None:
        expires_at = timezone.now() + timedelta(hours=self.cache_ttl_hours)
        payload = [
            {
                "route_id": r.route_id,
                "summary": r.summary,
                "strategy": r.strategy,
                "distance_meters": r.distance_meters,
                "duration_seconds": r.duration_seconds,
                "distance_miles": r.distance_miles,
                "duration_minutes": r.duration_minutes,
                "geometry": r.geometry,
                "raw_metadata": r.raw_metadata,
            }
            for r in result.routes
        ]
        defaults = {
            "origin_lat": result.origin.latitude,
            "origin_lon": result.origin.longitude,
            "destination_lat": result.destination.latitude,
            "destination_lon": result.destination.longitude,
            "profile": result.profile,
            "requested_count": result.requested_count,
            "returned_count": result.returned_count,
            "provider": result.provider[:64],
            "routes_payload": payload,
            "limitations": list(result.limitations),
            "expires_at": expires_at,
        }
        try:
            with transaction.atomic():
                AlternativeRouteCache.objects.update_or_create(cache_key=cache_key, defaults=defaults)
        except IntegrityError:
            with transaction.atomic():
                AlternativeRouteCache.objects.filter(cache_key=cache_key).update(**defaults)
