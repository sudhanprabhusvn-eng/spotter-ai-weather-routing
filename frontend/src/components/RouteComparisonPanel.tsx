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
    <section className="card" aria-label="Route risk comparison">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="text-base font-bold text-slate-900 m-0">
          Route Comparison & Recommendation ({routes.length} returned)
        </h2>
        <span className="text-xs text-slate-500">
          Provider: {routing.provider} ({result.query.profile}) · Weather: {result.weather_provider}
        </span>
      </div>

      {recommendation.safe_route_available ? (
        <div
          className="mb-3 flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900"
          role="status"
        >
          <CheckCircle2 size={18} className="shrink-0 mt-0.5 text-emerald-700" />
          <div>
            <strong>Recommended Safe Route: {recommendation.recommended_route_id}</strong>
            <div className="text-xs text-emerald-800 mt-0.5">{recommendation.message}</div>
          </div>
        </div>
      ) : (
        <div
          className="mb-3 flex items-start gap-2.5 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-3 text-sm text-rose-950"
          role="alert"
        >
          <AlertOctagon size={20} className="shrink-0 mt-0.5 text-rose-700" />
          <div>
            <strong>No Safe Route Available</strong>
            <div className="text-xs text-rose-900 mt-0.5">{recommendation.message}</div>
          </div>
        </div>
      )}

      {(!routing.has_three_routes || routing.limitations.length > 0) && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
          <Info size={16} className="shrink-0 mt-0.5 text-amber-700" />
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

      <div className="grid grid-cols-1 gap-3">
        {routes.map((route) => {
          const isSelected = route.route_id === selectedRouteId;
          const summary = route.risk_summary;
          const riskColors = getRiskColors(summary.overall_risk);

          return (
            <button
              key={route.route_id}
              type="button"
              onClick={() => onSelectRoute(route.route_id)}
              aria-pressed={isSelected}
              className={`w-full text-left rounded-xl border p-3.5 transition-all cursor-pointer ${
                isSelected
                  ? "border-teal-700 bg-teal-50/50 ring-2 ring-teal-700/20"
                  : !route.is_safe
                    ? "border-rose-200 bg-rose-50/30 hover:border-rose-300"
                    : "border-slate-200 bg-white hover:border-slate-300"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center justify-center rounded-full bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
                    #{route.rank}
                  </span>
                  <span className="font-bold text-sm text-slate-900">{route.route_id}</span>
                  <span className="text-xs text-slate-500">({route.strategy})</span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {route.is_recommended ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-900">
                      <CheckCircle2 size={12} /> Recommended Safe
                    </span>
                  ) : route.is_safe ? (
                    <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-900">
                      Safe Alternative
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-rose-900 bg-rose-950 px-2.5 py-0.5 text-xs font-semibold text-white">
                      <ShieldAlert size={12} /> No Travel — Unsafe
                    </span>
                  )}

                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${riskColors.badgeClass}`}
                  >
                    Peak: {summary.overall_risk}
                  </span>
                </div>
              </div>

              <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs">
                <div className="rounded-md bg-slate-50 px-2 py-1.5 border border-slate-200/70">
                  <div className="text-slate-500">Distance</div>
                  <div className="font-bold text-slate-900">{route.distance_miles.toFixed(1)} mi</div>
                </div>
                <div className="rounded-md bg-slate-50 px-2 py-1.5 border border-slate-200/70">
                  <div className="text-slate-500">Duration</div>
                  <div className="font-bold text-slate-900">{formatDuration(route.duration_minutes)}</div>
                </div>
                <div className="rounded-md bg-emerald-50/70 px-2 py-1.5 border border-emerald-200/70">
                  <div className="text-emerald-800">Low</div>
                  <div className="font-bold text-emerald-950">{summary.low_miles.toFixed(1)} mi</div>
                </div>
                <div className="rounded-md bg-amber-50/70 px-2 py-1.5 border border-amber-200/70">
                  <div className="text-amber-800">Moderate</div>
                  <div className="font-bold text-amber-950">{summary.moderate_miles.toFixed(1)} mi</div>
                </div>
                <div className="rounded-md bg-orange-50/70 px-2 py-1.5 border border-orange-200/70">
                  <div className="text-orange-800">High</div>
                  <div className="font-bold text-orange-950">{summary.high_miles.toFixed(1)} mi</div>
                </div>
                <div className="rounded-md bg-red-50/70 px-2 py-1.5 border border-red-200/70">
                  <div className="text-red-800">Severe</div>
                  <div className="font-bold text-red-950">{summary.severe_miles.toFixed(1)} mi</div>
                </div>
                <div className="rounded-md bg-rose-100/70 px-2 py-1.5 border border-rose-300/70">
                  <div className="text-rose-900">No Travel</div>
                  <div className="font-bold text-rose-950">{summary.no_travel_miles.toFixed(1)} mi</div>
                </div>
                <div className="rounded-md bg-slate-100 px-2 py-1.5 border border-slate-300/70">
                  <div className="text-slate-600">Avg Risk</div>
                  <div className="font-bold text-slate-900">{summary.average_risk_score.toFixed(2)}</div>
                </div>
              </div>

              {summary.no_travel && summary.no_travel_reasons.length > 0 && (
                <div className="mt-2 rounded-md bg-rose-100/80 px-2.5 py-1.5 text-xs text-rose-950">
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
