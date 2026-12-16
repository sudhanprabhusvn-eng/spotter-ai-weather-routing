export interface CoordinateDto {
  latitude: number;
  longitude: number;
}

export interface GeoJsonLineStringDto {
  type: "LineString" | string;
  coordinates: [number, number][]; // [longitude, latitude]
}

export interface HealthResponseDto {
  success: boolean;
  status: string;
  service: string;
}

export interface ApiErrorEnvelopeDto {
  success: false;
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export type RiskLabel = "Low" | "Moderate" | "High" | "Severe" | "No Travel" | string;
export type CheckpointIntervalMiles = 10 | 25 | 50;
export type RoutingProfile = "driving-hgv" | "driving-car";

export interface WeatherRouteEvaluateRequestDto {
  start: { address: string };
  destination: { address: string };
  departure_time: string;
  forecast_offset_hours?: number;
  load_weight_lbs: number;
  checkpoint_interval_miles: CheckpointIntervalMiles;
  profile: RoutingProfile;
  count?: number;
}

export interface CheckpointWeatherDto {
  forecast_timestamp: string;
  wind_speed_mph: number | null;
  rain_in_per_hr: number | null;
  snow_in_per_hr: number | null;
  source_units: Record<string, string>;
  cached: boolean;
}

export interface CheckpointRiskDto {
  wind_risk: RiskLabel;
  wind_risk_score: number;
  rain_risk: RiskLabel;
  rain_risk_score: number;
  snow_risk: RiskLabel;
  snow_risk_score: number;
  base_risk: RiskLabel;
  base_risk_score: number;
  load_adjusted_risk: RiskLabel;
  load_adjusted_risk_score: number;
  load_adjustment_applied: boolean;
  no_travel: boolean;
  no_travel_reasons: string[];
  explanation: string;
}

export interface EvaluatedCheckpointDto {
  sequence_number: number;
  route_id: string;
  latitude: number;
  longitude: number;
  cumulative_distance_miles: number;
  segment_distance_miles: number;
  is_origin: boolean;
  is_destination: boolean;
  estimated_elapsed_minutes: number;
  estimated_arrival_time: string;
  estimated_arrival_utc: string;
  weather: CheckpointWeatherDto;
  risks: CheckpointRiskDto;
}

export interface RouteRiskSummaryDto {
  total_distance_miles: number;
  low_miles: number;
  moderate_miles: number;
  high_miles: number;
  severe_miles: number;
  no_travel_miles: number;
  average_risk_score: number;
  overall_risk: RiskLabel;
  overall_risk_score: number;
  no_travel: boolean;
  no_travel_reasons: string[];
  score_scale: Record<string, number>;
}

export interface EvaluatedRouteDto {
  rank: number;
  is_recommended: boolean;
  is_safe: boolean;
  travel_status: "SAFE" | "NO_TRAVEL" | string;
  route_id: string;
  summary: string;
  strategy: string;
  distance_miles: number;
  duration_minutes: number;
  geometry: GeoJsonLineStringDto;
  risk_summary: RouteRiskSummaryDto;
  checkpoints: EvaluatedCheckpointDto[];
}

export interface WeatherRouteEvaluateResponseDto {
  success: boolean;
  query: {
    origin: CoordinateDto;
    destination: CoordinateDto;
    departure_time: string;
    effective_departure_time: string;
    forecast_offset_hours: number;
    load_weight_lbs: number;
    checkpoint_interval_miles: CheckpointIntervalMiles;
    profile: RoutingProfile;
  };
  routing: {
    provider: string;
    cached: boolean;
    requested_count: number;
    returned_count: number;
    has_three_routes: boolean;
    limitations: string[];
  };
  weather_provider: string;
  recommendation: {
    safe_route_available: boolean;
    status: string;
    recommended_route_id: string | null;
    message: string;
    ranking_priority: string[];
  };
  methodology: {
    eta_method: string;
    eta_disclaimer: string;
    weather_unit_conversions: string;
    risk_score_scale: Record<string, number>;
    segment_mileage_rule: string;
    ranking_criteria: string[];
  };
  routes: EvaluatedRouteDto[];
}
