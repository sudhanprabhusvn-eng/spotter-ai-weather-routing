import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import type {
  CoordinateDto,
  EvaluatedCheckpointDto,
  EvaluatedRouteDto,
} from "../types/api";
import {
  buildCorridorHeatmapData,
  formatDuration,
  formatIsoTimestamp,
  getRiskColors,
} from "../utils/weather";

interface WeatherRouteMapProps {
  origin: CoordinateDto | null;
  destination: CoordinateDto | null;
  routes: EvaluatedRouteDto[];
  selectedRouteId: string | null;
  selectedCheckpointSeq: number | null;
  isLoading: boolean;
  onSelectRoute: (routeId: string) => void;
  onSelectCheckpoint: (sequenceNumber: number) => void;
  onSelectPreset?: (startAddress: string, destinationAddress: string) => void;
}

const SAFE_ROUTE_COLORS = ["#0284c7", "#16a34a", "#ea580c"];
const QUICK_PRESETS: Array<{ label: string; start: string; dest: string }> = [
  { label: "Salt Lake City → Cheyenne", start: "Salt Lake City, UT", dest: "Cheyenne, WY" },
  { label: "Boston → Portland", start: "Boston, MA", dest: "Portland, ME" },
  { label: "Seattle → Spokane", start: "Seattle, WA", dest: "Spokane, WA" },
];

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getRouteStrokeColor(route: EvaluatedRouteDto, index: number): string {
  if (!route.is_safe) {
    return "#7f1d1d";
  }
  return SAFE_ROUTE_COLORS[index % SAFE_ROUTE_COLORS.length];
}

function getRouteStyle(
  route: EvaluatedRouteDto,
  index: number,
  isSelected: boolean
): L.PolylineOptions {
  return {
    color: getRouteStrokeColor(route, index),
    weight: isSelected ? 6 : 4,
    opacity: isSelected ? 0.95 : 0.52,
    dashArray: !route.is_safe ? "8 6" : isSelected ? undefined : "4 5",
  };
}

function formatWeatherMetric(val: number | null, unit: string, decimals: number): string {
  if (val === null || !Number.isFinite(val)) {
    return "Unavailable";
  }
  return `${val.toFixed(decimals)} ${unit}`;
}

function detachListeners(layer: L.Layer): void {
  const maybeEvented = layer as L.Layer & { off?: () => void };
  if (typeof maybeEvented.off === "function") {
    maybeEvented.off();
  }
}

function buildRouteGeometrySignature(
  origin: CoordinateDto | null,
  destination: CoordinateDto | null,
  routes: EvaluatedRouteDto[]
): string {
  if (routes.length === 0) {
    return "empty";
  }
  const oKey = origin ? `${origin.latitude},${origin.longitude}` : "none";
  const dKey = destination ? `${destination.latitude},${destination.longitude}` : "none";
  const routesKey = routes
    .map((r) => {
      const coords = r.geometry?.coordinates ?? [];
      const first = coords[0] ? `${coords[0][0]},${coords[0][1]}` : "";
      const mid = coords[Math.floor(coords.length / 2)]
        ? `${coords[Math.floor(coords.length / 2)][0]},${coords[Math.floor(coords.length / 2)][1]}`
        : "";
      const last = coords[coords.length - 1]
        ? `${coords[coords.length - 1][0]},${coords[coords.length - 1][1]}`
        : "";
      return `${r.route_id}:${coords.length}:${first}:${mid}:${last}`;
    })
    .join("|");
  return `${oKey}->${dKey}::${routesKey}`;
}

