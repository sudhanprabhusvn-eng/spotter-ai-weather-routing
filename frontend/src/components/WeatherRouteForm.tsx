import { ArrowRight, ArrowUpDown, CalendarClock, MapPin, Scale, Truck } from "lucide-react";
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
      id="spotter-route-planning"
      className="card flex flex-col justify-between"
      onSubmit={(e) => {
        e.preventDefault();
        if (!isLoading) {
          onSubmit();
        }
      }}
      noValidate
    >
      <div>
        <h2 className="card-title">
          <span className="inline-flex items-center gap-1.5">
            <MapPin size={16} className="text-emerald-800" /> Route Planning
          </span>
          <span className="range-badge">UTC{tzLabel}</span>
        </h2>

        <div className="form-stack">
          <div className="field-group">
            <label htmlFor="weather-start-address">
              <span className="sr-only">Origin Address (USA) </span>From
            </label>
            <input
              id="weather-start-address"
              type="text"
              placeholder="e.g., New York, NY"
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
              <ArrowUpDown size={12} /> Swap
            </button>
          </div>

          <div className="field-group">
            <label htmlFor="weather-dest-address">
              <span className="sr-only">Destination Address (USA) </span>To
            </label>
            <input
              id="weather-dest-address"
              type="text"
              placeholder="e.g., Chicago, IL"
              value={form.destinationAddress}
              onChange={(e) => onChange({ destinationAddress: e.target.value })}
            />
            {errors.destinationAddress && (
              <span className="field-error">{errors.destinationAddress}</span>
            )}
          </div>

          <div className="field-group">
            <label htmlFor="weather-departure-time" className="inline-flex items-center gap-1.5">
              <CalendarClock size={13} className="text-emerald-800" /> Departure Date & Time
            </label>
            <input
              id="weather-departure-time"
              type="datetime-local"
              value={form.departureTimeLocal}
              onChange={(e) => onChange({ departureTimeLocal: e.target.value })}
            />
            {errors.departureTimeLocal && (
              <span className="field-error">{errors.departureTimeLocal}</span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[0.9fr_1.15fr] gap-2.5">
            <div className="field-group">
              <label htmlFor="weather-load-weight" className="inline-flex items-center gap-1">
                <Scale size={13} className="text-emerald-800" /> Truck Load (lbs)
              </label>
              <input
                id="weather-load-weight"
                type="number"
                min="0"
                step="500"
                placeholder="40000"
                value={form.loadWeightLbs}
                onChange={(e) => onChange({ loadWeightLbs: e.target.value })}
              />
              {errors.loadWeightLbs && <span className="field-error">{errors.loadWeightLbs}</span>}
            </div>

            <div className="field-group">
              <label htmlFor="weather-route-profile" className="inline-flex items-center gap-1">
                <Truck size={13} className="text-emerald-800" /> Profile
              </label>
              <select
                id="weather-route-profile"
                value={form.profile}
                disabled={isLoading}
                onChange={(e) => onChange({ profile: e.target.value as RoutingProfile })}
              >
                <option value="driving-hgv">Truck (HGV)</option>
                <option value="driving-car">Standard (Car)</option>
              </select>
            </div>
          </div>

          <div className="field-group">
            <span className="field-micro-label">Checkpoint Interval</span>
            <div className="interval-pills" role="group" aria-label="Checkpoint interval">
              {INTERVAL_OPTIONS.map((miles) => {
                const active = form.checkpointIntervalMiles === miles;
                return (
                  <button
                    key={miles}
                    type="button"
                    disabled={isLoading}
                    aria-pressed={active}
                    onClick={() => onChange({ checkpointIntervalMiles: miles })}
                    className={`interval-pill-btn ${active ? "is-active" : ""}`}
                  >
                    <span className="sr-only">Every </span>
                    {miles} mi
                  </button>
                );
              })}
            </div>
            {errors.checkpointIntervalMiles && (
              <span className="field-error">{errors.checkpointIntervalMiles}</span>
            )}
          </div>
        </div>
      </div>

      <button type="submit" className="btn btn-primary w-full mt-3" disabled={isLoading}>
        {isLoading ? (
          "Evaluating Weather Routes..."
        ) : (
          <>
            Evaluate <span className="sr-only">Weather </span>Routes <ArrowRight size={14} />
          </>
        )}
      </button>
    </form>
  );
}
