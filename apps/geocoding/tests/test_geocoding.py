"""Unit tests for US endpoint geocoding, caching, and bounds validation."""

from __future__ import annotations

import httpx
import pytest
import respx

from apps.core.exceptions import InvalidLocationError
from apps.geocoding.models import GeocodeCache
from apps.geocoding.services import EndpointGeocoderService


@pytest.mark.django_db
@respx.mock
def test_geocode_endpoints_uses_census_batch_nominatim_and_caches() -> None:
    census_mock = respx.post(
        "https://geocoding.geo.census.gov/geocoder/locations/addressbatch"
    ).mock(
        return_value=httpx.Response(
            200,
            text='"0","4600 Silver Hill Road, Washington, DC 20233","Match","Exact","4600 SILVER HILL RD, WASHINGTON, DC, 20233","-76.92743,38.845985","1","L"\n',
        )
    )
    nom_mock = respx.get("https://nominatim.openstreetmap.org/search").mock(
        return_value=httpx.Response(
            200,
            json=[{"lat": "40.7128", "lon": "-74.0060", "display_name": "New York, NY, USA"}],
        )
    )

    svc = EndpointGeocoderService()
    p1, p2 = svc.geocode_endpoints(
        "4600 Silver Hill Road, Washington, DC 20233",
        "New York, NY",
    )
    assert p1.latitude == pytest.approx(38.845985)
    assert p2.longitude == pytest.approx(-74.0060)
    assert p1.cached is False and p2.cached is False
    assert GeocodeCache.objects.count() == 2

    # Second call hits DB cache cleanly with 0 extra HTTP requests
    p1_c, p2_c = svc.geocode_endpoints(
        "4600 Silver Hill Road, Washington, DC 20233",
        "New York, NY",
    )
    assert p1_c.cached is True and p2_c.cached is True
    assert census_mock.call_count == 1
    assert nom_mock.call_count == 1


@pytest.mark.django_db
@respx.mock
def test_geocode_rejects_non_us_coordinates() -> None:
    respx.get("https://nominatim.openstreetmap.org/search").mock(
        return_value=httpx.Response(
            200,
            json=[{"lat": "48.8566", "lon": "2.3522", "display_name": "Paris, France"}],
        )
    )
    with pytest.raises(InvalidLocationError):
        EndpointGeocoderService().geocode_endpoints("Chicago, IL", "Paris, France")
