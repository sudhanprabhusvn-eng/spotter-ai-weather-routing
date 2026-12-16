"""Open-Meteo hourly forecast client with unit conversions, batching, per-hour null safety, and caching."""

from __future__ import annotations

import hashlib
import json
import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone as dt_timezone
from typing import Any

import httpx
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from tenacity import retry, retry_if_exception_type, stop_after_attempt, wait_exponential

from apps.core.exceptions import (
    RateLimitError,
    WeatherDataUnavailableError,
    WeatherProviderError,
    WeatherTimeoutError,
)
from apps.weather.models import WeatherForecastCache

MAX_OPEN_METEO_BATCH_SIZE = 50
DEFAULT_FORECAST_DAYS = 7
GRID_COORD_DECIMALS = 2

KMH_PER_MPH = 1.609344
MS_TO_MPH = 2.2369362920544
KNOTS_TO_MPH = 1.1507794480235
MM_PER_INCH = 25.4
CM_PER_INCH = 2.54

UNIT_CONVERSION_DOCUMENTATION = (
    "Open-Meteo hourly variables converted to US trucking units: "
    "wind_speed_10m km/h -> mph (/ 1.609344), "
    "rain mm/h -> in/hr (/ 25.4), "
    "snowfall cm/h -> in/hr (/ 2.54)."
)


class _TransientWeatherError(RuntimeError):
    """Internal marker for bounded retries on transient 5xx/transport errors."""


@dataclass(frozen=True, slots=True)
class HourlyWeatherPoint:
    timestamp_utc: datetime
    wind_speed_mph: float | None
    rain_in_per_hr: float | None
    snow_in_per_hr: float | None


@dataclass(frozen=True, slots=True)
class MatchedCheckpointWeather:
    forecast_timestamp_utc: datetime
    wind_speed_mph: float
    rain_in_per_hr: float
    snow_in_per_hr: float
    source_units: dict[str, str]
    cached: bool


def convert_wind_to_mph(value: float, unit: str) -> float:
    if isinstance(value, bool) or not math.isfinite(value) or value < 0.0:
        raise WeatherDataUnavailableError("Wind speed value is missing or invalid.")
    norm = (unit or "km/h").strip().lower()
    if norm in {"km/h", "kmh"}:
        return value / KMH_PER_MPH
    if norm in {"mp/h", "mph"}:
        return value
    if norm in {"m/s", "ms"}:
        return value * MS_TO_MPH
    if norm in {"kn", "kts", "kt"}:
        return value * KNOTS_TO_MPH
    raise WeatherProviderError(f"Unsupported Open-Meteo wind speed unit: {unit!r}")


def convert_rain_to_inches_per_hr(value: float, unit: str) -> float:
    if isinstance(value, bool) or not math.isfinite(value) or value < 0.0:
        raise WeatherDataUnavailableError("Rain precipitation value is missing or invalid.")
    norm = (unit or "mm").strip().lower()
    if norm in {"mm", "mm/h"}:
        return value / MM_PER_INCH
    if norm in {"cm", "cm/h"}:
        return value / CM_PER_INCH
    if norm in {"inch", "in", "in/h"}:
        return value
    raise WeatherProviderError(f"Unsupported Open-Meteo rain unit: {unit!r}")


def convert_snow_to_inches_per_hr(value: float, unit: str) -> float:
    if isinstance(value, bool) or not math.isfinite(value) or value < 0.0:
        raise WeatherDataUnavailableError("Snowfall value is missing or invalid.")
    norm = (unit or "cm").strip().lower()
    if norm in {"cm", "cm/h"}:
        return value / CM_PER_INCH
    if norm in {"mm", "mm/h"}:
        return value / MM_PER_INCH
    if norm in {"inch", "in", "in/h"}:
        return value
    raise WeatherProviderError(f"Unsupported Open-Meteo snowfall unit: {unit!r}")


def round_weather_grid_coord(lat: float, lon: float) -> tuple[float, float]:
    return round(float(lat), GRID_COORD_DECIMALS), round(float(lon), GRID_COORD_DECIMALS)


def _parse_open_meteo_timestamp(raw_ts: Any) -> datetime:
    if not isinstance(raw_ts, str) or not raw_ts.strip():
        raise WeatherDataUnavailableError("Open-Meteo returned invalid timestamp.")
    cleaned = raw_ts.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(cleaned)
    except ValueError as exc:
        raise WeatherDataUnavailableError(f"Invalid Open-Meteo timestamp: {raw_ts!r}") from exc
    if dt.tzinfo is None:
        return dt.replace(tzinfo=dt_timezone.utc)
    return dt.astimezone(dt_timezone.utc)


