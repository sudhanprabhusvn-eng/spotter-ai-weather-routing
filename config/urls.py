"""Root URL configuration for Spotter Weather-Aware Truck Routing."""

from django.conf import settings
from django.contrib import admin
from django.http import HttpRequest, HttpResponse
from django.urls import include, path, re_path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from config.exceptions import json_not_found_handler


def spa_index_view(request: HttpRequest) -> HttpResponse:
    """Serve built React SPA index.html when present, else clean JSON 404."""
    index_path = settings.FRONTEND_DIST_DIR / "index.html"
    if index_path.is_file():
        return HttpResponse(index_path.read_text(encoding="utf-8"), content_type="text/html; charset=utf-8")
    return json_not_found_handler(request)


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/v1/", include("apps.core.urls")),
    path("api/v1/routes/", include("apps.routing.urls")),
    path("api/v1/weather/", include("apps.weather.urls")),
    path("api/v1/schema/", SpectacularAPIView.as_view(), name="api-schema"),
    path("api/v1/docs/", SpectacularSwaggerView.as_view(url_name="api-schema"), name="api-docs"),
    re_path(r"^(?!api/|admin/|static/|assets/).*$", spa_index_view, name="spa-index"),
]

handler404 = "config.exceptions.json_not_found_handler"
handler500 = "config.exceptions.json_server_error_handler"
