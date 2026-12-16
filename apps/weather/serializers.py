"""Serializers for Weather-Aware Truck Routing endpoints."""

from __future__ import annotations

import math
from datetime import datetime

from rest_framework import serializers

from apps.core.serializers import (
    GeoJsonLineStringSerializer,
    LocationInputSerializer,
    parse_tz_aware_iso_datetime,
)
from apps.routing.services.checkpoints import ALLOWED_CHECKPOINT_INTERVALS


class WeatherRouteEvaluateRequestSerializer(serializers.Serializer):
    start = LocationInputSerializer()
    destination = LocationInputSerializer()
    departure_time = serializers.CharField(allow_blank=False, trim_whitespace=True)
    forecast_offset_hours = serializers.FloatField(
        required=False,
        default=0.0,
        min_value=0.0,
        max_value=48.0,
    )
    load_weight_lbs = serializers.FloatField(min_value=0.0)
    checkpoint_interval_miles = serializers.ChoiceField(
        choices=ALLOWED_CHECKPOINT_INTERVALS,
        required=False,
        default=25,
    )
    profile = serializers.ChoiceField(
        choices=("driving-hgv", "driving-car"),
        required=False,
        default="driving-hgv",
    )
    count = serializers.IntegerField(required=False, default=3, min_value=1, max_value=3)

    def validate_departure_time(self, value: str) -> datetime:
        return parse_tz_aware_iso_datetime(value, field_name="departure_time")

    def validate_load_weight_lbs(self, value: float) -> float:
        if not math.isfinite(value) or value < 0.0:
            raise serializers.ValidationError("Must be a finite non-negative number.")
        return float(value)

    def validate_forecast_offset_hours(self, value: float) -> float:
        if not math.isfinite(value) or value < 0.0 or value > 48.0:
            raise serializers.ValidationError("Must be a finite number between 0 and 48.")
        return float(value)


class CheckpointWeatherOutputSerializer(serializers.Serializer):
    forecast_timestamp = serializers.CharField()
    wind_speed_mph = serializers.FloatField()
    rain_in_per_hr = serializers.FloatField()
    snow_in_per_hr = serializers.FloatField()
    source_units = serializers.DictField(child=serializers.CharField())
    cached = serializers.BooleanField()


class CheckpointRiskOutputSerializer(serializers.Serializer):
    wind_risk = serializers.CharField()
    wind_risk_score = serializers.IntegerField()
    rain_risk = serializers.CharField()
    rain_risk_score = serializers.IntegerField()
    snow_risk = serializers.CharField()
    snow_risk_score = serializers.IntegerField()
    base_risk = serializers.CharField()
    base_risk_score = serializers.IntegerField()
    load_adjusted_risk = serializers.CharField()
    load_adjusted_risk_score = serializers.IntegerField()
    load_adjustment_applied = serializers.BooleanField()
    no_travel = serializers.BooleanField()
    no_travel_reasons = serializers.ListField(child=serializers.CharField())
    explanation = serializers.CharField()


class EvaluatedCheckpointOutputSerializer(serializers.Serializer):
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
    weather = CheckpointWeatherOutputSerializer()
    risks = CheckpointRiskOutputSerializer()


class RouteRiskSummaryOutputSerializer(serializers.Serializer):
    total_distance_miles = serializers.FloatField()
    low_miles = serializers.FloatField()
    moderate_miles = serializers.FloatField()
    high_miles = serializers.FloatField()
    severe_miles = serializers.FloatField()
    no_travel_miles = serializers.FloatField()
    average_risk_score = serializers.FloatField()
    overall_risk = serializers.CharField()
    overall_risk_score = serializers.IntegerField()
    no_travel = serializers.BooleanField()
    no_travel_reasons = serializers.ListField(child=serializers.CharField())
    score_scale = serializers.DictField(child=serializers.IntegerField())


class EvaluatedRouteOutputSerializer(serializers.Serializer):
    rank = serializers.IntegerField()
    is_recommended = serializers.BooleanField()
    is_safe = serializers.BooleanField()
    travel_status = serializers.CharField()
    route_id = serializers.CharField()
    summary = serializers.CharField()
    strategy = serializers.CharField()
    distance_miles = serializers.FloatField()
    duration_minutes = serializers.FloatField()
    geometry = GeoJsonLineStringSerializer()
    risk_summary = RouteRiskSummaryOutputSerializer()
    checkpoints = EvaluatedCheckpointOutputSerializer(many=True)


class WeatherRouteEvaluateResponseSerializer(serializers.Serializer):
    success = serializers.BooleanField()
    query = serializers.DictField()
    routing = serializers.DictField()
    weather_provider = serializers.CharField()
    recommendation = serializers.DictField()
    methodology = serializers.DictField()
    routes = EvaluatedRouteOutputSerializer(many=True)
