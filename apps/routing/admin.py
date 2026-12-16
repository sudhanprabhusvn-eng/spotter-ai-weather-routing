from django.contrib import admin

from .models import AlternativeRouteCache


@admin.register(AlternativeRouteCache)
class AlternativeRouteCacheAdmin(admin.ModelAdmin):
    list_display = ("cache_key", "profile", "returned_count", "requested_count", "provider", "expires_at")
    search_fields = ("cache_key",)