def _parse_optional_float(raw_value: Any, *, field_name: str, raw_ts: Any) -> float | None:
    if raw_value is None:
        return None
    if isinstance(raw_value, bool):
        raise WeatherDataUnavailableError(
            f"Open-Meteo returned non-numeric {field_name} value at {raw_ts!r}."
        )
    try:
        val = float(raw_value)
    except (TypeError, ValueError) as exc:
        raise WeatherDataUnavailableError(
            f"Open-Meteo returned invalid {field_name} value at {raw_ts!r}."
        ) from exc
    if not math.isfinite(val) or val < 0.0:
        raise WeatherDataUnavailableError(
            f"Open-Meteo returned negative or non-finite {field_name} value at {raw_ts!r}."
        )
    return val


def _parse_retry_after(raw: str | None) -> int | None:
    if not raw:
        return None
    try:
        val = int(raw.strip())
        return val if val > 0 else None
    except ValueError:
        return None


def match_forecast_to_eta(
    series: list[HourlyWeatherPoint],
    eta_utc: datetime,
    *,
    source_units: dict[str, str],
    cached: bool,
) -> MatchedCheckpointWeather:
    """Match nearest hourly Open-Meteo forecast entry within <= 1 hour of checkpoint UTC ETA."""
    if not series:
        raise WeatherDataUnavailableError("Open-Meteo forecast series is empty.")
    eta_norm = eta_utc.astimezone(dt_timezone.utc)
    best: HourlyWeatherPoint | None = None
    best_delta = timedelta.max
    for pt in series:
        delta = abs(pt.timestamp_utc - eta_norm)
        if delta < best_delta:
            best_delta = delta
            best = pt

    if best is None or best_delta > timedelta(hours=1):
        raise WeatherDataUnavailableError(
            f"No Open-Meteo hourly forecast available within 1 hour of ETA {eta_norm.isoformat()}."
        )

    if best.wind_speed_mph is None or best.rain_in_per_hr is None or best.snow_in_per_hr is None:
        raise WeatherDataUnavailableError(
            f"Open-Meteo forecast for {best.timestamp_utc.isoformat()} is missing required weather values."
        )

    return MatchedCheckpointWeather(
        forecast_timestamp_utc=best.timestamp_utc,
        wind_speed_mph=round(best.wind_speed_mph, 3),
        rain_in_per_hr=round(best.rain_in_per_hr, 4),
        snow_in_per_hr=round(best.snow_in_per_hr, 4),
        source_units=dict(source_units),
        cached=cached,
    )


