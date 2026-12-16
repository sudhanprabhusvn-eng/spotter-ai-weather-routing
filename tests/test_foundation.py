"""Foundation, CORS, exception redaction, and health endpoint tests."""

from __future__ import annotations

from unittest.mock import patch

import pytest
from django.core.exceptions import ImproperlyConfigured
from django.db import DatabaseError
from rest_framework.test import APIClient

from config.exceptions import DomainAPIError, redact_secrets


def test_secret_redaction_scrubs_keys_and_tokens(settings) -> None:
    settings.ORS_API_KEY = "super-secret-ors-key-12345"
    exc = DomainAPIError(
        "Failed calling ?api_key=abc123 Authorization: Bearer xyz with super-secret-ors-key-12345",
        details={"header": "Authorization=secret_tok"},
    )
    assert "super-secret-ors-key-12345" not in exc.message
    assert "abc123" not in exc.message
    assert "[REDACTED]" in exc.message
    assert "secret_tok" not in str(exc.details)


@pytest.mark.django_db
def test_health_endpoint_returns_healthy_and_handles_db_outage() -> None:
    client = APIClient()
    ok = client.get("/api/v1/health/")
    assert ok.status_code == 200
    assert ok.json()["status"] == "healthy"

    with patch("apps.core.views.connections") as mock_conns:
        mock_conns.__getitem__.return_value.cursor.side_effect = DatabaseError("down")
        fail = client.get("/api/v1/health/")
    assert fail.status_code == 503
    assert fail.json()["status"] == "unhealthy"


def test_cors_allows_local_vite_in_debug(settings) -> None:
    settings.CORS_ALLOWED_ORIGINS = ["http://localhost:5173"]
    client = APIClient()
    resp = client.options("/api/v1/health/", HTTP_ORIGIN="http://localhost:5173")
    assert resp.status_code == 204
    assert resp["Access-Control-Allow-Origin"] == "http://localhost:5173"


def test_redact_helper_handles_query_strings() -> None:
    assert "secretval" not in redact_secrets("https://example.com?token=secretval&ok=1")
    assert ImproperlyConfigured is not None


def test_spa_fallback_serves_dist_index_and_preserves_api_404(settings, tmp_path) -> None:
    client = APIClient()
    api_404 = client.get("/api/v1/nonexistent/")
    assert api_404.status_code == 404
    assert api_404.json()["error"]["code"] == "not_found"

    dist_dir = tmp_path / "dist"
    dist_dir.mkdir()
    (dist_dir / "index.html").write_text("<html><body>Spotter SPA</body></html>", encoding="utf-8")
    settings.FRONTEND_DIST_DIR = dist_dir

    spa = client.get("/")
    assert spa.status_code == 200
    assert b"Spotter SPA" in spa.content
