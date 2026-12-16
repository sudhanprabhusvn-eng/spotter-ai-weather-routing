import { Activity, Gauge, ShieldCheck, TriangleAlert, Wind } from "lucide-react";
import type { EvaluatedCheckpointDto, EvaluatedRouteDto, WeatherRouteEvaluateResponseDto } from "../types/api";
import { formatDuration, getRiskColors } from "../utils/weather";

interface CorridorAnalyticsPanelProps {
  result: WeatherRouteEvaluateResponseDto;
  selectedRoute: EvaluatedRouteDto;
  selectedCheckpointSeq: number | null;
  onSelectCheckpoint: (sequenceNumber: number) => void;
}

const CHART_WIDTH = 640;
const CHART_HEIGHT = 152;
const PAD_LEFT = 36;
const PAD_RIGHT = 14;
const PAD_TOP = 16;
const PAD_BOTTOM = 24;

function buildWindSeries(checkpoints: EvaluatedCheckpointDto[]) {
  const validWinds = checkpoints
    .map((cp) => cp.weather.wind_speed_mph)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const rawMax = validWinds.length > 0 ? Math.max(...validWinds) : 0;
  const maxWind = Math.max(40, Math.ceil((rawMax + 5) / 10) * 10);
  const maxDist = Math.max(
    checkpoints[checkpoints.length - 1]?.cumulative_distance_miles ?? 1,
    1
  );

  const plotW = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotH = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const toX = (dist: number) => PAD_LEFT + (Math.min(Math.max(dist, 0), maxDist) / maxDist) * plotW;
  const toY = (mph: number) => PAD_TOP + plotH - (Math.min(Math.max(mph, 0), maxWind) / maxWind) * plotH;

  const points = checkpoints.map((cp) => {
    const w = cp.weather.wind_speed_mph;
    const x = toX(cp.cumulative_distance_miles);
    const y = w !== null && Number.isFinite(w) ? toY(w) : null;
    return { cp, x, y, wind: w };
  });

  const pathSegments: string[] = [];
  let inSegment = false;
  for (const pt of points) {
    if (pt.y === null) {
      inSegment = false;
      continue;
    }
    pathSegments.push(`${inSegment ? "L" : "M"} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`);
    inSegment = true;
  }

  return { maxWind, maxDist, toY, points, pathD: pathSegments.join(" ") };
}

