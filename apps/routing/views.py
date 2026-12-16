"""DRF views for alternative route generation and checkpoint/ETA calculation."""

from __future__ import annotations

from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.routing.services.checkpoints import generate_route_checkpoints
from apps.routing.services.eta import ETA_DISCLAIMER, ETA_METHOD, compute_checkpoints_with_etas
from apps.routing.services.route_service import RouteOrchestrationService

from .serializers import (
    RouteAlternativesRequestSerializer,
    RouteAlternativesResponseSerializer,
    RouteCheckpointsRequestSerializer,
    RouteCheckpointsResponseSerializer,
)


class RouteAlternativesView(APIView):
    """Generate up to three genuine alternative driving routes between two US locations."""

    authentication_classes = []
    permission_classes = []

    @extend_schema(
        request=RouteAlternativesRequestSerializer,
        responses={200: RouteAlternativesResponseSerializer},
        summary="Generate up to three alternative driving routes",
    )
    def post(self, request: Request) -> Response:
        serializer = RouteAlternativesRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        v = serializer.validated_data

        res = RouteOrchestrationService().get_alternative_routes(
            v["start"]["address"],
            v["destination"]["address"],
            count=v["count"],
            profile=v["profile"],
        )

        return Response(
            {
                "success": True,
                "origin": {"latitude": res.origin.latitude, "longitude": res.origin.longitude},
                "destination": {
                    "latitude": res.destination.latitude,
                    "longitude": res.destination.longitude,
                },
                "provider": {"name": res.provider, "cached": res.cached, "profile": res.profile},
                "requested_count": res.requested_count,
                "returned_count": res.returned_count,
                "has_three_routes": res.returned_count == 3,
                "limitations": list(res.limitations),
                "routes": [
                    {
                        "route_id": r.route_id,
                        "summary": r.summary,
                        "strategy": r.strategy,
                        "distance_miles": round(r.distance_miles, 4),
                        "duration_minutes": round(r.duration_minutes, 4),
                        "geometry": r.geometry,
                    }
                    for r in res.routes
                ],
            },
            status=status.HTTP_200_OK,
        )


class RouteCheckpointsView(APIView):
    """Sample weather checkpoints along a GeoJSON LineString route and compute DST-safe ETAs."""

    authentication_classes = []
    permission_classes = []

    @extend_schema(
        request=RouteCheckpointsRequestSerializer,
        responses={200: RouteCheckpointsResponseSerializer},
        summary="Generate route checkpoints and distance-based ETAs",
    )
    def post(self, request: Request) -> Response:
        serializer = RouteCheckpointsRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        v = serializer.validated_data

        cp_res = generate_route_checkpoints(
            route_id=v["route_id"],
            geometry=v["geometry"],
            interval_miles=v["interval_miles"],
            total_distance_miles=v.get("distance_miles"),
        )
        etas = compute_checkpoints_with_etas(
            cp_res.checkpoints,
            departure_time=v["departure_time"],
            total_duration_minutes=v["duration_minutes"],
            total_distance_miles=cp_res.total_distance_miles,
        )

        return Response(
            {
                "success": True,
                "route_id": cp_res.route_id,
                "interval_miles": cp_res.interval_miles,
                "total_distance_miles": cp_res.total_distance_miles,
                "eta_method": ETA_METHOD,
                "eta_disclaimer": ETA_DISCLAIMER,
                "checkpoints": [
                    {
                        "sequence_number": item.checkpoint.sequence_number,
                        "route_id": item.checkpoint.route_id,
                        "latitude": item.checkpoint.latitude,
                        "longitude": item.checkpoint.longitude,
                        "cumulative_distance_miles": item.checkpoint.cumulative_distance_miles,
                        "segment_distance_miles": item.checkpoint.segment_distance_miles,
                        "is_origin": item.checkpoint.is_origin,
                        "is_destination": item.checkpoint.is_destination,
                        "estimated_elapsed_minutes": item.estimated_elapsed_minutes,
                        "estimated_arrival_time": item.estimated_arrival_time.isoformat(),
                        "estimated_arrival_utc": item.estimated_arrival_utc.isoformat().replace(
                            "+00:00", "Z"
                        ),
                    }
                    for item in etas
                ],
            },
            status=status.HTTP_200_OK,
        )
