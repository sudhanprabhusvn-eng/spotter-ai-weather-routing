import { ArrowRight, BarChart3, CloudRain, CloudSnow, PieChart, ShieldCheck, Wind } from "lucide-react";
import type { EvaluatedCheckpointDto, EvaluatedRouteDto, WeatherRouteEvaluateResponseDto } from "../types/api";
import { getRiskColors } from "../utils/weather";

interface CorridorAnalyticsPanelProps {
  result: WeatherRouteEvaluateResponseDto | null;
  selectedRoute: EvaluatedRouteDto | null;
  selectedCheckpointSeq: number | null;
  onSelectCheckpoint: (sequenceNumber: number) => void;
  onViewAllRoutes: () => void;
}

const WAVE_W = 260;
const WAVE_H = 74;

export function CorridorAnalyticsPanel({
  result,
  selectedRoute,
  selectedCheckpointSeq,
  onSelectCheckpoint,
  onViewAllRoutes,
}: CorridorAnalyticsPanelProps) {
  // Clean pre-evaluation placeholder state (exact thresholds, zero fake numbers)
  if (!result || !selectedRoute) {
    return (
      <>
        <section className="card flex flex-col justify-between" aria-label="Route comparison preview">
          <div>
            <h2 className="card-title">
              <span className="inline-flex items-center gap-1.5">
                <BarChart3 size={15} className="text-emerald-800" /> Route Comparison
              </span>
            </h2>
            <p className="text-xs text-slate-600 m-0 leading-relaxed">
              Up to 3 alternative corridors are ranked strictly by fewest Severe miles, fewest High
              miles, lowest average risk score, and shortest travel time.
            </p>
          </div>
          <div className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-3 text-center text-xs text-slate-500">
            Evaluate a route to compare distance and duration bars.
          </div>
        </section>

        <section className="card flex flex-col justify-between" aria-label="Risk distribution reference">
          <div>
            <h2 className="card-title">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck size={15} className="text-emerald-800" /> Risk Distribution
              </span>
            </h2>
            <div className="space-y-1.5 text-xs">
              {[
                { label: "Low", desc: "Normal dispatch", color: "#16a34a" },
                { label: "Moderate", desc: "Wind 25–34 · Rain 0.10+", color: "#eab308" },
                { label: "High", desc: "Wind 35–44 · Rain 0.25+", color: "#f97316" },
                { label: "Severe", desc: "Wind 45–54 · Snow 2.0+", color: "#dc2626" },
                { label: "No Travel", desc: "Wind 55+ or >30k lb @45+", color: "#7f1d1d" },
              ].map((tier) => (
                <div key={tier.label} className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ background: tier.color }} />
                    {tier.label}
                  </span>
                  <span className="mono text-[11px] text-slate-500">{tier.desc}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="card flex flex-col justify-between" aria-label="Weather insights reference">
          <div>
            <h2 className="card-title">
              <span className="inline-flex items-center gap-1.5">
                <Wind size={15} className="text-emerald-800" /> Weather Insights
              </span>
            </h2>
            <div className="grid grid-cols-3 gap-2 text-center text-xs mt-2">
              <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
                <Wind size={16} className="mx-auto text-sky-700 mb-1" />
                <div className="font-semibold text-slate-800">Wind</div>
                <div className="mono text-[11px] text-slate-500">mph</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
                <CloudRain size={16} className="mx-auto text-sky-700 mb-1" />
                <div className="font-semibold text-slate-800">Rainfall</div>
                <div className="mono text-[11px] text-slate-500">in/hr</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2 border border-slate-200">
                <CloudSnow size={16} className="mx-auto text-sky-700 mb-1" />
                <div className="font-semibold text-slate-800">Snowfall</div>
                <div className="mono text-[11px] text-slate-500">in/hr</div>
              </div>
            </div>
          </div>
          <p className="mt-3 mb-0 text-[11px] text-slate-500">
            Fetched live from Open-Meteo hourly series aligned to each checkpoint ETA.
          </p>
        </section>
      </>
    );
  }

  const summary = selectedRoute.risk_summary;
  const totalMi = Math.max(summary.total_distance_miles, 0.0001);
  const safeRoutesCount = result.routes.filter((r) => r.is_safe).length;
  const checkpoints = selectedRoute.checkpoints;

  let peakWindCp: EvaluatedCheckpointDto | null = null;
  let peakRainVal = 0;
  let peakSnowVal = 0;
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
  }

  const clearSharePct = Math.min(
    100,
    Math.max(0, ((summary.low_miles + summary.moderate_miles) / totalMi) * 100)
  );
  const lowPct = Math.min(100, Math.max(0, (summary.low_miles / totalMi) * 100));

  const riskSlices = [
    { label: "Low", miles: summary.low_miles, color: "#16a34a" },
    { label: "Moderate", miles: summary.moderate_miles, color: "#eab308" },
    { label: "High", miles: summary.high_miles, color: "#f97316" },
    { label: "Severe", miles: summary.severe_miles, color: "#dc2626" },
    { label: "No Travel", miles: summary.no_travel_miles, color: "#7f1d1d" },
  ];

  // Donut segments math (circumference of r=32)
  const rDonut = 32;
  const cDonut = 2 * Math.PI * rDonut;
  let accumOffset = 0;

  // Bar comparison chart scaling
  const maxDist = Math.max(...result.routes.map((r) => r.distance_miles), 1);
  const maxDur = Math.max(...result.routes.map((r) => r.duration_minutes), 1);
  const barColors = ["#144530", "#eab308", "#0284c7"];

  // Wind wave SVG points
  const maxWind = Math.max(
    35,
    ...checkpoints
      .map((cp) => cp.weather.wind_speed_mph ?? 0)
      .filter((v) => Number.isFinite(v))
  );
  const routeSpan = Math.max(checkpoints[checkpoints.length - 1]?.cumulative_distance_miles ?? 1, 1);
  const wavePts = checkpoints
    .map((cp) => {
      if (cp.weather.wind_speed_mph === null) return null;
      const x = 8 + (cp.cumulative_distance_miles / routeSpan) * (WAVE_W - 16);
      const y = WAVE_H - 12 - (cp.weather.wind_speed_mph / maxWind) * (WAVE_H - 22);
      return { cp, x, y, wind: cp.weather.wind_speed_mph };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  const lineD = wavePts
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(" ");
  const areaD =
    wavePts.length >= 2
      ? `${lineD} L ${wavePts[wavePts.length - 1].x.toFixed(1)} ${WAVE_H - 6} L ${wavePts[0].x.toFixed(1)} ${WAVE_H - 6} Z`
      : "";

  return (
    <div aria-label="Corridor weather analytics" className="contents">
      {/* Card 1: Route Comparison Bar Chart */}
      <section className="card spotter-animate-in flex flex-col justify-between">
        <div>
          <div className="card-title">
            <span className="inline-flex items-center gap-1.5">
              <BarChart3 size={15} className="text-emerald-800" /> Route Comparison
            </span>
            <button type="button" className="btn btn-ghost" onClick={onViewAllRoutes}>
              View All <ArrowRight size={11} />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 mb-2">
            {result.routes.map((rt, idx) => (
              <span key={rt.route_id} className="inline-flex items-center gap-1 font-medium">
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ background: rt.is_safe ? barColors[idx % barColors.length] : "#7f1d1d" }}
                />
                Route {rt.rank}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 mt-2">
            {/* Distance bars */}
            <div>
              <div className="flex items-end justify-around h-24 px-1 border-b border-slate-200 gap-1.5">
                {result.routes.map((rt, idx) => {
                  const hPct = Math.max(18, (rt.distance_miles / maxDist) * 100);
                  return (
                    <div key={rt.route_id} className="flex flex-col items-center flex-1 h-full justify-end">
                      <span className="mono text-[9px] font-semibold text-slate-600 mb-0.5">
                        {Math.round(rt.distance_miles)}
                      </span>
                      <div
                        className="w-full max-w-[26px] rounded-t transition-all duration-300"
                        style={{
                          height: `${hPct}%`,
                          background: rt.is_safe ? barColors[idx % barColors.length] : "#7f1d1d",
                        }}
                        title={`Route #${rt.rank}: ${rt.distance_miles.toFixed(1)} mi`}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="text-center text-[11px] font-semibold text-slate-600 mt-1">
                Distance (mi)
              </div>
            </div>

            {/* Duration bars */}
            <div>
              <div className="flex items-end justify-around h-24 px-1 border-b border-slate-200 gap-1.5">
                {result.routes.map((rt, idx) => {
                  const hPct = Math.max(18, (rt.duration_minutes / maxDur) * 100);
                  return (
                    <div key={rt.route_id} className="flex flex-col items-center flex-1 h-full justify-end">
                      <span className="mono text-[9px] font-semibold text-slate-600 mb-0.5">
                        {(rt.duration_minutes / 60).toFixed(1)}h
                      </span>
                      <div
                        className="w-full max-w-[26px] rounded-t transition-all duration-300"
                        style={{
                          height: `${hPct}%`,
                          background: rt.is_safe ? barColors[idx % barColors.length] : "#7f1d1d",
                        }}
                        title={`Route #${rt.rank}: ${(rt.duration_minutes / 60).toFixed(1)} hr`}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="text-center text-[11px] font-semibold text-slate-600 mt-1">
                Duration (hr)
              </div>
            </div>
          </div>
        </div>

        <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-600">
          <span>Safe Corridor Share</span>
          <strong className="mono text-slate-900">
            {clearSharePct.toFixed(0)}% ({safeRoutesCount}/{result.routes.length} safe)
          </strong>
        </div>
      </section>

      {/* Card 2: Risk Distribution Donut Chart */}
      <section className="card spotter-animate-in flex flex-col justify-between">
        <div className="card-title">
          <span className="inline-flex items-center gap-1.5">
            <PieChart size={15} className="text-emerald-800" /> Risk Distribution
          </span>
          <span className="mono text-[11px] text-slate-500">Route #{selectedRoute.rank}</span>
        </div>

        <div className="flex items-center gap-3 my-auto">
          <div className="relative h-24 w-24 shrink-0">
            <svg viewBox="0 0 84 84" className="h-24 w-24 -rotate-90">
              <circle cx="42" cy="42" r={rDonut} fill="none" stroke="#e5e7eb" strokeWidth="10" />
              {riskSlices.map((slice) => {
                const frac = slice.miles / totalMi;
                if (frac <= 0) return null;
                const segLen = frac * cDonut;
                const dashOffset = -accumOffset;
                accumOffset += segLen;
                return (
                  <circle
                    key={slice.label}
                    cx="42"
                    cy="42"
                    r={rDonut}
                    fill="none"
                    stroke={slice.color}
                    strokeWidth="10"
                    strokeDasharray={`${segLen} ${cDonut - segLen}`}
                    strokeDashoffset={dashOffset}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
              <span className="mono text-base font-bold text-slate-900">{lowPct.toFixed(0)}%</span>
              <span className="text-[9px] text-slate-500">Low Risk</span>
            </div>
          </div>

          <div className="flex-1 space-y-1 text-xs min-w-0">
            {riskSlices.map((slice) => {
              const pct = Math.round((slice.miles / totalMi) * 100);
              return (
                <div key={slice.label} className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-slate-700">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ background: slice.color }}
                    />
                    {slice.label}
                  </span>
                  <span className="mono font-semibold text-slate-900">{pct}%</span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Card 3: Weather Insights (Peak Wind, Rain, Snow + Clickable Sparkline) */}
      <section className="card spotter-animate-in flex flex-col justify-between">
        <div>
          <div className="card-title">
            <span className="inline-flex items-center gap-1.5">
              <Wind size={15} className="text-emerald-800" /> Weather Insights
            </span>
            <span className="mono text-[11px] text-slate-500">Peak Corridor</span>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-center my-1">
            <div className="rounded-lg bg-slate-50 px-1.5 py-2 border border-slate-200/80">
              <Wind size={15} className="mx-auto text-sky-700 mb-0.5" />
              <div className="text-[10px] text-slate-500">Wind</div>
              <div className="mono text-xs font-bold text-slate-900">
                {peakWindCp?.weather.wind_speed_mph !== null &&
                peakWindCp?.weather.wind_speed_mph !== undefined
                  ? `${peakWindCp.weather.wind_speed_mph.toFixed(1)} mph`
                  : "N/A"}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 px-1.5 py-2 border border-slate-200/80">
              <CloudRain size={15} className="mx-auto text-sky-700 mb-0.5" />
              <div className="text-[10px] text-slate-500">Rainfall</div>
              <div className="mono text-xs font-bold text-slate-900">
                {peakRainVal.toFixed(2)} in/hr
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 px-1.5 py-2 border border-slate-200/80">
              <CloudSnow size={15} className="mx-auto text-sky-700 mb-0.5" />
              <div className="text-[10px] text-slate-500">Snowfall</div>
              <div className="mono text-xs font-bold text-slate-900">
                {peakSnowVal.toFixed(2)} in/hr
              </div>
            </div>
          </div>
        </div>

        {/* Interactive Wave Chart */}
        {wavePts.length >= 2 && (
          <div className="mt-1">
            <svg viewBox={`0 0 ${WAVE_W} ${WAVE_H}`} className="w-full h-[74px] overflow-visible">
              <defs>
                <linearGradient id="windWaveFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#16a34a" stopOpacity="0.32" />
                  <stop offset="100%" stopColor="#16a34a" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              {areaD && <path d={areaD} fill="url(#windWaveFill)" />}
              {lineD && (
                <path
                  d={lineD}
                  fill="none"
                  stroke="#15803d"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {wavePts.map(({ cp, x, y, wind }) => {
                const isSelected = cp.sequence_number === selectedCheckpointSeq;
                const { markerFill } = getRiskColors(cp.risks.load_adjusted_risk);
                return (
                  <g
                    key={cp.sequence_number}
                    role="button"
                    tabIndex={0}
                    aria-label={`Inspect checkpoint ${cp.sequence_number}: ${wind.toFixed(1)} mph, ${cp.risks.load_adjusted_risk}`}
                    className="cursor-pointer"
                    onClick={() => onSelectCheckpoint(cp.sequence_number)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectCheckpoint(cp.sequence_number);
                      }
                    }}
                  >
                    <title>{`#${cp.sequence_number}: ${wind.toFixed(1)} mph (${cp.risks.load_adjusted_risk})`}</title>
                    <circle
                      cx={x}
                      cy={y}
                      r={isSelected ? 4.8 : 3.2}
                      fill={markerFill}
                      stroke={isSelected ? "#071710" : "#ffffff"}
                      strokeWidth={isSelected ? 2 : 1.3}
                    />
                  </g>
                );
              })}
            </svg>
            <div className="text-center text-[10px] text-slate-500">
              Wind profile across {checkpoints.length} checkpoints (click node to inspect)
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
