"""Service and database health check view."""

from __future__ import annotations

from django.db import DatabaseError, connections
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView


class HealthCheckView(APIView):
    """Verify API and PostgreSQL database connectivity."""

    authentication_classes = []
    permission_classes = []

    @extend_schema(summary="Health and database check")
    def get(self, request: Request) -> Response:
        try:
            with connections["default"].cursor() as cursor:
                cursor.execute("SELECT 1;")
                cursor.fetchone()
        except DatabaseError:
            return Response(
                {
                    "success": False,
                    "status": "unhealthy",
                    "service": "spotter-weather-truck-routing",
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return Response(
            {
                "success": True,
                "status": "healthy",
                "service": "spotter-weather-truck-routing",
            },
            status=status.HTTP_200_OK,
        )
