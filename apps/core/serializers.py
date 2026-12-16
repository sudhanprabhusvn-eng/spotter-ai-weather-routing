"""Shared DRF serializers and timezone-aware ISO datetime parsing."""

from __future__ import annotations

from datetime import datetime

from rest_framework import serializers


def parse_tz_aware_iso_datetime(raw: str, *, field_name: str = "departure_time") -> datetime:
    """Parse an ISO-8601 datetime string strictly requiring an explicit timezone offset."""
    cleaned = (raw or "").strip()
    if not cleaned:
        raise serializers.ValidationError(f"{field_name} cannot be blank.")
    normalized = cleaned[:-1] + "+00:00" if cleaned.endswith("Z") else cleaned
    try:
        parsed = datetime.fromisoformat(normalized)
    except ValueError as exc:
        raise serializers.ValidationError(
            f"{field_name} must be a valid ISO-8601 datetime with timezone offset."
        ) from exc
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise serializers.ValidationError(
            f"{field_name} must include a timezone offset (for example '2026-12-16T08:00:00-05:00' or 'Z')."
        )
    return parsed


class LocationInputSerializer(serializers.Serializer):
    """Location input specifying a non-empty US address or city/state string."""

    address = serializers.CharField(allow_blank=False, trim_whitespace=True, max_length=300)


class CoordinateOutputSerializer(serializers.Serializer):
    latitude = serializers.FloatField()
    longitude = serializers.FloatField()


class GeoJsonLineStringSerializer(serializers.Serializer):
    type = serializers.ChoiceField(choices=("LineString",))
    coordinates = serializers.ListField(
        child=serializers.ListField(child=serializers.FloatField(), min_length=2, max_length=3),
        min_length=2,
    )
