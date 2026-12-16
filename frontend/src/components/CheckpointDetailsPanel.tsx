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
      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 mb-3"
      aria-label="Selected checkpoint details"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-sm text-slate-900">
            Checkpoint #{checkpoint.sequence_number}
          </span>
          {checkpoint.is_origin && (
            <span className="rounded-full bg-teal-100 px-2 py-0.5 text-xs font-semibold text-teal-900">
              Origin
            </span>
          )}
          {checkpoint.is_destination && (
            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-900">
              Destination
            </span>
          )}
          <span className="text-xs text-slate-500">
            Milepost {checkpoint.cumulative_distance_miles.toFixed(1)} mi · Coordinates{" "}
            {checkpoint.latitude.toFixed(4)}, {checkpoint.longitude.toFixed(4)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {risks.load_adjustment_applied && (
            <span className="rounded-full border border-purple-300 bg-purple-100 px-2 py-0.5 text-xs font-semibold text-purple-900">
              Load Escalated
            </span>
          )}
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${riskColors.badgeClass}`}
          >
            Risk: {risks.load_adjusted_risk}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
        <div className="rounded-lg border border-slate-200 bg-white p-2.5">
          <div className="inline-flex items-center gap-1 text-slate-500 font-semibold">
            <Clock size={13} /> Estimated Arrival (ETA)
          </div>
          <div className="mt-1 font-bold text-slate-900">
            {formatIsoTimestamp(checkpoint.estimated_arrival_time)}
          </div>
          <div className="text-slate-500 mt-0.5">
            Forecast: {formatIsoTimestamp(weather.forecast_timestamp)}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-2.5">
          <div className="inline-flex items-center gap-1 text-slate-500 font-semibold">
            <Wind size={13} /> Wind Speed
          </div>
          <div className="mt-1 font-bold text-slate-900">
            {formatMetric(weather.wind_speed_mph, "mph", 1)}
          </div>
          <div className="text-slate-600 mt-0.5">Wind Risk: {risks.wind_risk}</div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-2.5">
          <div className="inline-flex items-center gap-1 text-slate-500 font-semibold">
            <CloudRain size={13} /> Rain Intensity
          </div>
          <div className="mt-1 font-bold text-slate-900">
            {formatMetric(weather.rain_in_per_hr, "in/hr", 2)}
          </div>
          <div className="text-slate-600 mt-0.5">Rain Risk: {risks.rain_risk}</div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-2.5">
          <div className="inline-flex items-center gap-1 text-slate-500 font-semibold">
            <CloudSnow size={13} /> Snowfall Intensity
          </div>
          <div className="mt-1 font-bold text-slate-900">
            {formatMetric(weather.snow_in_per_hr, "in/hr", 2)}
          </div>
          <div className="text-slate-600 mt-0.5">Snow Risk: {risks.snow_risk}</div>
        </div>
      </div>

      <div className="mt-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
        {risks.no_travel && (
          <div className="inline-flex items-center gap-1 font-bold text-rose-800 mr-1.5">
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
    <section className="card" aria-label="Route weather checkpoints">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="text-base font-bold text-slate-900 m-0">
          Checkpoints for {route.route_id} ({route.checkpoints.length})
        </h2>
        {etaDisclaimer && <span className="text-xs text-slate-500">{etaDisclaimer}</span>}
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
                    className={isSelected ? "selected" : ""}
                    onClick={() => onSelectCheckpoint(cp.sequence_number)}
                  >
                    <td>
                      <strong>#{cp.sequence_number}</strong>
                    </td>
                    <td>{cp.cumulative_distance_miles.toFixed(1)} mi</td>
                    <td>{formatIsoTimestamp(cp.estimated_arrival_time)}</td>
                    <td>{formatMetric(cp.weather.wind_speed_mph, "mph", 1)}</td>
                    <td>{formatMetric(cp.weather.rain_in_per_hr, "in/hr", 2)}</td>
                    <td>{formatMetric(cp.weather.snow_in_per_hr, "in/hr", 2)}</td>
                    <td>
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${riskColors.badgeClass}`}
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
