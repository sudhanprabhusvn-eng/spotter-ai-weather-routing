"""Shared domain exceptions for geocoding, routing, and weather modules."""

from __future__ import annotations

from rest_framework import status

from config.exceptions import DomainAPIError


class InvalidLocationError(DomainAPIError):
    code = "invalid_location"
    http_status = status.HTTP_400_BAD_REQUEST


class GeocodingError(DomainAPIError):
    code = "geocoding_error"
    http_status = status.HTTP_502_BAD_GATEWAY


class InvalidRoutingInputError(DomainAPIError):
    code = "invalid_routing_input"
    http_status = status.HTTP_400_BAD_REQUEST


class NoRouteFoundError(DomainAPIError):
    code = "no_route_found"
    http_status = status.HTTP_422_UNPROCESSABLE_ENTITY


class RoutingProviderError(DomainAPIError):
    code = "routing_provider_error"
    http_status = status.HTTP_502_BAD_GATEWAY

    def __init__(self, message: str, *, configuration_missing: bool = False) -> None:
        super().__init__(
            message,
            code="routing_provider_unconfigured" if configuration_missing else "routing_provider_error",
            http_status=status.HTTP_503_SERVICE_UNAVAILABLE if configuration_missing else status.HTTP_502_BAD_GATEWAY,
        )


class RoutingTimeoutError(DomainAPIError):
    code = "routing_timeout"
    http_status = status.HTTP_504_GATEWAY_TIMEOUT


class RateLimitError(DomainAPIError):
    code = "rate_limit_exceeded"
    http_status = status.HTTP_429_TOO_MANY_REQUESTS


class InvalidWeatherRequestError(DomainAPIError):
    code = "invalid_weather_request"
    http_status = status.HTTP_400_BAD_REQUEST


class WeatherDataUnavailableError(DomainAPIError):
    code = "weather_data_unavailable"
    http_status = status.HTTP_502_BAD_GATEWAY


class WeatherProviderError(DomainAPIError):
    code = "weather_provider_error"
    http_status = status.HTTP_502_BAD_GATEWAY


class WeatherTimeoutError(DomainAPIError):
    code = "weather_timeout"
    http_status = status.HTTP_504_GATEWAY_TIMEOUT
