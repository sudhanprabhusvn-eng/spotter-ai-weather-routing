from django.contrib import admin

from .models import GeocodeCache


@admin.register(GeocodeCache)
class GeocodeCacheAdmin(admin.ModelAdmin):
    list_display = ("normalized_query", "latitude", "longitude", "provider", "expires_at")
    search_fields = ("normalized_query", "matched_address")
