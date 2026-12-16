"""US endpoint geocoding with US Census Geocoder, Nominatim city fallback, and DB caching."""

from __future__ import annotations

import csv
import io
import math
import re
from dataclasses import dataclass
from datetime import timedelta

import httpx
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from tenacity import retry, retry_if_exception_type, stop_after_attempt, wait_exponential

from apps.core.exceptions import GeocodingError, InvalidLocationError, RateLimitError
from apps.geocoding.models import GeocodeCache

GEOCODE_CACHE_TTL_DAYS = 30
_WHITESPACE_RE = re.compile(r"\s+")


class _TransientGeocodeError(RuntimeError):
    """Internal marker for bounded HTTP retries."""


@dataclass(frozen=True, slots=True)
class GeocodedPoint:
    latitude: float
    longitude: float
    matched_address: str
    provider: str
    cached: bool = False


def normalize_address(raw: str) -> str:
    return _WHITESPACE_RE.sub(" ", (raw or "").strip()).lower()


def validate_us_coordinates(lat: float, lon: float) -> tuple[float, float]:
    if not (math.isfinite(lat) and math.isfinite(lon)):
        raise InvalidLocationError("Geocoded coordinates are non-finite.")
    # Cover contiguous US + Alaska + Hawaii + territories roughly (-179.9..-64.0, 17.5..72.0)
    in_contiguous = 24.0 <= lat <= 50.0 and -125.5 <= lon <= -66.5
    in_alaska = 51.0 <= lat <= 72.0 and -179.9 <= lon <= -129.0
    in_hawaii = 18.5 <= lat <= 23.0 and -161.0 <= lon <= -154.0
    if not (in_contiguous or in_alaska or in_hawaii):
        raise InvalidLocationError("Location resolved outside valid United States bounds.")
    return float(lat), float(lon)


def _looks_like_street_address(query: str) -> bool:
    return bool(re.match(r"^\s*\d+\s+\S+", query))


