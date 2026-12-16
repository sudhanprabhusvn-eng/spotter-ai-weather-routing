"""Database cache for Open-Meteo hourly coordinate forecasts."""

from __future__ import annotations

from django.db import models


class WeatherForecastCache(models.Model):
    cache_key = models.CharField(max_length=128, unique=True)
    latitude = models.FloatField()
    longitude = models.FloatField()
    forecast_days = models.PositiveSmallIntegerField(default=7)
    hourly_payload = models.JSONField()
    provider = models.CharField(max_length=32, default="Open-Meteo")
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [models.Index(fields=["expires_at"])]

    def __str__(self) -> str:
        return f"{self.cache_key} ({self.latitude:.2f}, {self.longitude:.2f})"
