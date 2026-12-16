"""DRF serializers for route alternatives and checkpoint sampling endpoints."""

from __future__ import annotations

import math
from datetime import datetime

from rest_framework import serializers

from apps.core.serializers import (
    CoordinateOutputSerializer,
    GeoJsonLineStringSerializer,
    LocationInputSerializer,
    parse_tz_aware_iso_datetime,
)
from apps.routing.services.checkpoints import ALLOWED_CHECKPOINT_INTERVALS


class RouteAlternativesRequestSerializer(serializers.Serializer):
    start = LocationInputSerializer()
    destination = LocationInputSerializer()
    profile = serializers.ChoiceField(
        choices=("driving-hgv", "driving-car"),
        required=False,
        default="driving-hgv",
    )
    count = serializers.IntegerField(required=False, default=3, min_value=1, max_value=3)


class RouteAlternativeItemSerializer(serializers.Serializer):
    route_id = serializers.CharField()
    summary = serializers.CharField()
    strategy = serializers.CharField()
    distance_miles = serializers.FloatField()
    duration_minutes = serializers.FloatField()
    geometry = GeoJsonLineStringSerializer()


class RouteAlternativesResponseSerializer(serializers.Serializer):
    success = serializers.BooleanField()
    origin = CoordinateOutputSerializer()
    destination = CoordinateOutputSerializer()
    provider = serializers.DictField()
    requested_count = serializers.IntegerField()
    returned_count = serializers.IntegerField()
    has_three_routes = serializers.BooleanField()
    limitations = serializers.ListField(child=serializers.CharField())
    routes = RouteAlternativeItemSerializer(many=True)


class RouteCheckpointsRequestSerializer(serializers.Serializer):
    route_id = serializers.CharField(required=False, default="route-custom", max_length=64)
    geometry = GeoJsonLineStringSerializer()
    distance_miles = serializers.FloatField(required=False, min_value=0.001)
    duration_minutes = serializers.FloatField(min_value=0.0)
    departure_time = serializers.CharField(allow_blank=False, trim_whitespace=True)
    interval_miles = serializers.ChoiceField(
        choices=ALLOWED_CHECKPOINT_INTERVALS,
        required=False,
        default=25,
    )

    def validate_departure_time(self, value: str) -> datetime:
        return parse_tz_aware_iso_datetime(value, field_name="departure_time")

    def validate_duration_minutes(self, value: float) -> float:
        if not math.isfinite(value) or value < 0.0:
            raise serializers.ValidationError("Must be a finite non-negative number.")
        return float(value)


class CheckpointOutputSerializer(serializers.Serializer):
    sequence_number = serializers.IntegerField()
    route_id = serializers.CharField()
    latitude = serializers.FloatField()
    longitude = serializers.FloatField()
    cumulative_distance_miles = serializers.FloatField()
    segment_distance_miles = serializers.FloatField()
    is_origin = serializers.BooleanField()
    is_destination = serializers.BooleanField()
    estimated_elapsed_minutes = serializers.FloatField()
    estimated_arrival_time = serializers.CharField()
    estimated_arrival_utc = serializers.CharField()


class RouteCheckpointsResponseSerializer(serializers.Serializer):
    success = serializers.BooleanField()
    route_id = serializers.CharField()
    interval_miles = serializers.IntegerField()
    total_distance_miles = serializers.FloatField()
    eta_method = serializers.CharField()
    eta_disclaimer = serializers.CharField()
    checkpoints = CheckpointOutputSerializer(many=True)
