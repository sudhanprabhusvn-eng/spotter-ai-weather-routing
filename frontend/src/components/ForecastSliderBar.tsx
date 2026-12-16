import { Clock3, Loader2, RotateCcw } from "lucide-react";
import { formatForecastOffsetLabel, formatIsoTimestamp } from "../utils/weather";

interface ForecastSliderBarProps {
  offsetHours: number;
  requestedDepartureTime?: string | null;
  effectiveDepartureTime: string | null;
  hasEvaluatedRoutes: boolean;
  isLoading: boolean;
  onOffsetChange: (hours: number) => void;
  onReset: () => void;
}

const SLIDER_TICKS = [0, 12, 24, 36, 48] as const;

export function ForecastSliderBar({
  offsetHours,
  requestedDepartureTime,
  effectiveDepartureTime,
  hasEvaluatedRoutes,
  isLoading,
  onOffsetChange,
  onReset,
}: ForecastSliderBarProps) {
  const safeOffset = Math.min(48, Math.max(0, Math.round(offsetHours)));

  return (
    <section className="card" aria-label="0 to 48 hour forecast slider">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-800">
            <Clock3 size={15} className="text-emerald-800" />
            Forecast Window Slider (0–48 Hours)
          </span>
          <span
            className="mono inline-flex items-center rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-950"
            data-testid="forecast-offset-badge"
          >
            {formatForecastOffsetLabel(safeOffset)}
          </span>
          {isLoading && (
            <span
              className="inline-flex items-center gap-1 rounded bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-700 border border-stone-200"
              role="status"
            >
              <Loader2 size={12} className="spin" /> Updating forecast...
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {effectiveDepartureTime && (
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-stone-600">
              {requestedDepartureTime && safeOffset > 0 && (
                <span>
                  Base Departure:{" "}
                  <strong className="mono text-stone-700">
                    {formatIsoTimestamp(requestedDepartureTime)}
                  </strong>
                </span>
              )}
              <span>
                Forecast Target:{" "}
                <strong className="mono text-stone-900">
                  {formatIsoTimestamp(effectiveDepartureTime)}
                </strong>
              </span>
            </div>
          )}
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onReset}
            disabled={safeOffset === 0 || isLoading}
          >
            <RotateCcw size={12} /> Reset to 0h
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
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
        />

        <div
          className="mono flex items-center justify-between text-[11px] font-medium text-stone-500 select-none"
          aria-hidden="true"
        >
          {SLIDER_TICKS.map((tick) => (
            <span
              key={tick}
              className={safeOffset === tick ? "font-bold text-emerald-900" : ""}
            >
              +{tick}h
            </span>
          ))}
        </div>
      </div>

      <p className="mt-1.5 mb-0 text-[11px] text-stone-500">
        {hasEvaluatedRoutes
          ? "Shifts forecast lookup within the 0–48h Open-Meteo horizon while preserving your base departure timezone and route geometry."
          : "Select a 0–48 hour departure offset before evaluating routes, or scrub dynamically after routes load."}
      </p>
    </section>
  );
}
