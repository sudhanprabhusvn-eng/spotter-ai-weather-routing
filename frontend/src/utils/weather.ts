import type {
  CheckpointIntervalMiles,
  EvaluatedRouteDto,
  RiskLabel,
  RoutingProfile,
  WeatherRouteEvaluateRequestDto,
} from "../types/api";

export interface WeatherFormState {
  startAddress: string;
  destinationAddress: string;
  departureTimeLocal: string;
  loadWeightLbs: string;
  checkpointIntervalMiles: CheckpointIntervalMiles;
  profile: RoutingProfile;
  forecastOffsetHours?: number;
}

export interface WeatherValidationErrors {
  startAddress?: string;
  destinationAddress?: string;
  departureTimeLocal?: string;
  loadWeightLbs?: string;
  checkpointIntervalMiles?: string;
}

export function toLocalDateTimeInputValue(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

export function getLocalTimezoneOffsetLabel(localInput?: string): string {
  const ref = localInput ? new Date(localInput) : new Date();
  const validDate = Number.isNaN(ref.getTime()) ? new Date() : ref;
  const offsetMinutes = -validDate.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const absMins = Math.abs(offsetMinutes);
  const hh = String(Math.floor(absMins / 60)).padStart(2, "0");
  const mm = String(absMins % 60).padStart(2, "0");
  return `${sign}${hh}:${mm}`;
}

export function formatLocalInputToTzIso(localValue: string): string | null {
  const trimmed = localValue.trim();
  if (!trimmed) {
    return null;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  const offset = getLocalTimezoneOffsetLabel(trimmed);
  const withSeconds = trimmed.length === 16 ? `${trimmed}:00` : trimmed;
  return `${withSeconds}${offset}`;
}

export function validateWeatherForm(state: WeatherFormState): {
  errors: WeatherValidationErrors;
  payload: WeatherRouteEvaluateRequestDto | null;
} {
  const errors: WeatherValidationErrors = {};

  const start = state.startAddress.trim();
  const dest = state.destinationAddress.trim();
  if (!start) {
    errors.startAddress = "Enter a valid USA starting address or city.";
  }
  if (!dest) {
    errors.destinationAddress = "Enter a valid USA destination address or city.";
  }

  const isoDeparture = formatLocalInputToTzIso(state.departureTimeLocal);
  if (!isoDeparture) {
    errors.departureTimeLocal = "Select a valid departure date and time.";
  }

  const loadLbs = Number(state.loadWeightLbs);
  if (!state.loadWeightLbs.trim() || !Number.isFinite(loadLbs) || loadLbs < 0) {
    errors.loadWeightLbs = "Enter a valid truck load weight (0 lb or greater).";
  }

  if (![10, 25, 50].includes(state.checkpointIntervalMiles)) {
    errors.checkpointIntervalMiles = "Checkpoint interval must be 10, 25, or 50 miles.";
  }

  if (Object.keys(errors).length > 0 || !isoDeparture) {
    return { errors, payload: null };
  }

  const rawOffset = state.forecastOffsetHours ?? 0;
  const clampedOffset = Number.isFinite(rawOffset)
    ? Math.min(48, Math.max(0, Math.round(rawOffset)))
    : 0;

  return {
    errors: {},
    payload: {
      start: { address: start },
      destination: { address: dest },
      departure_time: isoDeparture,
      forecast_offset_hours: clampedOffset,
      load_weight_lbs: loadLbs,
      checkpoint_interval_miles: state.checkpointIntervalMiles,
      profile: state.profile,
      count: 3,
    },
  };
}

export function formatDuration(minutes: number): string {
  const rounded = Math.max(0, Math.round(minutes));
  const hrs = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hrs === 0) {
    return `${mins} min`;
  }
  return `${hrs} hr ${mins} min`;
}

export function getRiskColors(risk: RiskLabel): {
  badgeClass: string;
  markerFill: string;
  markerStroke: string;
} {
  switch (risk) {
    case "Low":
      return {
        badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200",
        markerFill: "#16a34a",
        markerStroke: "#ffffff",
      };
    case "Moderate":
      return {
        badgeClass: "bg-amber-100 text-amber-900 border-amber-200",
        markerFill: "#ca8a04",
        markerStroke: "#ffffff",
      };
    case "High":
      return {
        badgeClass: "bg-orange-100 text-orange-900 border-orange-300",
        markerFill: "#ea580c",
        markerStroke: "#ffffff",
      };
    case "Severe":
      return {
        badgeClass: "bg-red-100 text-red-800 border-red-300",
        markerFill: "#dc2626",
        markerStroke: "#ffffff",
      };
    case "No Travel":
      return {
        badgeClass: "bg-rose-950 text-white border-rose-900",
        markerFill: "#881337",
        markerStroke: "#fef08a",
      };
    default:
      return {
        badgeClass: "bg-slate-100 text-slate-700 border-slate-300",
        markerFill: "#475569",
        markerStroke: "#ffffff",
      };
  }
}

export function formatIsoTimestamp(isoValue: string): string {
  const d = new Date(isoValue);
  if (Number.isNaN(d.getTime())) {
    return isoValue;
  }
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatForecastOffsetLabel(hours: number): string {
  const safeHours = Number.isFinite(hours) ? Math.max(0, Math.round(hours)) : 0;
  if (safeHours === 0) {
    return "+0 hours (Departure)";
  }
  return `+${safeHours} ${safeHours === 1 ? "hour" : "hours"}`;
}

export interface CorridorHeatmapPoint {
  sequenceNumber: number;
  latitude: number;
  longitude: number;
  risk: RiskLabel;
  riskScore: number;
  outerRadius: number;
  innerRadius: number;
  color: string;
}

export interface CorridorHeatmapData {
  points: CorridorHeatmapPoint[];
  totalCheckpoints: number;
  skippedMissingCount: number;
  hasSufficientData: boolean;
}

function getHeatmapScale(risk: RiskLabel): {
  outerRadius: number;
  innerRadius: number;
  color: string;
  defaultScore: number;
} {
  switch (risk) {
    case "Low":
      return { outerRadius: 20, innerRadius: 11, color: "#16a34a", defaultScore: 1 };
    case "Moderate":
      return { outerRadius: 24, innerRadius: 13, color: "#ca8a04", defaultScore: 2 };
    case "High":
      return { outerRadius: 28, innerRadius: 15, color: "#ea580c", defaultScore: 3 };
    case "Severe":
      return { outerRadius: 32, innerRadius: 17, color: "#dc2626", defaultScore: 4 };
    case "No Travel":
      return { outerRadius: 36, innerRadius: 19, color: "#881337", defaultScore: 5 };
    default:
      return { outerRadius: 20, innerRadius: 11, color: "#475569", defaultScore: 1 };
  }
}

export function buildCorridorHeatmapData(
  route: EvaluatedRouteDto | null
): CorridorHeatmapData {
  if (!route || !Array.isArray(route.checkpoints) || route.checkpoints.length === 0) {
    return {
      points: [],
      totalCheckpoints: 0,
      skippedMissingCount: 0,
      hasSufficientData: false,
    };
  }

  const points: CorridorHeatmapPoint[] = [];
  let skippedMissingCount = 0;

  for (const cp of route.checkpoints) {
    const hasCoords = Number.isFinite(cp.latitude) && Number.isFinite(cp.longitude);
    const w = cp.weather;
    const hasCompleteWeather =
      w !== null &&
      w !== undefined &&
      w.wind_speed_mph !== null &&
      w.rain_in_per_hr !== null &&
      w.snow_in_per_hr !== null &&
      Number.isFinite(w.wind_speed_mph) &&
      Number.isFinite(w.rain_in_per_hr) &&
      Number.isFinite(w.snow_in_per_hr);

    if (!hasCoords || !hasCompleteWeather) {
      skippedMissingCount += 1;
      continue;
    }

    const risk = cp.risks.load_adjusted_risk;
    const scale = getHeatmapScale(risk);
    const score = Number.isFinite(cp.risks.load_adjusted_risk_score)
      ? cp.risks.load_adjusted_risk_score
      : scale.defaultScore;

    points.push({
      sequenceNumber: cp.sequence_number,
      latitude: cp.latitude,
      longitude: cp.longitude,
      risk,
      riskScore: score,
      outerRadius: scale.outerRadius,
      innerRadius: scale.innerRadius,
      color: scale.color,
    });
  }

  return {
    points,
    totalCheckpoints: route.checkpoints.length,
    skippedMissingCount,
    hasSufficientData: points.length > 0,
  };
}
