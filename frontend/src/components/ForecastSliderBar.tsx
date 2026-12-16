import { Clock3, Loader2, RotateCcw } from "lucide-react";
import { formatForecastOffsetLabel, formatIsoTimestamp } from "../utils/weather";

interface ForecastSliderBarProps {
  offsetHours: number;
  effectiveDepartureTime: string | null;
  hasEvaluatedRoutes: boolean;
  isLoading: boolean;
  onOffsetChange: (hours: number) => void;
  onReset: () => void;
}

const SLIDER_TICKS = [0, 12, 24, 36, 48] as const;

export function ForecastSliderBar({
  offsetHours,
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
          <span className="inline-flex items-center gap-1.5 font-bold text-sm text-slate-900">
            <Clock3 size={16} className="text-teal-700" />
            Forecast Window Slider (0–48 Hours)
          </span>
          <span
            className="inline-flex items-center rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-xs font-bold text-teal-900"
            data-testid="forecast-offset-badge"
          >
            {formatForecastOffsetLabel(safeOffset)}
          </span>
          {isLoading && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700"
              role="status"
            >
              <Loader2 size={12} className="spin" /> Updating forecast...
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {effectiveDepartureTime && (
            <span className="text-xs text-slate-600">
              Effective Departure:{" "}
              <strong className="text-slate-900">
                {formatIsoTimestamp(effectiveDepartureTime)}
              </strong>
            </span>
          )}
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onReset}
            disabled={safeOffset === 0 || isLoading}
          >
            <RotateCcw size={13} /> Reset to 0h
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
          className="w-full accent-teal-700 cursor-pointer"
        />

        <div
          className="flex items-center justify-between text-xs font-medium text-slate-500 select-none"
          aria-hidden="true"
        >
          {SLIDER_TICKS.map((tick) => (
            <span
              key={tick}
              className={safeOffset === tick ? "font-bold text-teal-800" : ""}
            >
              {tick}h
            </span>
          ))}
        </div>
      </div>

      <p className="mt-2 mb-0 text-xs text-slate-500">
        {hasEvaluatedRoutes
          ? "Adjusting the slider shifts departure within the 0–48 hour Open-Meteo horizon and refreshes route risks, ETAs, recommendations, and the corridor heatmap."
          : "Choose a 0–48 hour departure offset to apply when you evaluate routes, or drag anytime after results load."}
      </p>
    </section>
  );
}
