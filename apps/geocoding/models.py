"""Database cache for geocoded US origin and destination queries."""

from __future__ import annotations

from django.db import models


class GeocodeCache(models.Model):
    normalized_query = models.CharField(max_length=300, unique=True)
    raw_query = models.CharField(max_length=300)
    latitude = models.FloatField()
    longitude = models.FloatField()
    matched_address = models.CharField(max_length=350, blank=True, default="")
    provider = models.CharField(max_length=40)
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [models.Index(fields=["expires_at"])]

    def __str__(self) -> str:
        return f"{self.normalized_query} ({self.latitude:.4f}, {self.longitude:.4f})"
