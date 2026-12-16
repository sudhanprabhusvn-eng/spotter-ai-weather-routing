import { ArrowUpDown, CalendarClock, CloudLightning, MapPin, Scale, Truck } from "lucide-react";
import type { CheckpointIntervalMiles, RoutingProfile } from "../types/api";
import {
  getLocalTimezoneOffsetLabel,
  type WeatherFormState,
  type WeatherValidationErrors,
} from "../utils/weather";

interface WeatherRouteFormProps {
  form: WeatherFormState;
  errors: WeatherValidationErrors;
  isLoading: boolean;
  onChange: (patch: Partial<WeatherFormState>) => void;
  onSwapAddresses: () => void;
  onSubmit: () => void;
}

const INTERVAL_OPTIONS: CheckpointIntervalMiles[] = [10, 25, 50];

export function WeatherRouteForm({
  form,
  errors,
  isLoading,
  onChange,
  onSwapAddresses,
  onSubmit,
}: WeatherRouteFormProps) {
  const tzLabel = getLocalTimezoneOffsetLabel(form.departureTimeLocal);

  return (
    <form
      className="sidebar"
      onSubmit={(e) => {
        e.preventDefault();
        if (!isLoading) {
          onSubmit();
        }
      }}
      noValidate
    >
      <section className="card">
        <h2 className="card-title">
          <span className="inline-flex items-center gap-2">
            <MapPin size={17} /> Route Endpoints
          </span>
        </h2>

        <div className="form-stack">
          <div className="field-group">
            <label htmlFor="weather-start-address">Origin Address (USA)</label>
            <input
              id="weather-start-address"
              type="text"
              placeholder="e.g., 4600 Silver Hill Road, Washington, DC 20233"
              value={form.startAddress}
              onChange={(e) => onChange({ startAddress: e.target.value })}
            />
            {errors.startAddress && <span className="field-error">{errors.startAddress}</span>}
          </div>

          <div className="swap-row">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onSwapAddresses}
              disabled={isLoading}
              aria-label="Swap origin and destination addresses"
            >
              <ArrowUpDown size={13} /> Swap
            </button>
          </div>

          <div className="field-group">
            <label htmlFor="weather-dest-address">Destination Address (USA)</label>
            <input
              id="weather-dest-address"
              type="text"
              placeholder="e.g., 350 Fifth Avenue, New York, NY 10118"
              value={form.destinationAddress}
              onChange={(e) => onChange({ destinationAddress: e.target.value })}
            />
            {errors.destinationAddress && (
              <span className="field-error">{errors.destinationAddress}</span>
            )}
          </div>
        </div>
      </section>

      <section className="card">
        <h2 className="card-title">
          <span className="inline-flex items-center gap-2">
            <Truck size={17} /> Dispatch & Truck Load
          </span>
          <span className="range-badge">UTC{tzLabel}</span>
        </h2>

        <div className="form-stack">
          <div className="field-group">
            <label htmlFor="weather-departure-time" className="inline-flex items-center gap-1.5">
              <CalendarClock size={14} /> Departure Date & Time (Local UTC{tzLabel})
            </label>
            <input
              id="weather-departure-time"
              type="datetime-local"
              value={form.departureTimeLocal}
              onChange={(e) => onChange({ departureTimeLocal: e.target.value })}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            />
            {errors.departureTimeLocal && (
              <span className="field-error">{errors.departureTimeLocal}</span>
            )}
          </div>

          <div className="field-group">
            <label htmlFor="weather-load-weight" className="inline-flex items-center gap-1.5">
              <Scale size={14} /> Truck Load Weight (lbs)
            </label>
            <input
              id="weather-load-weight"
              type="number"
              min="0"
              step="500"
              placeholder="e.g., 42000"
              value={form.loadWeightLbs}
              onChange={(e) => onChange({ loadWeightLbs: e.target.value })}
            />
            <span className="text-xs text-slate-500">
              Wind thresholds escalate above 30,000 lb (45–54 mph → No Travel) and 40,000 lb (35–44 mph → Severe).
            </span>
            {errors.loadWeightLbs && <span className="field-error">{errors.loadWeightLbs}</span>}
          </div>

          <div className="field-group">
            <span className="text-xs font-semibold text-slate-600">
              Weather Checkpoint Interval
            </span>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Checkpoint interval">
              {INTERVAL_OPTIONS.map((miles) => {
                const active = form.checkpointIntervalMiles === miles;
                return (
                  <button
                    key={miles}
                    type="button"
                    disabled={isLoading}
                    aria-pressed={active}
                    onClick={() => onChange({ checkpointIntervalMiles: miles })}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? "border-teal-700 bg-teal-50 text-teal-900"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    Every {miles} mi
                  </button>
                );
              })}
            </div>
            {errors.checkpointIntervalMiles && (
              <span className="field-error">{errors.checkpointIntervalMiles}</span>
            )}
          </div>

          <div className="field-group">
            <label htmlFor="weather-route-profile">Routing Profile</label>
            <select
              id="weather-route-profile"
              value={form.profile}
              disabled={isLoading}
              onChange={(e) => onChange({ profile: e.target.value as RoutingProfile })}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
            >
              <option value="driving-hgv">Heavy Commercial Truck (driving-hgv)</option>
              <option value="driving-car">Standard Driving (driving-car)</option>
            </select>
          </div>

          <button type="submit" className="btn btn-primary mt-1" disabled={isLoading}>
            <CloudLightning size={16} />
            {isLoading ? "Evaluating Routes & Weather..." : "Evaluate Weather Routes"}
          </button>
        </div>
      </section>
    </form>
  );
}
