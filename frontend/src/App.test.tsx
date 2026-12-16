import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import L from "leaflet";
import { describe, expect, it, vi } from "vitest";
import App from "./App";
import type { WeatherRouteEvaluateResponseDto } from "./types/api";
import { buildCorridorHeatmapData } from "./utils/weather";

const {
  panToSpy,
  openPopupSpy,
  polylineSpy,
  circleMarkerSpy,
  fitBoundsSpy,
  setStyleSpy,
  setRadiusSpy,
  bringToFrontSpy,
  offSpy,
  mapRemoveSpy,
  mapFactorySpy,
  layerGroupClearSpies,
} = vi.hoisted(() => ({
  panToSpy: vi.fn(),
  openPopupSpy: vi.fn(),
  polylineSpy: vi.fn(),
  circleMarkerSpy: vi.fn(),
  fitBoundsSpy: vi.fn(),
  setStyleSpy: vi.fn(),
  setRadiusSpy: vi.fn(),
  bringToFrontSpy: vi.fn(),
  offSpy: vi.fn(),
  mapRemoveSpy: vi.fn(),
  mapFactorySpy: vi.fn(),
  layerGroupClearSpies: [] as ReturnType<typeof vi.fn>[],
}));

vi.mock("leaflet", () => {
  const createLayer = () => ({
    bindPopup: vi.fn().mockReturnThis(),
    setPopupContent: vi.fn().mockReturnThis(),
    on: vi.fn().mockReturnThis(),
    off: offSpy.mockReturnThis(),
    addTo: vi.fn().mockReturnThis(),
    setStyle: setStyleSpy.mockReturnThis(),
    setRadius: setRadiusSpy.mockReturnThis(),
    bringToFront: bringToFrontSpy.mockReturnThis(),
    openPopup: openPopupSpy,
    getLatLng: vi.fn(() => ({ lat: 39.75, lng: -75.5 })),
  });

  polylineSpy.mockImplementation(() => createLayer());
  circleMarkerSpy.mockImplementation(() => createLayer());

  const panes = new Map<string, { style: Record<string, string> }>();
  const mapMock = {
    setView: vi.fn().mockReturnThis(),
    fitBounds: fitBoundsSpy.mockReturnThis(),
    panTo: panToSpy.mockReturnThis(),
    createPane: vi.fn((name: string) => {
      const pane = { style: {} as Record<string, string> };
      panes.set(name, pane);
      return pane;
    }),
    getPane: vi.fn((name: string) => panes.get(name)),
    remove: mapRemoveSpy,
  };
  mapFactorySpy.mockImplementation(() => mapMock);

  return {
    default: {
      map: mapFactorySpy,
      tileLayer: vi.fn(() => ({ addTo: vi.fn() })),
      layerGroup: vi.fn(() => {
        const clearSpy = vi.fn();
        layerGroupClearSpies.push(clearSpy);
        return { addTo: vi.fn().mockReturnThis(), clearLayers: clearSpy };
      }),
      polyline: polylineSpy,
      circleMarker: circleMarkerSpy,
      latLngBounds: vi.fn((pts: unknown[]) => ({ pts })),
    },
  };
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function healthResponse(): Response {
  return jsonResponse({
    success: true,
    status: "healthy",
    service: "spotter-weather-truck-routing",
  });
}

function buildSampleResponse(
  overrides: Partial<WeatherRouteEvaluateResponseDto> = {}
): WeatherRouteEvaluateResponseDto {
  return {
    success: true,
    query: {
      origin: { latitude: 38.845985, longitude: -76.92743 },
      destination: { latitude: 40.748817, longitude: -73.985428 },
      departure_time: "2026-12-16T08:00:00-05:00",
      effective_departure_time: "2026-12-16T08:00:00-05:00",
      forecast_offset_hours: 0,
      load_weight_lbs: 42000,
      checkpoint_interval_miles: 50,
      profile: "driving-hgv",
    },
    routing: {
      provider: "OpenRouteService",
      cached: false,
      requested_count: 3,
      returned_count: 3,
      has_three_routes: true,
      limitations: [],
    },
    weather_provider: "Open-Meteo",
    recommendation: {
      safe_route_available: true,
      status: "SAFE_ROUTE_RECOMMENDED",
      recommended_route_id: "route-1-safe",
      message: "Recommended route-1-safe: 0.00 Severe mi, 0.00 High mi, avg risk 1.00, 220.0 min.",
      ranking_priority: ["Safe routes before No Travel routes"],
    },
    methodology: {
      eta_method: "distance_proportional_estimate",
      eta_disclaimer: "Distance-based duration interpolation estimate; does not model live traffic.",
      weather_unit_conversions: "km/h -> mph, mm -> in/hr, cm -> in/hr",
      risk_score_scale: { Low: 1, Moderate: 2, High: 3, Severe: 4, "No Travel": 5 },
      segment_mileage_rule: "max adjacent checkpoint risk",
      ranking_criteria: [],
    },
    routes: [
      {
        rank: 1,
        is_recommended: true,
        is_safe: true,
        travel_status: "SAFE",
        route_id: "route-1-safe",
        summary: "Route 1 (ors_shortest): 220.0 mi",
        strategy: "ors_shortest",
        distance_miles: 220.0,
        duration_minutes: 220.0,
        geometry: {
          type: "LineString",
          coordinates: [
            [-76.92743, 38.845985],
            [-75.8, 39.95],
            [-73.985428, 40.748817],
          ],
        },
        risk_summary: {
          total_distance_miles: 220.0,
          low_miles: 170.0,
          moderate_miles: 50.0,
          high_miles: 0.0,
          severe_miles: 0.0,
          no_travel_miles: 0.0,
          average_risk_score: 1.23,
          overall_risk: "Moderate",
          overall_risk_score: 2,
          no_travel: false,
          no_travel_reasons: [],
          score_scale: { Low: 1, Moderate: 2, High: 3, Severe: 4, "No Travel": 5 },
        },
        checkpoints: [
          {
            sequence_number: 1,
            route_id: "route-1-safe",
            latitude: 38.845985,
            longitude: -76.92743,
            cumulative_distance_miles: 0.0,
            segment_distance_miles: 0.0,
            is_origin: true,
            is_destination: false,
            estimated_elapsed_minutes: 0.0,
            estimated_arrival_time: "2026-12-16T08:00:00-05:00",
            estimated_arrival_utc: "2026-12-16T13:00:00Z",
            weather: {
              forecast_timestamp: "2026-12-16T13:00:00Z",
              wind_speed_mph: 12.4,
              rain_in_per_hr: 0.0,
              snow_in_per_hr: 0.0,
              source_units: { wind_speed_10m: "km/h", rain: "mm", snowfall: "cm" },
              cached: false,
            },
            risks: {
              wind_risk: "Low",
              wind_risk_score: 1,
              rain_risk: "Low",
              rain_risk_score: 1,
              snow_risk: "Low",
              snow_risk_score: 1,
              base_risk: "Low",
              base_risk_score: 1,
              load_adjusted_risk: "Low",
              load_adjusted_risk_score: 1,
              load_adjustment_applied: false,
              no_travel: false,
              no_travel_reasons: [],
              explanation: "Overall risk is Low.",
            },
          },
          {
            sequence_number: 2,
            route_id: "route-1-safe",
            latitude: 40.748817,
            longitude: -73.985428,
            cumulative_distance_miles: 220.0,
            segment_distance_miles: 220.0,
            is_origin: false,
            is_destination: true,
            estimated_elapsed_minutes: 220.0,
            estimated_arrival_time: "2026-12-16T11:40:00-05:00",
            estimated_arrival_utc: "2026-12-16T16:40:00Z",
            weather: {
              forecast_timestamp: "2026-12-16T17:00:00Z",
              wind_speed_mph: 27.5,
              rain_in_per_hr: 0.12,
              snow_in_per_hr: 0.0,
              source_units: { wind_speed_10m: "km/h", rain: "mm", snowfall: "cm" },
              cached: false,
            },
            risks: {
              wind_risk: "Moderate",
              wind_risk_score: 2,
              rain_risk: "Moderate",
              rain_risk_score: 2,
              snow_risk: "Low",
              snow_risk_score: 1,
              base_risk: "Moderate",
              base_risk_score: 2,
              load_adjusted_risk: "Moderate",
              load_adjusted_risk_score: 2,
              load_adjustment_applied: false,
              no_travel: false,
              no_travel_reasons: [],
              explanation: "Overall risk is Moderate.",
            },
          },
        ],
      },
      {
        rank: 2,
        is_recommended: false,
        is_safe: true,
        travel_status: "SAFE",
        route_id: "route-2-severe",
        summary: "Route 2 (ors_recommended): 200.0 mi",
        strategy: "ors_recommended",
        distance_miles: 200.0,
        duration_minutes: 180.0,
        geometry: {
          type: "LineString",
          coordinates: [
            [-76.92743, 38.845985],
            [-75.5, 39.75],
            [-73.985428, 40.748817],
          ],
        },
        risk_summary: {
          total_distance_miles: 200.0,
          low_miles: 100.0,
          moderate_miles: 0.0,
          high_miles: 0.0,
          severe_miles: 100.0,
          no_travel_miles: 0.0,
          average_risk_score: 2.5,
          overall_risk: "Severe",
          overall_risk_score: 4,
          no_travel: false,
          no_travel_reasons: [],
          score_scale: { Low: 1, Moderate: 2, High: 3, Severe: 4, "No Travel": 5 },
        },
        checkpoints: [
          {
            sequence_number: 1,
            route_id: "route-2-severe",
            latitude: 39.75,
            longitude: -75.5,
            cumulative_distance_miles: 100.0,
            segment_distance_miles: 100.0,
            is_origin: false,
            is_destination: false,
            estimated_elapsed_minutes: 90.0,
            estimated_arrival_time: "2026-12-16T09:30:00-05:00",
            estimated_arrival_utc: "2026-12-16T14:30:00Z",
            weather: {
              forecast_timestamp: "2026-12-16T14:00:00Z",
              wind_speed_mph: 41.0,
              rain_in_per_hr: 0.0,
              snow_in_per_hr: 0.0,
              source_units: { wind_speed_10m: "km/h", rain: "mm", snowfall: "cm" },
              cached: false,
            },
            risks: {
              wind_risk: "High",
              wind_risk_score: 3,
              rain_risk: "Low",
              rain_risk_score: 1,
              snow_risk: "Low",
              snow_risk_score: 1,
              base_risk: "High",
              base_risk_score: 3,
              load_adjusted_risk: "Severe",
              load_adjusted_risk_score: 4,
              load_adjustment_applied: true,
              no_travel: false,
              no_travel_reasons: [],
              explanation: "Wind 41.0 mph with > 40,000 lb escalated to Severe.",
            },
          },
        ],
      },
      {
        rank: 3,
        is_recommended: false,
        is_safe: false,
        travel_status: "NO_TRAVEL",
        route_id: "route-3-unsafe",
        summary: "Route 3: 210.0 mi",
        strategy: "ors_via_corridor_side_a",
        distance_miles: 210.0,
        duration_minutes: 200.0,
        geometry: {
          type: "LineString",
          coordinates: [
            [-76.92743, 38.845985],
            [-75.1, 39.35],
            [-73.985428, 40.748817],
          ],
        },
        risk_summary: {
          total_distance_miles: 210.0,
          low_miles: 110.0,
          moderate_miles: 0.0,
          high_miles: 0.0,
          severe_miles: 0.0,
          no_travel_miles: 100.0,
          average_risk_score: 2.9,
          overall_risk: "No Travel",
          overall_risk_score: 5,
          no_travel: true,
          no_travel_reasons: ["Snow 3.50 in/hr triggers No Travel."],
          score_scale: { Low: 1, Moderate: 2, High: 3, Severe: 4, "No Travel": 5 },
        },
        checkpoints: [],
      },
    ],
    ...overrides,
  };
}

describe("Spotter Weather-Aware Truck Routing App", () => {
  it("validates inputs before requesting backend and displays HTTP errors", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(healthResponse())
      .mockResolvedValueOnce(
        jsonResponse({ success: false, error: { code: "weather_data_unavailable", message: "Missing data." } }, 502)
      );

    render(<App />);
    await waitFor(() => expect(screen.getByText("API Connected")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /Evaluate Weather Routes/i }));
    expect(screen.getByText("Enter a valid USA starting address or city.")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText(/Origin Address/i), { target: { value: "Washington, DC" } });
    fireEvent.change(screen.getByLabelText(/^Destination Address/i), { target: { value: "New York, NY" } });
    fireEvent.click(screen.getByRole("button", { name: /Evaluate Weather Routes/i }));

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByText("weather_data_unavailable")).toBeInTheDocument();
    fetchMock.mockRestore();
  });

  it("evaluates 3 routes, syncs 0-48h slider & heatmap without rebuilding polylines, and cleans up on unmount", async () => {
    layerGroupClearSpies.length = 0;
    mapFactorySpy.mockClear();
    mapRemoveSpy.mockClear();
    polylineSpy.mockClear();
    circleMarkerSpy.mockClear();
    fitBoundsSpy.mockClear();
    panToSpy.mockClear();
    openPopupSpy.mockClear();
    offSpy.mockClear();

    const baseSample = buildSampleResponse();
    const offset24Sample = buildSampleResponse({
      query: { ...baseSample.query, forecast_offset_hours: 24, effective_departure_time: "2026-12-17T08:00:00-05:00" },
    });
    offset24Sample.routes[0].checkpoints[1].weather.wind_speed_mph = 48.0;

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(healthResponse())
      .mockResolvedValueOnce(jsonResponse(baseSample))
      .mockResolvedValueOnce(jsonResponse(offset24Sample))
      .mockResolvedValueOnce(jsonResponse(baseSample));

    const { unmount } = render(<App />);
    await waitFor(() => expect(screen.getByText("API Connected")).toBeInTheDocument());

    expect(layerGroupClearSpies).toHaveLength(3);
    const [heatmapClearSpy, routeClearSpy, cpClearSpy] = layerGroupClearSpies;

    fireEvent.change(screen.getByLabelText(/Origin Address/i), { target: { value: "Washington, DC" } });
    fireEvent.change(screen.getByLabelText(/^Destination Address/i), { target: { value: "New York, NY" } });
    fireEvent.change(screen.getByLabelText(/Departure Date & Time/i), { target: { value: "2026-12-16T08:00" } });
    fireEvent.click(screen.getByRole("button", { name: /Every 50 mi/i }));
    fireEvent.click(screen.getByRole("button", { name: /Evaluate Weather Routes/i }));

    await waitFor(() => expect(screen.getByText(/Recommended Safe Route: route-1-safe/i)).toBeInTheDocument());
    expect(L.polyline).toHaveBeenCalledTimes(3);
    expect(fitBoundsSpy).toHaveBeenCalledTimes(1);

    // Select checkpoint #2 -> preserves route/checkpoint layers
    heatmapClearSpy.mockClear();
    routeClearSpy.mockClear();
    cpClearSpy.mockClear();
    polylineSpy.mockClear();
    fitBoundsSpy.mockClear();

    fireEvent.click(screen.getByText("220.0 mi", { selector: "td" }).closest("tr")!);
    expect(within(screen.getByLabelText("Selected checkpoint details")).getByText("Checkpoint #2")).toBeInTheDocument();
    expect(routeClearSpy).not.toHaveBeenCalled();
    expect(fitBoundsSpy).not.toHaveBeenCalled();
    expect(panToSpy).toHaveBeenCalled();
    expect(openPopupSpy).toHaveBeenCalled();

    // Slide to +24h -> refreshes weather/heatmap WITHOUT rebuilding route polylines or fitBounds
    const slider = screen.getByRole("slider", { name: /Forecast offset hours/i });
    fireEvent.change(slider, { target: { value: "24" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3), { timeout: 2000 });
    await waitFor(() =>
      expect(within(screen.getByLabelText("Selected checkpoint details")).getByText("48.0 mph")).toBeInTheDocument()
    );
    expect(routeClearSpy).not.toHaveBeenCalled();
    expect(polylineSpy).not.toHaveBeenCalled();
    expect(fitBoundsSpy).not.toHaveBeenCalled();
    expect(heatmapClearSpy).toHaveBeenCalled();

    // Reset to 0h
    fireEvent.click(screen.getByRole("button", { name: /Reset to 0h/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    expect(screen.getByTestId("forecast-offset-badge")).toHaveTextContent("+0 hours (Departure)");

    unmount();
    expect(offSpy).toHaveBeenCalled();
    expect(mapRemoveSpy).toHaveBeenCalledTimes(1);
    fetchMock.mockRestore();
  });

  it("extracts heatmap strictly from complete checkpoints and shows empty state when weather is missing", async () => {
    const sample = buildSampleResponse();
    const incomplete = structuredClone(sample.routes[0]);
    incomplete.checkpoints[0].weather.wind_speed_mph = null;
    const partial = buildCorridorHeatmapData(incomplete);
    expect(partial.points).toHaveLength(1);
    expect(partial.skippedMissingCount).toBe(1);

    incomplete.checkpoints[1].weather.rain_in_per_hr = null;
    expect(buildCorridorHeatmapData(incomplete).hasSufficientData).toBe(false);

    const noSafeSample = buildSampleResponse({
      recommendation: {
        safe_route_available: false,
        status: "NO_SAFE_ROUTE_AVAILABLE",
        recommended_route_id: null,
        message: "No safe route is available.",
        ranking_priority: [],
      },
      routing: {
        provider: "OpenRouteService",
        cached: false,
        requested_count: 3,
        returned_count: 1,
        has_three_routes: false,
        limitations: ["Only 1 route found."],
      },
      routes: [incomplete],
    });

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(healthResponse())
      .mockResolvedValueOnce(jsonResponse(noSafeSample));

    render(<App />);
    await waitFor(() => expect(screen.getByText("API Connected")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText(/Origin Address/i), { target: { value: "Washington, DC" } });
    fireEvent.change(screen.getByLabelText(/^Destination Address/i), { target: { value: "Baltimore, MD" } });
    fireEvent.click(screen.getByRole("button", { name: /Evaluate Weather Routes/i }));

    await waitFor(() => expect(screen.getByText("No Safe Route Available")).toBeInTheDocument());
    expect(screen.getByText(/Corridor heatmap unavailable/i)).toBeInTheDocument();
    expect(screen.getByText(/Only 1 distinct drivable route/i)).toBeInTheDocument();
    fetchMock.mockRestore();
  });

  it("switches selected route without rebuilding polylines, toggles heatmap, and ignores stale out-of-order forecast responses", async () => {
    layerGroupClearSpies.length = 0;
    polylineSpy.mockClear();
    fitBoundsSpy.mockClear();
    setStyleSpy.mockClear();
    bringToFrontSpy.mockClear();

    const baseSample = buildSampleResponse();
    const fast36Sample = buildSampleResponse({
      query: { ...baseSample.query, forecast_offset_hours: 36, effective_departure_time: "2026-12-17T20:00:00-05:00" },
    });
    fast36Sample.routes[0].checkpoints[0].weather.wind_speed_mph = 31.2;

    const stale24Sample = buildSampleResponse({
      query: { ...baseSample.query, forecast_offset_hours: 24, effective_departure_time: "2026-12-17T08:00:00-05:00" },
    });
    stale24Sample.routes[0].checkpoints[0].weather.wind_speed_mph = 5.5;

    let resolveStale24!: (resp: Response) => void;
    const stale24Promise = new Promise<Response>((resolve) => {
      resolveStale24 = resolve;
    });

    let resolveFast36!: (resp: Response) => void;
    const fast36Promise = new Promise<Response>((resolve) => {
      resolveFast36 = resolve;
    });

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(healthResponse())
      .mockResolvedValueOnce(jsonResponse(baseSample))
      .mockImplementationOnce(() => stale24Promise)
      .mockImplementationOnce(() => fast36Promise);

    render(<App />);
    await waitFor(() => expect(screen.getByText("API Connected")).toBeInTheDocument());

    const [heatmapClearSpy, routeClearSpy] = layerGroupClearSpies;

    fireEvent.change(screen.getByLabelText(/Origin Address/i), { target: { value: "Washington, DC" } });
    fireEvent.change(screen.getByLabelText(/^Destination Address/i), { target: { value: "New York, NY" } });
    fireEvent.change(screen.getByLabelText(/Departure Date & Time/i), { target: { value: "2026-12-16T08:00" } });
    fireEvent.click(screen.getByRole("button", { name: /Evaluate Weather Routes/i }));

    await waitFor(() => expect(screen.getByText(/Recommended Safe Route: route-1-safe/i)).toBeInTheDocument());

    // Switch active route card to route-2-severe without rebuilding route polylines or fitBounds
    routeClearSpy.mockClear();
    polylineSpy.mockClear();
    fitBoundsSpy.mockClear();
    setStyleSpy.mockClear();
    bringToFrontSpy.mockClear();

    fireEvent.click(screen.getByRole("button", { name: /#2 route-2-severe/i }));
    expect(screen.getByRole("button", { name: /#2 route-2-severe/i })).toHaveAttribute("aria-pressed", "true");
    expect(within(screen.getByLabelText("Selected checkpoint details")).getByText("41.0 mph")).toBeInTheDocument();
    expect(routeClearSpy).not.toHaveBeenCalled();
    expect(polylineSpy).not.toHaveBeenCalled();
    expect(fitBoundsSpy).not.toHaveBeenCalled();
    expect(setStyleSpy).toHaveBeenCalled();
    expect(bringToFrontSpy).toHaveBeenCalled();

    // Switch back to route-1-safe and verify Weather Heatmap toggle clears and restores heatmap layers
    fireEvent.click(screen.getByRole("button", { name: /#1 route-1-safe/i }));
    heatmapClearSpy.mockClear();
    const heatmapCheckbox = screen.getByRole("checkbox", { name: /Toggle corridor weather heatmap/i });
    fireEvent.click(heatmapCheckbox);
    expect(heatmapCheckbox).not.toBeChecked();
    expect(heatmapClearSpy).toHaveBeenCalled();
    fireEvent.click(heatmapCheckbox);
    expect(heatmapCheckbox).toBeChecked();

    // Trigger overlapping forecast requests: +24h slow (stale) then +36h fast
    const slider = screen.getByRole("slider", { name: /Forecast offset hours/i });
    fireEvent.change(slider, { target: { value: "24" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3), { timeout: 2000 });

    fireEvent.change(slider, { target: { value: "36" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4), { timeout: 2000 });

    // Newer +36h resolves first -> UI displays 31.2 mph
    resolveFast36(jsonResponse(fast36Sample));
    await waitFor(() =>
      expect(within(screen.getByLabelText("Selected checkpoint details")).getByText("31.2 mph")).toBeInTheDocument()
    );

    // Late stale +24h resolves afterward -> ignored, +36h remains active
    resolveStale24(jsonResponse(stale24Sample));
    await new Promise((r) => setTimeout(r, 30));
    expect(within(screen.getByLabelText("Selected checkpoint details")).getByText("31.2 mph")).toBeInTheDocument();
    expect(within(screen.getByLabelText("Selected checkpoint details")).queryByText("5.5 mph")).not.toBeInTheDocument();

    // Real-data Corridor Analytics panel renders telemetry and interactive chart node selects checkpoint
    const analytics = screen.getByLabelText("Corridor weather analytics");
    expect(within(analytics).getByText("Safe Corridor Share")).toBeInTheDocument();
    expect(within(analytics).getByText("31.2 mph")).toBeInTheDocument();
    fireEvent.click(within(analytics).getByRole("button", { name: /Inspect checkpoint 2/i }));
    expect(within(screen.getByLabelText("Selected checkpoint details")).getByText("Checkpoint #2")).toBeInTheDocument();

    fetchMock.mockRestore();
  });
});
