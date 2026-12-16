import { Clock3, Loader2, RotateCcw } from "lucide-react";
import type { EvaluatedRouteDto } from "../types/api";
import { formatForecastOffsetLabel, formatIsoTimestamp, getRiskColors } from "../utils/weather";

interface ForecastSliderBarProps {
  offsetHours: number;
  requestedDepartureTime?: string | null;
  effectiveDepartureTime: string | null;
  selectedRoute?: EvaluatedRouteDto | null;
  hasEvaluatedRoutes: boolean;
  isLoading: boolean;
  onOffsetChange: (hours: number) => void;
  onReset: () => void;
  onSelectCheckpoint?: (sequenceNumber: number) => void;
}

const SLIDER_TICKS = [0, 12, 24, 36, 48] as const;

export function ForecastSliderBar({
  offsetHours,
  requestedDepartureTime,
  effectiveDepartureTime,
  selectedRoute,
  hasEvaluatedRoutes,
  isLoading,
  onOffsetChange,
  onReset,
  onSelectCheckpoint,
}: ForecastSliderBarProps) {
  const safeOffset = Math.min(48, Math.max(0, Math.round(offsetHours)));
  const progressPct = (safeOffset / 48) * 100;

  const cps = selectedRoute?.checkpoints ?? [];
  const timelineStops =
    cps.length <= 4
      ? cps
      : [
          cps[0],
          cps[Math.floor(cps.length / 3)],
          cps[Math.floor((cps.length * 2) / 3)],
          cps[cps.length - 1],
        ];

  return (
    <section
      id="spotter-forecast-section"
      className="card flex flex-col justify-between"
      aria-label="0 to 48 hour forecast slider"
    >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2.5 border-b border-emerald-950/10">
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Clock3 size={15} className="text-emerald-800" />
            Journey Timeline
          </span>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onReset}
            disabled={safeOffset === 0 || isLoading}
          >
            <RotateCcw size={11} /> Reset to 0h
          </button>
        </div>

        {/* Real Checkpoint Stops Timeline when evaluated */}
        {timelineStops.length > 0 ? (
          <div className="mb-3 rounded-lg border border-emerald-100 bg-emerald-50/35 px-2.5 py-2.5">
            <div className="relative flex items-start justify-between gap-1">
              <div
                className="absolute left-3 right-3 top-2 h-0.5 bg-emerald-200"
                aria-hidden="true"
              />
              {timelineStops.map((cp) => {
                const { markerFill } = getRiskColors(cp.risks.load_adjusted_risk);
                return (
                  <button
                    key={cp.sequence_number}
                    type="button"
                    onClick={() => onSelectCheckpoint?.(cp.sequence_number)}
                    className="relative z-10 flex flex-col items-center text-center bg-transparent border-0 p-0 cursor-pointer"
                    title={`Checkpoint #${cp.sequence_number} (${cp.cumulative_distance_miles.toFixed(1)} mi)`}
                  >
                    <span
                      className="w-4 h-4 rounded-full border-2 border-white shadow-sm"
                      style={{ background: markerFill }}
                    />
                    <span className="mono mt-1 text-[10px] font-bold text-slate-800">
                      {formatIsoTimestamp(cp.estimated_arrival_time).split(",")[1]?.trim() ??
                        `#${cp.sequence_number}`}
                    </span>
                    <span className="mono text-[9px] text-slate-500">
                      {cp.is_origin
                        ? "Origin"
                        : cp.is_destination
                          ? "Dest"
                          : `${cp.cumulative_distance_miles.toFixed(0)} mi`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="mb-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-3 py-2.5 text-xs text-slate-500">
            Checkpoint arrival stops appear here once routes are evaluated.
          </div>
        )}
      </div>

      {/* Interactive 0–48h Forecast Slider */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
          <span
            className="mono inline-flex items-center rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-950"
            data-testid="forecast-offset-badge"
          >
            {formatForecastOffsetLabel(safeOffset)}
          </span>
          {isLoading && (
            <span
              className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
              role="status"
            >
              <Loader2 size={11} className="spin text-emerald-800" /> Updating...
            </span>
          )}
        </div>

        <input
          id="weather-forecast-slider"
          type="range"
          min={0}
          max={48}
          step={1}
          value={safeOffset}
          aria-label="Forecast offset hours (0 to 48)"
          onChange={(e) => {
            const parsed = Number(e.target.value);
            if (Number.isFinite(parsed)) {
              onOffsetChange(Math.min(48, Math.max(0, Math.round(parsed))));
            }
          }}
          className="forecast-range"
          style={{
            background: `linear-gradient(to right, #144530 0%, #144530 ${progressPct}%, #d5e0d9 ${progressPct}%, #d5e0d9 100%)`,
          }}
        />

        <div
          className="mono flex items-center justify-between text-[10px] font-medium text-slate-500 select-none mt-1"
          aria-hidden="true"
        >
          {SLIDER_TICKS.map((tick) => (
            <span key={tick} className={safeOffset === tick ? "font-bold text-emerald-900" : ""}>
              {tick}h
            </span>
          ))}
        </div>

        {effectiveDepartureTime && (
          <div className="mt-2 pt-1.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-600">
            {requestedDepartureTime && safeOffset > 0 ? (
              <span>
                Base: <strong className="mono">{formatIsoTimestamp(requestedDepartureTime)}</strong>
              </span>
            ) : (
              <span>{hasEvaluatedRoutes ? "Target Departure:" : ""}</span>
            )}
            <strong className="mono text-slate-900">
              {formatIsoTimestamp(effectiveDepartureTime)}
            </strong>
          </div>
        )}
      </div>
    </section>
  );
}
