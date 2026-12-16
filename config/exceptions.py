"""Deterministic JSON error envelope, domain exception mapping, and secret redaction."""

from __future__ import annotations

import logging
import re
from typing import Any

from django.conf import settings
from django.http import HttpRequest, JsonResponse
from rest_framework import status
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_default_exception_handler

logger = logging.getLogger("spotter.exceptions")

_SECRET_PATTERN = re.compile(
    r"(?i)((?:authorization|api[_-]?key|token|secret|password)\s*[:=]\s*)(['\"]?)([^\s'\",;}]+)\2"
)
_URL_PARAM_PATTERN = re.compile(r"(?i)([?&](?:api_key|key|token|secret)=)([^&\s]+)")


def redact_secrets(text: str) -> str:
    """Scrub API keys, tokens, and passwords from error strings."""
    cleaned = _SECRET_PATTERN.sub(r"\1\2[REDACTED]\2", str(text))
    cleaned = _URL_PARAM_PATTERN.sub(r"\1[REDACTED]", cleaned)
    configured_key = getattr(settings, "ORS_API_KEY", "") or ""
    if len(configured_key) >= 8:
        cleaned = cleaned.replace(configured_key, "[REDACTED]")
    return cleaned


def _sanitize_value(value: Any) -> Any:
    if isinstance(value, str):
        return redact_secrets(value)
    if isinstance(value, dict):
        return {str(k): _sanitize_value(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_sanitize_value(v) for v in value]
    return value


class DomainAPIError(Exception):
    """Base structured exception mapped to deterministic DRF error responses."""

    code = "api_error"
    http_status = status.HTTP_400_BAD_REQUEST

    def __init__(
        self,
        message: str,
        *,
        code: str | None = None,
        http_status: int | None = None,
        details: dict[str, Any] | None = None,
        retry_after_seconds: int | None = None,
    ) -> None:
        self.message = redact_secrets(message)
        if code is not None:
            self.code = code
        if http_status is not None:
            self.http_status = http_status
        self.details = _sanitize_value(details) if details else None
        self.retry_after_seconds = retry_after_seconds
        super().__init__(self.message)


def custom_exception_handler(exc: Exception, context: dict[str, Any]) -> Response:
    """Convert domain and DRF exceptions into deterministic JSON error envelopes."""
    if isinstance(exc, DomainAPIError):
        payload: dict[str, Any] = {
            "success": False,
            "error": {
                "code": exc.code,
                "message": exc.message,
            },
        }
        if exc.details:
            payload["error"]["details"] = exc.details
        headers = {}
        if exc.retry_after_seconds is not None:
            headers["Retry-After"] = str(max(1, int(exc.retry_after_seconds)))
        return Response(payload, status=exc.http_status, headers=headers)

    response = drf_default_exception_handler(exc, context)
    if response is not None:
        if isinstance(exc, DRFValidationError):
            msg = "Request validation failed."
            code = "validation_error"
        else:
            detail = response.data.get("detail") if isinstance(response.data, dict) else None
            msg = redact_secrets(str(detail or "Request failed."))
            code = getattr(exc, "default_code", "api_error")
        return Response(
            {
                "success": False,
                "error": {
                    "code": str(code),
                    "message": msg,
                    "details": _sanitize_value(response.data),
                },
            },
            status=response.status_code,
        )

    logger.exception("Unhandled server exception: %s", type(exc).__name__)
    return Response(
        {
            "success": False,
            "error": {
                "code": "internal_server_error",
                "message": "An unexpected internal error occurred.",
            },
        },
        status=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )


def json_not_found_handler(request: HttpRequest, exception: Exception | None = None) -> JsonResponse:
    return JsonResponse(
        {
            "success": False,
            "error": {"code": "not_found", "message": "Requested endpoint was not found."},
        },
        status=404,
    )


def json_server_error_handler(request: HttpRequest) -> JsonResponse:
    return JsonResponse(
        {
            "success": False,
            "error": {"code": "internal_server_error", "message": "An unexpected server error occurred."},
        },
        status=500,
    )
