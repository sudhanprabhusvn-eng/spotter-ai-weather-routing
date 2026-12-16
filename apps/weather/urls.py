from django.urls import path

from .views import WeatherRouteEvaluateView

urlpatterns = [
    path("routes/evaluate/", WeatherRouteEvaluateView.as_view(), name="weather-routes-evaluate"),
]
