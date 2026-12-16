"""Database cache for multi-route ORS alternatives."""

from __future__ import annotations

from django.db import models


class AlternativeRouteCache(models.Model):
    cache_key = models.CharField(max_length=128, unique=True)
    origin_lat = models.FloatField()
    origin_lon = models.FloatField()
    destination_lat = models.FloatField()
    destination_lon = models.FloatField()
    profile = models.CharField(max_length=32)
    requested_count = models.PositiveSmallIntegerField(default=3)
    returned_count = models.PositiveSmallIntegerField(default=1)
    provider = models.CharField(max_length=64)
    routes_payload = models.JSONField()
    limitations = models.JSONField(default=list)
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [models.Index(fields=["expires_at"])]

    def __str__(self) -> str:
        return f"{self.cache_key} ({self.returned_count}/{self.requested_count})"
