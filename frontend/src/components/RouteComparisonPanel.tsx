import { AlertOctagon, CheckCircle2, Info, ShieldAlert } from "lucide-react";
import type { WeatherRouteEvaluateResponseDto } from "../types/api";
import { formatDuration, getRiskColors } from "../utils/weather";

interface RouteComparisonPanelProps {
  result: WeatherRouteEvaluateResponseDto;
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
}

export function RouteComparisonPanel({
  result,
  selectedRouteId,
  onSelectRoute,
}: RouteComparisonPanelProps) {
  const { recommendation, routing, routes } = result;

  return (
    <section className="card spotter-animate-in" aria-label="Route risk comparison">
      <div className="card-title">
        <span>Route Comparison & Recommendation ({routes.length} returned)</span>
        <span className="mono text-[11px] font-medium normal-case tracking-normal text-stone-500">
          {routing.provider} ({result.query.profile}) · {result.weather_provider}
        </span>
      </div>

      {recommendation.safe_route_available ? (
        <div
          className="mb-3 flex items-start gap-2.5 rounded-md border border-emerald-300 border-l-4 border-l-emerald-700 bg-emerald-50/70 px-3.5 py-2.5 text-sm text-emerald-950"
          role="status"
        >
          <CheckCircle2 size={17} className="shrink-0 mt-0.5 text-emerald-800" />
          <div>
            <strong className="text-xs font-bold uppercase tracking-wide">
              Recommended Safe Route: {recommendation.recommended_route_id}
            </strong>
            <div className="text-xs text-emerald-900 mt-0.5">{recommendation.message}</div>
          </div>
        </div>
      ) : (
        <div
          className="mb-3 flex items-start gap-2.5 rounded-md border border-rose-300 border-l-4 border-l-rose-900 bg-rose-50 px-3.5 py-3 text-sm text-rose-950"
          role="alert"
        >
          <AlertOctagon size={18} className="shrink-0 mt-0.5 text-rose-800" />
          <div>
            <strong className="text-xs font-bold uppercase tracking-wide">No Safe Route Available</strong>
            <div className="text-xs text-rose-900 mt-0.5">{recommendation.message}</div>
          </div>
        </div>
      )}

      {(!routing.has_three_routes || routing.limitations.length > 0) && (
        <div className="mb-3 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50/80 px-3 py-2 text-xs text-amber-950">
          <Info size={15} className="shrink-0 mt-0.5 text-amber-800" />
          <div>
            {!routing.has_three_routes && (
              <div className="font-semibold">
                Only {routing.returned_count} distinct drivable route(s) available out of{" "}
                {routing.requested_count} requested.
              </div>
            )}
            {routing.limitations.map((msg, idx) => (
              <div key={idx}>{msg}</div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5">
        {routes.map((route) => {
          const isSelected = route.route_id === selectedRouteId;
          const summary = route.risk_summary;
          const riskColors = getRiskColors(summary.overall_risk);

          const statusModifier = !route.is_safe
            ? "is-unsafe"
            : route.is_recommended
              ? "is-recommended"
              : "is-safe-alt";

          return (
            <button
              key={route.route_id}
              type="button"
              onClick={() => onSelectRoute(route.route_id)}
              aria-pressed={isSelected}
              className={`route-row-card ${statusModifier} ${isSelected ? "is-selected" : ""}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mono inline-flex items-center justify-center rounded bg-stone-900 px-1.5 py-0.5 text-[11px] font-bold text-stone-100">
                    #{route.rank}
                  </span>
                  <span className="mono font-bold text-sm text-stone-900">{route.route_id}</span>
                  <span className="mono text-[11px] text-stone-500">({route.strategy})</span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {route.is_recommended ? (
                    <span className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
                      <CheckCircle2 size={12} /> Recommended Safe
                    </span>
                  ) : route.is_safe ? (
                    <span className="inline-flex items-center rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-900">
                      Safe Alternative
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded border border-rose-800 bg-rose-950 px-2 py-0.5 text-[11px] font-semibold text-amber-100">
                      <ShieldAlert size={12} /> No Travel — Unsafe
                    </span>
                  )}

                  <span
                    className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold ${riskColors.badgeClass}`}
                  >
                    Peak: {summary.overall_risk}
                  </span>
                </div>
              </div>

              <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1.5 text-xs">
                <div className="rounded bg-stone-50 px-2 py-1.5 border border-stone-200">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                    Distance
                  </div>
                  <div className="mono font-semibold text-stone-900">
                    {route.distance_miles.toFixed(1)} mi
                  </div>
                </div>
                <div className="rounded bg-stone-50 px-2 py-1.5 border border-stone-200">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                    Duration
                  </div>
                  <div className="mono font-semibold text-stone-900">
                    {formatDuration(route.duration_minutes)}
                  </div>
                </div>
                <div className="rounded bg-emerald-50/50 px-2 py-1.5 border border-emerald-200/80">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-800">
                    Low
                  </div>
                  <div className="mono font-semibold text-emerald-950">
                    {summary.low_miles.toFixed(1)} mi
                  </div>
                </div>
                <div className="rounded bg-amber-50/60 px-2 py-1.5 border border-amber-200/80">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-800">
                    Moderate
                  </div>
                  <div className="mono font-semibold text-amber-950">
                    {summary.moderate_miles.toFixed(1)} mi
                  </div>
                </div>
                <div className="rounded bg-orange-50/60 px-2 py-1.5 border border-orange-200/80">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-orange-800">
                    High
                  </div>
                  <div className="mono font-semibold text-orange-950">
                    {summary.high_miles.toFixed(1)} mi
                  </div>
                </div>
                <div className="rounded bg-red-50/60 px-2 py-1.5 border border-red-200/80">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-red-800">
                    Severe
                  </div>
                  <div className="mono font-semibold text-red-950">
                    {summary.severe_miles.toFixed(1)} mi
                  </div>
                </div>
                <div className="rounded bg-rose-50 px-2 py-1.5 border border-rose-300/80">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-rose-900">
                    No Travel
                  </div>
                  <div className="mono font-semibold text-rose-950">
                    {summary.no_travel_miles.toFixed(1)} mi
                  </div>
                </div>
                <div className="rounded bg-stone-100 px-2 py-1.5 border border-stone-300/80">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-600">
                    Avg Risk
                  </div>
                  <div className="mono font-semibold text-stone-900">
                    {summary.average_risk_score.toFixed(2)}
                  </div>
                </div>
              </div>

              {summary.no_travel && summary.no_travel_reasons.length > 0 && (
                <div className="mt-2 rounded border border-rose-200 bg-rose-100/70 px-2.5 py-1.5 text-xs text-rose-950">
                  <strong>No Travel Trigger:</strong> {summary.no_travel_reasons.join(" ")}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
