from django.contrib import admin

from .models import WeatherForecastCache


@admin.register(WeatherForecastCache)
class WeatherForecastCacheAdmin(admin.ModelAdmin):
    list_display = ("cache_key", "latitude", "longitude", "provider", "expires_at")
    search_fields = ("cache_key",)