export function CorridorAnalyticsPanel({
  result,
  selectedRoute,
  selectedCheckpointSeq,
  onSelectCheckpoint,
}: CorridorAnalyticsPanelProps) {
  const summary = selectedRoute.risk_summary;
  const totalMi = Math.max(summary.total_distance_miles, 0.0001);
  const safeRoutesCount = result.routes.filter((r) => r.is_safe).length;

  const checkpoints = selectedRoute.checkpoints;
  let peakWindCp: EvaluatedCheckpointDto | null = null;
  let peakRainVal = 0;
  let peakSnowVal = 0;
  let escalatedCount = 0;

  for (const cp of checkpoints) {
    if (
      cp.weather.wind_speed_mph !== null &&
      (peakWindCp === null ||
        (peakWindCp.weather.wind_speed_mph ?? -1) < cp.weather.wind_speed_mph)
    ) {
      peakWindCp = cp;
    }
    if (cp.weather.rain_in_per_hr !== null) {
      peakRainVal = Math.max(peakRainVal, cp.weather.rain_in_per_hr);
    }
    if (cp.weather.snow_in_per_hr !== null) {
      peakSnowVal = Math.max(peakSnowVal, cp.weather.snow_in_per_hr);
    }
    if (cp.risks.load_adjustment_applied) {
      escalatedCount += 1;
    }
  }

  const clearSharePct = Math.min(
    100,
    Math.max(0, ((summary.low_miles + summary.moderate_miles) / totalMi) * 100)
  );

  const segments = [
    { key: "Low", label: "Low", miles: summary.low_miles, color: "#16a34a" },
    { key: "Moderate", label: "Moderate", miles: summary.moderate_miles, color: "#ca8a04" },
    { key: "High", label: "High", miles: summary.high_miles, color: "#ea580c" },
    { key: "Severe", label: "Severe", miles: summary.severe_miles, color: "#dc2626" },
    { key: "No Travel", label: "No Travel", miles: summary.no_travel_miles, color: "#7f1d1d" },
  ];

  const chart = buildWindSeries(checkpoints);
  const thresholdLines = [
    { mph: 25, label: "25 Mod", color: "#ca8a04" },
    { mph: 35, label: "35 High", color: "#ea580c" },
    { mph: 45, label: "45 Sev", color: "#dc2626" },
    { mph: 55, label: "55 Stop", color: "#7f1d1d" },
  ].filter((t) => t.mph <= chart.maxWind);

  return (
    <section className="card spotter-animate-in" aria-label="Corridor weather analytics">
      <div className="card-title">
        <span className="inline-flex items-center gap-1.5">
          <Activity size={15} className="text-emerald-800" />
          Corridor Analytics · <span className="mono">{selectedRoute.route_id}</span>
        </span>
        <span className="mono text-[11px] font-medium text-stone-500">
          Load: {result.query.load_weight_lbs.toLocaleString()} lb · {checkpoints.length} checkpoints
        </span>
      </div>

      {/* 4 Genuine Telemetry KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mb-3.5">
        <div className="kpi-tile">
          <div className="kpi-label">
            <ShieldCheck size={12} /> Safe Corridor Share
          </div>
          <div className="kpi-value mono">{clearSharePct.toFixed(0)}%</div>
          <div className="kpi-sub">
            {safeRoutesCount}/{result.routes.length} routes safe · Avg risk{" "}
            <span className="mono font-semibold">{summary.average_risk_score.toFixed(2)}</span>
          </div>
        </div>

        <div className="kpi-tile">
          <div className="kpi-label">
            <Wind size={12} /> Peak Wind Along Route
          </div>
          <div className="kpi-value mono">
            {peakWindCp?.weather.wind_speed_mph !== null && peakWindCp?.weather.wind_speed_mph !== undefined
              ? `${peakWindCp.weather.wind_speed_mph.toFixed(1)} mph`
              : "N/A"}
          </div>
          <div className="kpi-sub">
            {peakWindCp
              ? `At Mile ${peakWindCp.cumulative_distance_miles.toFixed(1)} (#${peakWindCp.sequence_number})`
              : "No checkpoint wind data"}
          </div>
        </div>

        <div className="kpi-tile">
          <div className="kpi-label">
            <Gauge size={12} /> Peak Precip & Escalations
          </div>
          <div className="kpi-value mono">
            {peakSnowVal > 0
              ? `${peakSnowVal.toFixed(2)} in/hr snow`
              : `${peakRainVal.toFixed(2)} in/hr rain`}
          </div>
          <div className="kpi-sub">
            {escalatedCount > 0
              ? `${escalatedCount} checkpoint(s) load-escalated`
              : `Rain ${peakRainVal.toFixed(2)} · Snow ${peakSnowVal.toFixed(2)} in/hr`}
          </div>
        </div>

        <div className="kpi-tile">
          <div className="kpi-label">
            <TriangleAlert size={12} /> Transit & Risk Exposure
          </div>
          <div className="kpi-value mono">{formatDuration(selectedRoute.duration_minutes)}</div>
          <div className="kpi-sub">
            <span className="mono">{selectedRoute.distance_miles.toFixed(1)} mi</span> ·{" "}
            {(summary.severe_miles + summary.no_travel_miles).toFixed(1)} mi severe/stop
          </div>
        </div>
      </div>

      {/* Stacked Mileage Exposure Bar */}
      <div className="mb-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-1.5">
          <span className="font-semibold text-stone-700">Mileage Risk Distribution</span>
          <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-stone-600">
            {segments
              .filter((s) => s.miles > 0)
              .map((s) => (
                <span key={s.key} className="inline-flex items-center gap-1">
                  <span
                    className="inline-block w-2 h-2 rounded-full"
                    style={{ background: s.color }}
                  />
                  <span>{s.label}:</span>
                  <strong className="mono text-stone-900">{s.miles.toFixed(1)} mi</strong>
                </span>
              ))}
          </div>
        </div>

        <div
          className="exposure-track"
          role="img"
          aria-label={`Risk exposure bar for ${selectedRoute.route_id}`}
        >
          {segments.map((seg) => {
            const pct = (seg.miles / totalMi) * 100;
            if (pct <= 0) {
              return null;
            }
            return (
              <div
                key={seg.key}
                className="exposure-segment"
                style={{ width: `${pct}%`, background: seg.color }}
                title={`${seg.label}: ${seg.miles.toFixed(1)} mi (${pct.toFixed(0)}%)`}
              />
            );
          })}
        </div>
      </div>

      {/* Interactive Checkpoint Wind Profile SVG */}
      {checkpoints.length >= 2 && (
        <div className="rounded border border-stone-200 bg-stone-50/60 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
            <span className="text-xs font-semibold text-stone-800">
              Checkpoint Wind Profile (mph vs. Route Milepost)
            </span>
            <span className="text-[11px] text-stone-500">
              Click any node to inspect checkpoint weather & pan map
            </span>
          </div>

          <svg
            viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
            className="w-full h-36 overflow-visible select-none"
            role="img"
            aria-label="Checkpoint wind speed profile chart"
          >
            {/* Threshold guide lines */}
            {thresholdLines.map((t) => {
              const y = chart.toY(t.mph);
              return (
                <g key={t.mph}>
                  <line
                    x1={PAD_LEFT}
                    y1={y}
                    x2={CHART_WIDTH - PAD_RIGHT}
                    y2={y}
                    stroke={t.color}
                    strokeWidth="1"
                    strokeDasharray="3 3"
                    opacity="0.5"
                  />
                  <text
                    x={PAD_LEFT - 4}
                    y={y + 3}
                    textAnchor="end"
                    fontSize="9"
                    fill={t.color}
                    className="mono"
                  >
                    {t.mph}
                  </text>
                </g>
              );
            })}

            {/* Baseline */}
            <line
              x1={PAD_LEFT}
              y1={CHART_HEIGHT - PAD_BOTTOM}
              x2={CHART_WIDTH - PAD_RIGHT}
              y2={CHART_HEIGHT - PAD_BOTTOM}
              stroke="#cbd5e1"
              strokeWidth="1"
            />
            <text
              x={PAD_LEFT}
              y={CHART_HEIGHT - 6}
              fontSize="9"
              fill="#6b7280"
              className="mono"
            >
              0 mi
            </text>
            <text
              x={CHART_WIDTH - PAD_RIGHT}
              y={CHART_HEIGHT - 6}
              textAnchor="end"
              fontSize="9"
              fill="#6b7280"
              className="mono"
            >
              {chart.maxDist.toFixed(1)} mi
            </text>

            {/* Wind polyline */}
            {chart.pathD && (
              <path
                d={chart.pathD}
                fill="none"
                stroke="#1b4332"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="chart-line-path"
              />
            )}

            {/* Interactive Checkpoint Nodes */}
            {chart.points.map(({ cp, x, y, wind }) => {
              if (y === null) {
                return null;
              }
              const isSelected = cp.sequence_number === selectedCheckpointSeq;
              const { markerFill } = getRiskColors(cp.risks.load_adjusted_risk);
              return (
                <g
                  key={cp.sequence_number}
                  role="button"
                  tabIndex={0}
                  aria-label={`Inspect checkpoint ${cp.sequence_number}: ${wind?.toFixed(1)} mph, ${cp.risks.load_adjusted_risk}`}
                  className="cursor-pointer chart-node"
                  onClick={() => onSelectCheckpoint(cp.sequence_number)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectCheckpoint(cp.sequence_number);
                    }
                  }}
                >
                  <title>
                    {`#${cp.sequence_number} (${cp.cumulative_distance_miles.toFixed(1)} mi): ${wind?.toFixed(1)} mph · ${cp.risks.load_adjusted_risk}`}
                  </title>
                  {isSelected && (
                    <circle
                      cx={x}
                      cy={y}
                      r={9}
                      fill="none"
                      stroke="#161a1f"
                      strokeWidth="1.5"
                      opacity="0.7"
                    />
                  )}
                  <circle
                    cx={x}
                    cy={y}
                    r={isSelected ? 5.2 : 3.8}
                    fill={markerFill}
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </section>
  );
}
