from django.urls import path

from .views import RouteAlternativesView, RouteCheckpointsView

urlpatterns = [
    path("alternatives/", RouteAlternativesView.as_view(), name="route-alternatives"),
    path("checkpoints/", RouteCheckpointsView.as_view(), name="route-checkpoints"),
]