class EndpointGeocoderService:
    """Resolve two US addresses/cities into validated WGS84 coordinates."""

    def __init__(
        self,
        *,
        census_base_url: str | None = None,
        nominatim_base_url: str | None = None,
        timeout: httpx.Timeout | None = None,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self.census_base_url = (census_base_url or settings.CENSUS_GEOCODER_BASE_URL).rstrip("/")
        self.nominatim_base_url = (nominatim_base_url or settings.NOMINATIM_BASE_URL).rstrip("/")
        self.benchmark = settings.CENSUS_GEOCODER_BENCHMARK
        self.timeout = timeout or httpx.Timeout(15.0, connect=5.0)
        self.transport = transport

    def geocode_endpoints(
        self, start_address: str, destination_address: str
    ) -> tuple[GeocodedPoint, GeocodedPoint]:
        start_clean = _WHITESPACE_RE.sub(" ", (start_address or "").strip())
        dest_clean = _WHITESPACE_RE.sub(" ", (destination_address or "").strip())
        if not start_clean or not dest_clean:
            raise InvalidLocationError("Both origin and destination addresses are required.")

        queries = [start_clean, dest_clean]
        norm_map = [normalize_address(q) for q in queries]
        now = timezone.now()

        cached_rows = {
            row.normalized_query: row
            for row in GeocodeCache.objects.filter(
                normalized_query__in=set(norm_map),
                expires_at__gt=now,
            )
        }

        resolved: dict[str, GeocodedPoint] = {}
        misses: list[str] = []
        for raw_q, norm_q in zip(queries, norm_map, strict=True):
            row = cached_rows.get(norm_q)
            if row is not None:
                resolved[norm_q] = GeocodedPoint(
                    latitude=row.latitude,
                    longitude=row.longitude,
                    matched_address=row.matched_address,
                    provider=row.provider,
                    cached=True,
                )
            elif raw_q not in misses:
                misses.append(raw_q)

        pending_cache: list[tuple[str, str, GeocodedPoint]] = []
        if misses:
            with httpx.Client(timeout=self.timeout, transport=self.transport) as http_client:
                # Batch Census geocode any street-like misses first
                street_misses = [q for q in misses if _looks_like_street_address(q)]
                if street_misses:
                    batch_hits = self._census_batch_geocode(street_misses, client=http_client)
                    for q, pt in batch_hits.items():
                        norm_q = normalize_address(q)
                        resolved[norm_q] = pt
                        pending_cache.append((norm_q, q, pt))

                for q in misses:
                    norm_q = normalize_address(q)
                    if norm_q in resolved:
                        continue
                    pt = self._geocode_single(q, client=http_client)
                    resolved[norm_q] = pt
                    pending_cache.append((norm_q, q, pt))

            self._save_cache_batch(pending_cache)

        return resolved[norm_map[0]], resolved[norm_map[1]]

    def _geocode_single(
        self, address: str, *, client: httpx.Client | None = None
    ) -> GeocodedPoint:
        if _looks_like_street_address(address):
            pt = self._census_single_line_geocode(address, client=client)
            if pt is not None:
                return pt
        pt_nom = self._nominatim_us_geocode(address, client=client)
        if pt_nom is not None:
            return pt_nom
        if not _looks_like_street_address(address):
            pt_census = self._census_single_line_geocode(address, client=client)
            if pt_census is not None:
                return pt_census
        raise InvalidLocationError(f"Unable to resolve US location: {address!r}.")

    @retry(
        reraise=True,
        stop=stop_after_attempt(2),
        wait=wait_exponential(multiplier=0.5, min=0.5, max=2),
        retry=retry_if_exception_type(_TransientGeocodeError),
    )
    def _post_census_batch(
        self, csv_text: str, *, client: httpx.Client | None = None
    ) -> str:
        url = f"{self.census_base_url}/locations/addressbatch"
        try:
            if client is not None:
                resp = client.post(
                    url,
                    data={"benchmark": self.benchmark},
                    files={"addressFile": ("batch.csv", csv_text.encode("utf-8"), "text/csv")},
                )
            else:
                with httpx.Client(timeout=self.timeout, transport=self.transport) as own_client:
                    resp = own_client.post(
                        url,
                        data={"benchmark": self.benchmark},
                        files={"addressFile": ("batch.csv", csv_text.encode("utf-8"), "text/csv")},
                    )
        except httpx.TimeoutException as exc:
            raise GeocodingError("US Census geocoding request timed out.") from exc
        except httpx.TransportError as exc:
            raise _TransientGeocodeError("US Census network transport error.") from exc

        if resp.status_code == 429:
            raise RateLimitError("US Census geocoder rate limit exceeded.")
        if resp.status_code >= 500:
            raise _TransientGeocodeError(f"US Census returned HTTP {resp.status_code}.")
        if resp.status_code >= 400:
            raise GeocodingError(f"US Census geocoder rejected request (HTTP {resp.status_code}).")
        return resp.text

    def _census_batch_geocode(
        self, queries: list[str], *, client: httpx.Client | None = None
    ) -> dict[str, GeocodedPoint]:
        buf = io.StringIO()
        writer = csv.writer(buf)
        for idx, q in enumerate(queries):
            writer.writerow([str(idx), q, "", "", ""])
        try:
            raw_csv = self._post_census_batch(buf.getvalue(), client=client)
        except _TransientGeocodeError as exc:
            raise GeocodingError("US Census geocoder is temporarily unavailable.") from exc

        hits: dict[str, GeocodedPoint] = {}
        reader = csv.reader(io.StringIO(raw_csv))
        for row in reader:
            if len(row) < 6:
                continue
            try:
                idx = int(row[0])
            except ValueError:
                continue
            if idx < 0 or idx >= len(queries):
                continue
            match_status = row[2].strip()
            if match_status != "Match":
                continue
            coords_raw = row[5].strip()
            if "," not in coords_raw:
                continue
            lon_str, lat_str = coords_raw.split(",", 1)
            lat, lon = validate_us_coordinates(float(lat_str), float(lon_str))
            matched = row[4].strip() if len(row) > 4 else queries[idx]
            hits[queries[idx]] = GeocodedPoint(
                latitude=lat,
                longitude=lon,
                matched_address=matched,
                provider="US Census Geocoder",
                cached=False,
            )
        return hits

    @retry(
        reraise=True,
        stop=stop_after_attempt(2),
        wait=wait_exponential(multiplier=0.5, min=0.5, max=2),
        retry=retry_if_exception_type(_TransientGeocodeError),
    )
    def _get_json(
        self,
        url: str,
        *,
        params: dict[str, str],
        headers: dict[str, str] | None = None,
        client: httpx.Client | None = None,
    ) -> object:
        try:
            if client is not None:
                resp = client.get(url, params=params, headers=headers)
            else:
                with httpx.Client(timeout=self.timeout, transport=self.transport) as own_client:
                    resp = own_client.get(url, params=params, headers=headers)
        except httpx.TimeoutException as exc:
            raise GeocodingError("Geocoding service request timed out.") from exc
        except httpx.TransportError as exc:
            raise _TransientGeocodeError("Geocoding network transport error.") from exc

        if resp.status_code == 429:
            raise RateLimitError("Geocoding rate limit exceeded.")
        if resp.status_code >= 500:
            raise _TransientGeocodeError(f"Geocoder returned HTTP {resp.status_code}.")
        if resp.status_code >= 400:
            raise GeocodingError(f"Geocoder rejected request (HTTP {resp.status_code}).")
        try:
            return resp.json()
        except ValueError as exc:
            raise GeocodingError("Geocoder returned invalid JSON.") from exc

    def _census_single_line_geocode(
        self, address: str, *, client: httpx.Client | None = None
    ) -> GeocodedPoint | None:
        url = f"{self.census_base_url}/locations/onelineaddress"
        try:
            body = self._get_json(
                url,
                params={"address": address, "benchmark": self.benchmark, "format": "json"},
                client=client,
            )
        except _TransientGeocodeError as exc:
            raise GeocodingError("US Census geocoder is temporarily unavailable.") from exc

        if not isinstance(body, dict):
            return None
        matches = body.get("result", {}).get("addressMatches", [])
        if not matches:
            return None
        first = matches[0]
        coords = first.get("coordinates", {})
        if "y" not in coords or "x" not in coords:
            return None
        lat, lon = validate_us_coordinates(float(coords["y"]), float(coords["x"]))
        return GeocodedPoint(
            latitude=lat,
            longitude=lon,
            matched_address=str(first.get("matchedAddress") or address),
            provider="US Census Geocoder",
            cached=False,
        )

    def _nominatim_us_geocode(
        self, address: str, *, client: httpx.Client | None = None
    ) -> GeocodedPoint | None:
        url = f"{self.nominatim_base_url}/search"
        try:
            body = self._get_json(
                url,
                params={"q": address, "countrycodes": "us", "format": "jsonv2", "limit": "2"},
                headers={"User-Agent": settings.OSM_USER_AGENT},
                client=client,
            )
        except _TransientGeocodeError as exc:
            raise GeocodingError("Nominatim geocoding service is temporarily unavailable.") from exc

        if not isinstance(body, list) or not body:
            return None
        first = body[0]
        lat, lon = validate_us_coordinates(float(first["lat"]), float(first["lon"]))
        return GeocodedPoint(
            latitude=lat,
            longitude=lon,
            matched_address=str(first.get("display_name") or address),
            provider="OpenStreetMap Nominatim (US)",
            cached=False,
        )

    @staticmethod
    def _save_cache_batch(entries: list[tuple[str, str, GeocodedPoint]]) -> None:
        if not entries:
            return
        now = timezone.now()
        expires_at = now + timedelta(days=GEOCODE_CACHE_TTL_DAYS)
        models = [
            GeocodeCache(
                normalized_query=norm_query,
                raw_query=raw_query[:300],
                latitude=pt.latitude,
                longitude=pt.longitude,
                matched_address=pt.matched_address[:350],
                provider=pt.provider[:40],
                expires_at=expires_at,
                created_at=now,
                updated_at=now,
            )
            for norm_query, raw_query, pt in entries
        ]
        with transaction.atomic():
            GeocodeCache.objects.bulk_create(
                models,
                update_conflicts=True,
                unique_fields=["normalized_query"],
                update_fields=[
                    "raw_query",
                    "latitude",
                    "longitude",
                    "matched_address",
                    "provider",
                    "expires_at",
                    "updated_at",
                ],
            )

    @staticmethod
    def _save_cache(norm_query: str, raw_query: str, pt: GeocodedPoint) -> None:
        EndpointGeocoderService._save_cache_batch([(norm_query, raw_query, pt)])