export function WeatherRouteMap({
  origin,
  destination,
  routes,
  selectedRouteId,
  selectedCheckpointSeq,
  isLoading,
  onSelectRoute,
  onSelectCheckpoint,
  onSelectPreset,
}: WeatherRouteMapProps) {
  const [showHeatmap, setShowHeatmap] = useState(true);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const heatmapLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const routeLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const checkpointLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const polylineByRouteIdRef = useRef<
    Map<string, { polyline: L.Polyline; route: EvaluatedRouteDto; index: number }>
  >(new Map());
  const markerBySeqRef = useRef<
    Map<number, { marker: L.CircleMarker; checkpoint: EvaluatedCheckpointDto }>
  >(new Map());
  const heatmapLayersRef = useRef<L.Layer[]>([]);
  const staticPinsRef = useRef<L.Layer[]>([]);

  const selectedRouteIdRef = useRef<string | null>(selectedRouteId);
  const routesRef = useRef<EvaluatedRouteDto[]>(routes);
  const originRef = useRef<CoordinateDto | null>(origin);
  const destinationRef = useRef<CoordinateDto | null>(destination);
  const onSelectRouteRef = useRef(onSelectRoute);
  const onSelectCheckpointRef = useRef(onSelectCheckpoint);

  useEffect(() => {
    selectedRouteIdRef.current = selectedRouteId;
  }, [selectedRouteId]);

  useEffect(() => {
    routesRef.current = routes;
    originRef.current = origin;
    destinationRef.current = destination;
  }, [origin, destination, routes]);

  useEffect(() => {
    onSelectRouteRef.current = onSelectRoute;
  }, [onSelectRoute]);

  useEffect(() => {
    onSelectCheckpointRef.current = onSelectCheckpoint;
  }, [onSelectCheckpoint]);

  const activeRoute = useMemo(
    () => routes.find((r) => r.route_id === selectedRouteId) ?? routes[0] ?? null,
    [routes, selectedRouteId]
  );

  const heatmapData = useMemo(() => buildCorridorHeatmapData(activeRoute), [activeRoute]);

  const geometrySignature = useMemo(
    () => buildRouteGeometrySignature(origin, destination, routes),
    [origin, destination, routes]
  );

  // Initialize Leaflet map instance, low-z heatmap pane, and isolated layer groups once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) {
      return;
    }

    const map = L.map(el, {
      center: [39.0, -96.5],
      zoom: 4.5,
      zoomSnap: 0.5,
      minZoom: 3,
      scrollWheelZoom: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    if (typeof map.createPane === "function" && typeof map.getPane === "function") {
      if (!map.getPane("weatherHeatmapPane")) {
        const pane = map.createPane("weatherHeatmapPane");
        pane.style.zIndex = "350";
        pane.style.pointerEvents = "none";
      }
    }

    const heatmapGroup = L.layerGroup().addTo(map);
    const routeGroup = L.layerGroup().addTo(map);
    const checkpointGroup = L.layerGroup().addTo(map);
    mapRef.current = map;
    heatmapLayerGroupRef.current = heatmapGroup;
    routeLayerGroupRef.current = routeGroup;
    checkpointLayerGroupRef.current = checkpointGroup;

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function" && typeof map.invalidateSize === "function") {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize({ pan: false });
      });
      resizeObserver.observe(el);
    }

    return () => {
      resizeObserver?.disconnect();
      for (const layer of heatmapLayersRef.current) {
        detachListeners(layer);
      }
      for (const entry of polylineByRouteIdRef.current.values()) {
        detachListeners(entry.polyline);
      }
      for (const entry of markerBySeqRef.current.values()) {
        detachListeners(entry.marker);
      }
      for (const pin of staticPinsRef.current) {
        detachListeners(pin);
      }
      heatmapGroup.clearLayers();
      checkpointGroup.clearLayers();
      routeGroup.clearLayers();
      map.remove();
      mapRef.current = null;
      heatmapLayerGroupRef.current = null;
      routeLayerGroupRef.current = null;
      checkpointLayerGroupRef.current = null;
      heatmapLayersRef.current = [];
      polylineByRouteIdRef.current.clear();
      markerBySeqRef.current.clear();
      staticPinsRef.current = [];
    };
  }, []);

  // Effect 1: Build route polylines & endpoint pins ONLY when route geometries change
  useEffect(() => {
    const map = mapRef.current;
    const heatmapGroup = heatmapLayerGroupRef.current;
    const routeGroup = routeLayerGroupRef.current;
    const checkpointGroup = checkpointLayerGroupRef.current;
    if (!map || !heatmapGroup || !routeGroup || !checkpointGroup) {
      return;
    }

    const currentRoutes = routesRef.current;
    const currentOrigin = originRef.current;
    const currentDestination = destinationRef.current;

    for (const entry of polylineByRouteIdRef.current.values()) {
      detachListeners(entry.polyline);
    }
    for (const pin of staticPinsRef.current) {
      detachListeners(pin);
    }
    routeGroup.clearLayers();
    polylineByRouteIdRef.current.clear();
    staticPinsRef.current = [];

    if (currentRoutes.length === 0) {
      for (const layer of heatmapLayersRef.current) {
        detachListeners(layer);
      }
      for (const entry of markerBySeqRef.current.values()) {
        detachListeners(entry.marker);
      }
      heatmapGroup.clearLayers();
      checkpointGroup.clearLayers();
      heatmapLayersRef.current = [];
      markerBySeqRef.current.clear();
      map.setView([39.0, -96.5], 4.5);
      return;
    }

    const boundsPoints: L.LatLngExpression[] = [];
    const activeId = selectedRouteIdRef.current;

    const orderedForDraw = [...currentRoutes].sort((a, b) => {
      if (a.route_id === activeId) return 1;
      if (b.route_id === activeId) return -1;
      return b.rank - a.rank;
    });

    for (const route of orderedForDraw) {
      const origIndex = currentRoutes.findIndex((r) => r.route_id === route.route_id);
      const isSelected = route.route_id === activeId;
      const latLngs: L.LatLngExpression[] = (route.geometry?.coordinates ?? [])
        .filter((pt) => Array.isArray(pt) && pt.length >= 2)
        .map(([lon, lat]) => [lat, lon] as [number, number]);

      if (latLngs.length >= 2) {
        boundsPoints.push(...latLngs);
        const line = L.polyline(
          latLngs,
          getRouteStyle(route, Math.max(0, origIndex), isSelected)
        );
        line.bindPopup(
          `<div>
            <strong>Rank #${route.rank}: ${escapeHtml(route.route_id)}</strong><br/>
            Status: <strong>${route.is_safe ? "Safe" : "No Travel"}</strong><br/>
            ${route.distance_miles.toFixed(1)} mi · ${route.duration_minutes.toFixed(0)} min<br/>
            Severe: ${route.risk_summary.severe_miles.toFixed(1)} mi · High: ${route.risk_summary.high_miles.toFixed(1)} mi
          </div>`
        );
        line.on("click", () => onSelectRouteRef.current(route.route_id));
        line.addTo(routeGroup);
        polylineByRouteIdRef.current.set(route.route_id, {
          polyline: line,
          route,
          index: Math.max(0, origIndex),
        });
      }

      for (const cp of route.checkpoints) {
        boundsPoints.push([cp.latitude, cp.longitude]);
      }
    }

    if (currentOrigin) {
      const oPos: L.LatLngExpression = [currentOrigin.latitude, currentOrigin.longitude];
      boundsPoints.push(oPos);
      const originPin = L.circleMarker(oPos, {
        radius: 7,
        color: "#ffffff",
        weight: 2,
        fillColor: "#15803d",
        fillOpacity: 1,
      })
        .bindPopup("<strong>Route Origin</strong>")
        .addTo(routeGroup);
      staticPinsRef.current.push(originPin);
    }

    if (currentDestination) {
      const dPos: L.LatLngExpression = [
        currentDestination.latitude,
        currentDestination.longitude,
      ];
      boundsPoints.push(dPos);
      const destPin = L.circleMarker(dPos, {
        radius: 7,
        color: "#ffffff",
        weight: 2,
        fillColor: "#11161d",
        fillOpacity: 1,
      })
        .bindPopup("<strong>Route Destination</strong>")
        .addTo(routeGroup);
      staticPinsRef.current.push(destPin);
    }

    if (boundsPoints.length >= 2) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [32, 32] });
    }
  }, [geometrySignature]);

  // Effect 2: Update route styles/popups in place and rebuild checkpoint markers for active route
  useEffect(() => {
    const checkpointGroup = checkpointLayerGroupRef.current;
    if (!checkpointGroup) {
      return;
    }

    for (const entry of markerBySeqRef.current.values()) {
      detachListeners(entry.marker);
    }
    checkpointGroup.clearLayers();
    markerBySeqRef.current.clear();

    if (routes.length === 0) {
      return;
    }

    const effectiveSelectedId = activeRoute?.route_id ?? selectedRouteId;

    let selectedPolyline: L.Polyline | null = null;
    for (const [routeId, entry] of polylineByRouteIdRef.current.entries()) {
      const latestIndex = routes.findIndex((r) => r.route_id === routeId);
      const latestRoute = latestIndex >= 0 ? routes[latestIndex] : entry.route;
      const idx = latestIndex >= 0 ? latestIndex : entry.index;
      entry.route = latestRoute;
      entry.index = idx;

      const isSelected = routeId === effectiveSelectedId;
      const styled = entry.polyline as L.Polyline & {
        setStyle?: (style: L.PolylineOptions) => void;
        setPopupContent?: (content: string) => void;
        bringToFront?: () => void;
      };
      if (typeof styled.setStyle === "function") {
        styled.setStyle(getRouteStyle(latestRoute, idx, isSelected));
      }
      if (typeof styled.setPopupContent === "function") {
        styled.setPopupContent(
          `<div>
            <strong>Rank #${latestRoute.rank}: ${escapeHtml(latestRoute.route_id)}</strong><br/>
            Status: <strong>${latestRoute.is_safe ? "Safe" : "No Travel"}</strong><br/>
            ${latestRoute.distance_miles.toFixed(1)} mi · ${latestRoute.duration_minutes.toFixed(0)} min<br/>
            Severe: ${latestRoute.risk_summary.severe_miles.toFixed(1)} mi · High: ${latestRoute.risk_summary.high_miles.toFixed(1)} mi
          </div>`
        );
      }
      if (isSelected) {
        selectedPolyline = entry.polyline;
      }
    }

    if (selectedPolyline) {
      const topLine = selectedPolyline as L.Polyline & { bringToFront?: () => void };
      if (typeof topLine.bringToFront === "function") {
        topLine.bringToFront();
      }
    }

    if (activeRoute) {
      const containerWidth = containerRef.current?.clientWidth ?? 0;
      const popupMaxWidth =
        containerWidth > 0 && containerWidth < 480
          ? Math.max(180, containerWidth - 96)
          : 300;
      const popupOptions: L.PopupOptions = {
        maxWidth: popupMaxWidth,
        autoPan: true,
        keepInView: true,
        autoPanPaddingTopLeft: [16, 16],
        autoPanPaddingBottomRight: [16, 16],
      };

      for (const cp of activeRoute.checkpoints) {
        const pos: L.LatLngExpression = [cp.latitude, cp.longitude];
        const { markerFill, markerStroke } = getRiskColors(cp.risks.load_adjusted_risk);

        const marker = L.circleMarker(pos, {
          radius: cp.risks.no_travel ? 8 : 6,
          color: markerStroke,
          weight: 2,
          fillColor: markerFill,
          fillOpacity: 0.95,
        });

        marker.bindPopup(
          `<div>
            <strong>Checkpoint #${cp.sequence_number}</strong> (${cp.cumulative_distance_miles.toFixed(1)} mi)<br/>
            Risk: <strong>${escapeHtml(cp.risks.load_adjusted_risk)}</strong><br/>
            ETA: ${escapeHtml(formatIsoTimestamp(cp.estimated_arrival_time))}<br/>
            Wind: ${escapeHtml(formatWeatherMetric(cp.weather.wind_speed_mph, "mph", 1))} ·
            Rain: ${escapeHtml(formatWeatherMetric(cp.weather.rain_in_per_hr, "in/hr", 2))} ·
            Snow: ${escapeHtml(formatWeatherMetric(cp.weather.snow_in_per_hr, "in/hr", 2))}
          </div>`,
          popupOptions
        );
        marker.on("click", () => onSelectCheckpointRef.current(cp.sequence_number));
        marker.addTo(checkpointGroup);
        const frontMarker = marker as L.CircleMarker & { bringToFront?: () => void };
        if (typeof frontMarker.bringToFront === "function") {
          frontMarker.bringToFront();
        }
        markerBySeqRef.current.set(cp.sequence_number, { marker, checkpoint: cp });
      }
    }
  }, [activeRoute, routes, selectedRouteId]);

  // Effect 3: Render corridor weather risk heatmap in dedicated low-z pane
  useEffect(() => {
    const map = mapRef.current;
    const heatmapGroup = heatmapLayerGroupRef.current;
    if (!map || !heatmapGroup) {
      return;
    }

    for (const layer of heatmapLayersRef.current) {
      detachListeners(layer);
    }
    heatmapGroup.clearLayers();
    heatmapLayersRef.current = [];

    if (!showHeatmap || !heatmapData.hasSufficientData) {
      return;
    }

    const hasPaneSupport =
      typeof map.createPane === "function" && typeof map.getPane === "function";
    const paneOpt = hasPaneSupport ? { pane: "weatherHeatmapPane" } : {};

    for (const pt of heatmapData.points) {
      const outerAura = L.circleMarker([pt.latitude, pt.longitude], {
        ...paneOpt,
        radius: pt.outerRadius,
        interactive: false,
        stroke: false,
        fillColor: pt.color,
        fillOpacity: 0.16,
      });
      outerAura.addTo(heatmapGroup);
      heatmapLayersRef.current.push(outerAura);

      const innerCore = L.circleMarker([pt.latitude, pt.longitude], {
        ...paneOpt,
        radius: pt.innerRadius,
        interactive: false,
        stroke: false,
        fillColor: pt.color,
        fillOpacity: 0.28,
      });
      innerCore.addTo(heatmapGroup);
      heatmapLayersRef.current.push(innerCore);
    }
  }, [heatmapData, showHeatmap]);

  // Effect 4: Update checkpoint highlight in place, pan, and open popup
  useEffect(() => {
    const map = mapRef.current;
    if (!map) {
      return;
    }

    for (const [seq, entry] of markerBySeqRef.current.entries()) {
      const isCpSelected = seq === selectedCheckpointSeq;
      const { markerFill, markerStroke } = getRiskColors(
        entry.checkpoint.risks.load_adjusted_risk
      );
      const styled = entry.marker as L.CircleMarker & {
        setStyle?: (style: L.PathOptions) => void;
        setRadius?: (radius: number) => void;
      };
      if (typeof styled.setStyle === "function") {
        styled.setStyle({
          color: isCpSelected ? "#0f172a" : markerStroke,
          weight: isCpSelected ? 3 : 2,
          fillColor: markerFill,
        });
      }
      if (typeof styled.setRadius === "function") {
        styled.setRadius(
          isCpSelected ? 9 : entry.checkpoint.risks.no_travel ? 8 : 6
        );
      }
    }

    if (selectedCheckpointSeq === null) {
      return;
    }
    const selectedEntry = markerBySeqRef.current.get(selectedCheckpointSeq);
    if (!selectedEntry) {
      return;
    }
    const layer = selectedEntry.marker;
    if (typeof map.invalidateSize === "function") {
      map.invalidateSize({ pan: false });
    }
    if ("getLatLng" in layer && typeof layer.getLatLng === "function") {
      map.panTo(layer.getLatLng(), { animate: false });
    }
    if ("openPopup" in layer && typeof layer.openPopup === "function") {
      layer.openPopup();
    }
  }, [routes, selectedRouteId, selectedCheckpointSeq]);

  return (
    <section className="card map-card" aria-label="Interactive weather route and checkpoint map">
      <div className="map-header">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="map-title">Route Overview</span>
          <label className="map-toggle">
            <input
              type="checkbox"
              checked={showHeatmap}
              onChange={(e) => setShowHeatmap(e.target.checked)}
              aria-label="Toggle corridor weather heatmap"
            />
            Weather Heatmap
          </label>
        </div>
        <div className="map-legend" aria-label="Weather risk heatmap and checkpoint legend">
          <span className="legend-item">
            <span className="legend-dot" style={{ background: "#16a34a" }} /> Low
          </span>
          <span className="legend-item">
            <span className="legend-dot" style={{ background: "#ca8a04" }} /> Moderate
          </span>
          <span className="legend-item">
            <span className="legend-dot" style={{ background: "#ea580c" }} /> High
          </span>
          <span className="legend-item">
            <span className="legend-dot" style={{ background: "#dc2626" }} /> Severe
          </span>
          <span className="legend-item">
            <span className="legend-dot" style={{ background: "#7f1d1d" }} /> No Travel
          </span>
        </div>
      </div>

      <div className="map-container">
        <div ref={containerRef} style={{ width: "100%", height: "100%" }} />
        {!isLoading && routes.length > 0 && (
          <div className="map-route-key" aria-hidden="true">
            {routes.map((rt, idx) => (
              <div key={rt.route_id} className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block w-2.5 h-2.5 rounded-full"
                  style={{ background: getRouteStrokeColor(rt, idx) }}
                />
                <span>
                  Route #{rt.rank} {rt.route_id === selectedRouteId ? "(Active)" : ""}
                </span>
              </div>
            ))}
          </div>
        )}
        {isLoading && (
          <div className="map-empty-overlay">
            <div className="map-empty-chip">
              Fetching driving route alternatives, checkpoints, and Open-Meteo forecasts...
            </div>
          </div>
        )}
        {!isLoading && routes.length === 0 && (
          <div className="map-empty-overlay">
            <div className="map-empty-chip">
              <div>
                Enter USA origin, destination, departure time, and load weight to inspect alternative
                routes, weather checkpoints, and the corridor heatmap.
              </div>
              {onSelectPreset && (
                <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                  <span className="text-[11px] text-slate-400">Quick-fill corridor:</span>
                  {QUICK_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      className="preset-chip"
                      onClick={() => onSelectPreset(preset.start, preset.dest)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
        {!isLoading && activeRoute && (
          <div className="map-active-hud" aria-hidden="true">
            <span className="inline-block w-2 h-2 rounded-full bg-lime-400" />
            <span>Live Weather Map</span>
            <span className="text-emerald-500">·</span>
            <span className="mono">{activeRoute.distance_miles.toFixed(1)} mi</span>
            <span className="text-emerald-500">·</span>
            <span className="mono">{formatDuration(activeRoute.duration_minutes)}</span>
          </div>
        )}
        {!isLoading && routes.length > 0 && showHeatmap && !heatmapData.hasSufficientData && (
          <div
            className="pointer-events-none absolute bottom-3 left-3 right-3 z-[450] flex justify-center"
            role="status"
          >
            <div className="rounded-lg border border-amber-200 bg-amber-50/95 px-3 py-1.5 text-xs font-medium text-amber-950 shadow-sm">
              Corridor heatmap unavailable: selected route has insufficient valid checkpoint weather data.
            </div>
          </div>
        )}
      </div>

      {routes.length > 0 && showHeatmap && heatmapData.hasSufficientData && heatmapData.skippedMissingCount > 0 && (
        <div className="border-t border-slate-200 bg-amber-50/60 px-4 py-1.5 text-xs text-amber-950">
          Corridor heatmap rendered from {heatmapData.points.length} checkpoint(s);{" "}
          {heatmapData.skippedMissingCount} checkpoint(s) excluded due to unavailable weather fields.
        </div>
      )}
    </section>
  );
}
