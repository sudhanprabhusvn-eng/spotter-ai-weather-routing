import { Clock, CloudRain, CloudSnow, ShieldAlert, Wind } from "lucide-react";
import type { EvaluatedCheckpointDto, EvaluatedRouteDto } from "../types/api";
import { formatIsoTimestamp, getRiskColors } from "../utils/weather";

interface CheckpointDetailsPanelProps {
  route: EvaluatedRouteDto;
  selectedCheckpointSeq: number | null;
  etaDisclaimer?: string;
  onSelectCheckpoint: (sequenceNumber: number) => void;
}

function formatMetric(value: number | null, unit: string, decimals: number): string {
  if (value === null || !Number.isFinite(value)) {
    return "Unavailable";
  }
  return `${value.toFixed(decimals)} ${unit}`;
}

function CheckpointDetailCard({ checkpoint }: { checkpoint: EvaluatedCheckpointDto }) {
  const { risks, weather } = checkpoint;
  const riskColors = getRiskColors(risks.load_adjusted_risk);

  return (
    <div
      className="rounded-md border border-stone-200 bg-stone-50/70 p-3.5 mb-3"
      aria-label="Selected checkpoint details"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-sm text-stone-900">
            Checkpoint #{checkpoint.sequence_number}
          </span>
          {checkpoint.is_origin && (
            <span className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-900">
              Origin
            </span>
          )}
          {checkpoint.is_destination && (
            <span className="rounded border border-stone-300 bg-stone-200 px-2 py-0.5 text-[11px] font-semibold text-stone-900">
              Destination
            </span>
          )}
          <span className="mono text-[11px] text-stone-500">
            Milepost {checkpoint.cumulative_distance_miles.toFixed(1)} mi ·{" "}
            {checkpoint.latitude.toFixed(4)}, {checkpoint.longitude.toFixed(4)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {risks.load_adjustment_applied && (
            <span className="rounded border border-amber-400 bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-950">
              Load Escalated
            </span>
          )}
          <span
            className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold ${riskColors.badgeClass}`}
          >
            Risk: {risks.load_adjusted_risk}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
        <div className="rounded border border-stone-200 bg-white p-2.5">
          <div className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
            <Clock size={12} /> Estimated Arrival
          </div>
          <div className="mono mt-1 font-semibold text-stone-900">
            {formatIsoTimestamp(checkpoint.estimated_arrival_time)}
          </div>
          <div className="mono text-[11px] text-stone-500 mt-0.5">
            Forecast: {formatIsoTimestamp(weather.forecast_timestamp)}
          </div>
        </div>

        <div className="rounded border border-stone-200 bg-white p-2.5">
          <div className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
            <Wind size={12} /> Wind Speed
          </div>
          <div className="mono mt-1 font-semibold text-stone-900">
            {formatMetric(weather.wind_speed_mph, "mph", 1)}
          </div>
          <div className="text-[11px] text-stone-600 mt-0.5">Wind Risk: {risks.wind_risk}</div>
        </div>

        <div className="rounded border border-stone-200 bg-white p-2.5">
          <div className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
            <CloudRain size={12} /> Rain Intensity
          </div>
          <div className="mono mt-1 font-semibold text-stone-900">
            {formatMetric(weather.rain_in_per_hr, "in/hr", 2)}
          </div>
          <div className="text-[11px] text-stone-600 mt-0.5">Rain Risk: {risks.rain_risk}</div>
        </div>

        <div className="rounded border border-stone-200 bg-white p-2.5">
          <div className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
            <CloudSnow size={12} /> Snowfall Intensity
          </div>
          <div className="mono mt-1 font-semibold text-stone-900">
            {formatMetric(weather.snow_in_per_hr, "in/hr", 2)}
          </div>
          <div className="text-[11px] text-stone-600 mt-0.5">Snow Risk: {risks.snow_risk}</div>
        </div>
      </div>

      <div className="mt-2 rounded border border-stone-200 bg-white px-3 py-2 text-xs text-stone-700">
        {risks.no_travel && (
          <div className="inline-flex items-center gap-1 font-bold text-rose-900 mr-1.5">
            <ShieldAlert size={13} /> No Travel Condition:
          </div>
        )}
        <span>{risks.explanation}</span>
      </div>
    </div>
  );
}

export function CheckpointDetailsPanel({
  route,
  selectedCheckpointSeq,
  etaDisclaimer,
  onSelectCheckpoint,
}: CheckpointDetailsPanelProps) {
  const selectedCheckpoint =
    route.checkpoints.find((cp) => cp.sequence_number === selectedCheckpointSeq) ??
    route.checkpoints[0] ??
    null;

  return (
    <section className="card spotter-animate-in" aria-label="Route weather checkpoints">
      <div className="card-title">
        <span>
          Checkpoints for <span className="mono">{route.route_id}</span> ({route.checkpoints.length})
        </span>
        {etaDisclaimer && (
          <span className="text-[11px] font-normal normal-case tracking-normal text-stone-500">
            {etaDisclaimer}
          </span>
        )}
      </div>

      {selectedCheckpoint ? (
        <CheckpointDetailCard checkpoint={selectedCheckpoint} />
      ) : (
        <div className="empty-state">No checkpoints available for this route.</div>
      )}

      {route.checkpoints.length > 0 && (
        <div className="table-wrap">
          <table className="stations-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Milepost</th>
                <th>ETA</th>
                <th>Wind</th>
                <th>Rain</th>
                <th>Snow</th>
                <th>Overall Risk</th>
              </tr>
            </thead>
            <tbody>
              {route.checkpoints.map((cp) => {
                const isSelected = selectedCheckpoint?.sequence_number === cp.sequence_number;
                const riskColors = getRiskColors(cp.risks.load_adjusted_risk);
                return (
                  <tr
                    key={cp.sequence_number}
                    tabIndex={0}
                    aria-selected={isSelected}
                    className={isSelected ? "selected" : ""}
                    onClick={() => onSelectCheckpoint(cp.sequence_number)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectCheckpoint(cp.sequence_number);
                      }
                    }}
                  >
                    <td className="mono">
                      <strong>#{cp.sequence_number}</strong>
                    </td>
                    <td className="mono">{cp.cumulative_distance_miles.toFixed(1)} mi</td>
                    <td className="mono">{formatIsoTimestamp(cp.estimated_arrival_time)}</td>
                    <td className="mono">{formatMetric(cp.weather.wind_speed_mph, "mph", 1)}</td>
                    <td className="mono">{formatMetric(cp.weather.rain_in_per_hr, "in/hr", 2)}</td>
                    <td className="mono">{formatMetric(cp.weather.snow_in_per_hr, "in/hr", 2)}</td>
                    <td>
                      <span
                        className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold ${riskColors.badgeClass}`}
                      >
                        {cp.risks.load_adjusted_risk}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
