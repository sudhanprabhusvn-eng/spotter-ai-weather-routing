import { AlertOctagon, ArrowRight, CheckCircle2, Clock, MapPin, ShieldAlert, Star, TriangleAlert } from "lucide-react";
import type { WeatherRouteEvaluateResponseDto } from "../types/api";
import { formatDuration } from "../utils/weather";

interface RecommendedRouteCardProps {
  result: WeatherRouteEvaluateResponseDto | null;
  onViewDetails: () => void;
}

export function RecommendedRouteCard({ result, onViewDetails }: RecommendedRouteCardProps) {
  if (!result) {
    return (
      <section className="card flex flex-col justify-between" aria-label="Recommended route summary">
        <div>
          <h2 className="card-title">
            <span className="inline-flex items-center gap-1.5">
              <Star size={16} className="text-amber-500" /> Recommended Route
            </span>
          </h2>
          <div className="rounded-lg border border-dashed border-emerald-200 bg-emerald-50/40 p-4 text-center">
            <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-emerald-100 text-emerald-800">
              <CheckCircle2 size={22} />
            </div>
            <div className="text-sm font-semibold text-slate-900">Ready for Dispatch Analysis</div>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              Enter US origin and destination to evaluate up to 3 routes and rank by fewest Severe miles,
              fewest High miles, lowest average risk, and shortest duration.
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
          <div className="flex items-center justify-between">
            <span>Heavy Load Rule (&gt;30k lb)</span>
            <strong className="mono text-rose-800">45+ mph → No Travel</strong>
          </div>
          <div className="flex items-center justify-between">
            <span>Heavy Load Rule (&gt;40k lb)</span>
            <strong className="mono text-red-700">35+ mph → Severe</strong>
          </div>
        </div>
      </section>
    );
  }

  const { recommendation, routes } = result;
  const topRoute =
    routes.find((r) => r.route_id === recommendation.recommended_route_id) ?? routes[0] ?? null;

  if (!topRoute) {
    return null;
  }

  const summary = topRoute.risk_summary;
  // Deterministic 0-100 safety gauge derived strictly from backend average_risk_score (1.0=100, 5.0=0)
  const safetyScore = Math.max(
    0,
    Math.min(100, Math.round(((5 - summary.average_risk_score) / 4) * 100))
  );
  const ringRadius = 26;
  const circumference = 2 * Math.PI * ringRadius;
  const dashOffset = circumference * (1 - safetyScore / 100);
  const ringColor = recommendation.safe_route_available ? "#16a34a" : "#991b1b";

  return (
    <section className="card flex flex-col justify-between spotter-animate-in" aria-label="Recommended route summary">
      <div>
        <h2 className="card-title">
          <span className="inline-flex items-center gap-1.5">
            <Star size={16} className="text-amber-500 fill-amber-400" /> Recommended Route
          </span>
        </h2>

        <div className="flex items-center justify-between gap-3 mb-3">
          <div className="min-w-0">
            {recommendation.safe_route_available ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-900 border border-emerald-300">
                Best Choice
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-950 px-2.5 py-0.5 text-[11px] font-bold text-amber-100 border border-rose-800">
                <ShieldAlert size={11} /> No Safe Route
              </span>
            )}
            <div className="mt-1.5 text-base font-bold text-slate-900 truncate" title={topRoute.route_id}>
              Route #{topRoute.rank}
            </div>
            <div className="mono text-[11px] text-slate-500 truncate">{topRoute.route_id}</div>
          </div>

          {/* Radial Safety Index Gauge derived from average_risk_score */}
          <div className="relative h-16 w-16 shrink-0" title={`Safety Index derived from Avg Risk ${summary.average_risk_score.toFixed(2)} (1.0=100)`}>
            <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
              <circle cx="32" cy="32" r={ringRadius} fill="none" stroke="#e5ebe7" strokeWidth="6" />
              <circle
                cx="32"
                cy="32"
                r={ringRadius}
                fill="none"
                stroke={ringColor}
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-all duration-500"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
              <span className="mono text-sm font-bold text-slate-900">{safetyScore}</span>
              <span className="mono text-[9px] text-slate-500">/100</span>
            </div>
          </div>
        </div>

        <div className="space-y-2.5 border-t border-slate-100 pt-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <MapPin size={13} className="text-emerald-700" /> Distance
            </span>
            <strong className="mono text-slate-900">{topRoute.distance_miles.toFixed(1)} mi</strong>
          </div>
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <Clock size={13} className="text-slate-500" /> Duration
            </span>
            <strong className="mono text-slate-900">{formatDuration(topRoute.duration_minutes)}</strong>
          </div>
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <TriangleAlert size={13} className="text-red-600" /> Severe Risk
            </span>
            <strong className="mono text-slate-900">{summary.severe_miles.toFixed(1)} mi</strong>
          </div>
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <TriangleAlert size={13} className="text-orange-500" /> High Risk
            </span>
            <strong className="mono text-slate-900">{summary.high_miles.toFixed(1)} mi</strong>
          </div>
        </div>

        <div
          className={`mt-3 flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs ${
            recommendation.safe_route_available
              ? "border-emerald-200 bg-emerald-50 text-emerald-950"
              : "border-rose-300 bg-rose-50 text-rose-950"
          }`}
        >
          {recommendation.safe_route_available ? (
            <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-emerald-700" />
          ) : (
            <AlertOctagon size={15} className="shrink-0 mt-0.5 text-rose-700" />
          )}
          <span className="leading-snug">{recommendation.message}</span>
        </div>
      </div>

      <button
        type="button"
        onClick={onViewDetails}
        className="btn btn-primary w-full mt-3"
      >
        View Details <ArrowRight size={14} />
      </button>
    </section>
  );
}