class OpenMeteoWeatherClient:
    """Batched, cached Open-Meteo API client returning hourly weather series."""

    provider_name = "Open-Meteo"

    def __init__(
        self,
        *,
        base_url: str | None = None,
        timeout: httpx.Timeout | None = None,
        transport: httpx.BaseTransport | None = None,
        forecast_days: int = DEFAULT_FORECAST_DAYS,
        cache_ttl_minutes: int | None = None,
    ) -> None:
        self.base_url = (base_url or settings.OPEN_METEO_BASE_URL).rstrip("/")
        self.timeout = timeout or httpx.Timeout(settings.OPEN_METEO_TIMEOUT_SECONDS, connect=5.0)
        self.transport = transport
        self.forecast_days = forecast_days
        self.cache_ttl_minutes = (
            cache_ttl_minutes if cache_ttl_minutes is not None else settings.WEATHER_CACHE_TTL_MINUTES
        )

    def fetch_hourly_series_for_points(
        self, coords: list[tuple[float, float]]
    ) -> dict[tuple[float, float], tuple[list[HourlyWeatherPoint], dict[str, str], bool]]:
        unique_grid = list(dict.fromkeys(round_weather_grid_coord(lat, lon) for lat, lon in coords))
        now = timezone.now()

        key_by_coord = {
            c: self._build_cache_key(c[0], c[1], forecast_days=self.forecast_days)
            for c in unique_grid
        }
        cached_rows = {
            row.cache_key: row
            for row in WeatherForecastCache.objects.filter(
                cache_key__in=list(key_by_coord.values()),
                expires_at__gt=now,
            )
        }

        results: dict[tuple[float, float], tuple[list[HourlyWeatherPoint], dict[str, str], bool]] = {}
        misses: list[tuple[float, float]] = []

        for c in unique_grid:
            row = cached_rows.get(key_by_coord[c])
            if row is not None:
                series, units = self._deserialize_cached_payload(row.hourly_payload)
                results[c] = (series, units, True)
            else:
                misses.append(c)

        pending_cache: list[tuple[str, float, float, list[HourlyWeatherPoint], dict[str, str]]] = []
        if misses:
            with httpx.Client(timeout=self.timeout, transport=self.transport) as http_client:
                for start in range(0, len(misses), MAX_OPEN_METEO_BATCH_SIZE):
                    batch = misses[start : start + MAX_OPEN_METEO_BATCH_SIZE]
                    items = self._request_batch(batch, client=http_client)
                    for coord, raw_item in zip(batch, items, strict=True):
                        series, units = self._parse_location_payload(raw_item)
                        pending_cache.append((key_by_coord[coord], coord[0], coord[1], series, units))
                        results[coord] = (series, units, False)

            self._save_cache_batch(pending_cache)

        return results

    @staticmethod
    def _build_cache_key(lat: float, lon: float, *, forecast_days: int) -> str:
        raw = json.dumps({"lat": lat, "lon": lon, "days": forecast_days, "v": 1}, sort_keys=True)
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:48]

    def _request_batch(
        self, batch: list[tuple[float, float]], *, client: httpx.Client | None = None
    ) -> list[dict[str, Any]]:
        params = {
            "latitude": ",".join(f"{lat:.4f}" for lat, _ in batch),
            "longitude": ",".join(f"{lon:.4f}" for _, lon in batch),
            "hourly": "wind_speed_10m,rain,snowfall",
            "forecast_days": str(self.forecast_days),
            "timezone": "UTC",
        }
        try:
            body = self._get_with_retry(self.base_url, params=params, client=client)
        except _TransientWeatherError as exc:
            raise WeatherProviderError("Open-Meteo weather service is temporarily unavailable.") from exc

        if len(batch) == 1:
            if isinstance(body, dict):
                return [body]
            if isinstance(body, list) and len(body) == 1 and isinstance(body[0], dict):
                return body
            raise WeatherProviderError("Open-Meteo returned unexpected payload shape.")

        if not isinstance(body, list) or len(body) != len(batch):
            raise WeatherProviderError("Open-Meteo batch response count did not match request.")
        if not all(isinstance(item, dict) for item in body):
            raise WeatherProviderError("Open-Meteo batch response contained malformed item.")
        return body

    @retry(
        reraise=True,
        stop=stop_after_attempt(2),
        wait=wait_exponential(multiplier=0.5, min=0.5, max=2),
        retry=retry_if_exception_type(_TransientWeatherError),
    )
    def _get_with_retry(
        self, url: str, *, params: dict[str, str], client: httpx.Client | None = None
    ) -> Any:
        try:
            if client is not None:
                resp = client.get(url, params=params)
            else:
                with httpx.Client(timeout=self.timeout, transport=self.transport) as own_client:
                    resp = own_client.get(url, params=params)
        except httpx.TimeoutException as exc:
            raise WeatherTimeoutError("Open-Meteo forecast request timed out.") from exc
        except httpx.TransportError as exc:
            raise _TransientWeatherError("Open-Meteo network transport error.") from exc

        if resp.status_code == 429:
            raise RateLimitError(
                "Open-Meteo rate limit exceeded.",
                retry_after_seconds=_parse_retry_after(resp.headers.get("Retry-After")),
            )
        if resp.status_code >= 500:
            raise _TransientWeatherError(f"Open-Meteo returned HTTP {resp.status_code}")
        if resp.status_code >= 400:
            raise WeatherProviderError(f"Open-Meteo rejected request with HTTP {resp.status_code}.")

        try:
            return resp.json()
        except ValueError as exc:
            raise WeatherProviderError("Open-Meteo returned invalid JSON.") from exc

    @staticmethod
    def _parse_location_payload(
        payload: dict[str, Any],
    ) -> tuple[list[HourlyWeatherPoint], dict[str, str]]:
        if payload.get("error") is True:
            raise WeatherProviderError(f"Open-Meteo error: {payload.get('reason') or 'Unknown error'}")
        hourly = payload.get("hourly")
        if not isinstance(hourly, dict):
            raise WeatherDataUnavailableError("Open-Meteo response missing 'hourly' object.")

        units_raw = payload.get("hourly_units")
        units_obj = units_raw if isinstance(units_raw, dict) else {}
        wind_unit = str(units_obj.get("wind_speed_10m") or "km/h")
        rain_unit = str(units_obj.get("rain") or "mm")
        snow_unit = str(units_obj.get("snowfall") or "cm")
        source_units = {
            "wind_speed_10m": wind_unit,
            "rain": rain_unit,
            "snowfall": snow_unit,
        }

        times = hourly.get("time")
        winds = hourly.get("wind_speed_10m")
        rains = hourly.get("rain")
        snows = hourly.get("snowfall")
        if not all(isinstance(arr, list) for arr in (times, winds, rains, snows)):
            raise WeatherDataUnavailableError(
                "Open-Meteo response missing required hourly arrays (time, wind_speed_10m, rain, snowfall)."
            )
        if not (len(times) == len(winds) == len(rains) == len(snows)) or not times:
            raise WeatherDataUnavailableError("Open-Meteo hourly arrays are empty or mismatched.")

        series: list[HourlyWeatherPoint] = []
        for raw_t, raw_w, raw_r, raw_s in zip(times, winds, rains, snows, strict=True):
            timestamp_utc = _parse_open_meteo_timestamp(raw_t)
            w_val = _parse_optional_float(raw_w, field_name="wind", raw_ts=raw_t)
            r_val = _parse_optional_float(raw_r, field_name="rain", raw_ts=raw_t)
            s_val = _parse_optional_float(raw_s, field_name="snowfall", raw_ts=raw_t)
            series.append(
                HourlyWeatherPoint(
                    timestamp_utc=timestamp_utc,
                    wind_speed_mph=convert_wind_to_mph(w_val, wind_unit) if w_val is not None else None,
                    rain_in_per_hr=convert_rain_to_inches_per_hr(r_val, rain_unit) if r_val is not None else None,
                    snow_in_per_hr=convert_snow_to_inches_per_hr(s_val, snow_unit) if s_val is not None else None,
                )
            )
        return series, source_units

    @staticmethod
    def _deserialize_cached_payload(
        cached_payload: dict[str, Any],
    ) -> tuple[list[HourlyWeatherPoint], dict[str, str]]:
        raw_series = cached_payload.get("series") or []
        units = cached_payload.get("source_units") or {
            "wind_speed_10m": "km/h",
            "rain": "mm",
            "snowfall": "cm",
        }
        series = [
            HourlyWeatherPoint(
                timestamp_utc=_parse_open_meteo_timestamp(item["t"]),
                wind_speed_mph=float(item["wind_mph"]) if item.get("wind_mph") is not None else None,
                rain_in_per_hr=float(item["rain_in_hr"]) if item.get("rain_in_hr") is not None else None,
                snow_in_per_hr=float(item["snow_in_hr"]) if item.get("snow_in_hr") is not None else None,
            )
            for item in raw_series
        ]
        return series, {str(k): str(v) for k, v in units.items()}

    def _build_cache_payload(
        self,
        series: list[HourlyWeatherPoint],
        units: dict[str, str],
    ) -> dict[str, Any]:
        return {
            "source_units": units,
            "series": [
                {
                    "t": pt.timestamp_utc.isoformat().replace("+00:00", "Z"),
                    "wind_mph": pt.wind_speed_mph,
                    "rain_in_hr": pt.rain_in_per_hr,
                    "snow_in_hr": pt.snow_in_per_hr,
                }
                for pt in series
            ],
        }

    def _save_cache_batch(
        self,
        entries: list[tuple[str, float, float, list[HourlyWeatherPoint], dict[str, str]]],
    ) -> None:
        if not entries:
            return
        now = timezone.now()
        expires_at = now + timedelta(minutes=self.cache_ttl_minutes)
        models = [
            WeatherForecastCache(
                cache_key=cache_key,
                latitude=lat,
                longitude=lon,
                forecast_days=self.forecast_days,
                hourly_payload=self._build_cache_payload(series, units),
                provider=self.provider_name[:32],
                expires_at=expires_at,
                created_at=now,
                updated_at=now,
            )
            for cache_key, lat, lon, series, units in entries
        ]
        with transaction.atomic():
            WeatherForecastCache.objects.bulk_create(
                models,
                update_conflicts=True,
                unique_fields=["cache_key"],
                update_fields=[
                    "latitude",
                    "longitude",
                    "forecast_days",
                    "hourly_payload",
                    "provider",
                    "expires_at",
                    "updated_at",
                ],
            )

    def _save_cache(
        self,
        *,
        cache_key: str,
        lat: float,
        lon: float,
        series: list[HourlyWeatherPoint],
        units: dict[str, str],
    ) -> None:
        self._save_cache_batch([(cache_key, lat, lon, series, units)])
