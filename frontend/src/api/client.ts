import type {
  ApiErrorEnvelopeDto,
  HealthResponseDto,
  WeatherRouteEvaluateRequestDto,
  WeatherRouteEvaluateResponseDto,
} from "../types/api";

const STORAGE_KEY = "spotter_api_base_url";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;
  readonly retryAfter?: string | null;

  constructor(
    message: string,
    options: {
      status: number;
      code: string;
      details?: Record<string, unknown>;
      retryAfter?: string | null;
    }
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
    this.retryAfter = options.retryAfter;
  }
}

export function getDefaultApiBaseUrl(): string {
  const envUrl = (import.meta.env.VITE_API_BASE_URL ?? "").trim();
  return envUrl.replace(/\/+$/, "");
}

export function getConfiguredApiBaseUrl(): string {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved !== null) {
      return saved.trim().replace(/\/+$/, "");
    }
  } catch {
    // Ignore storage restrictions
  }
  return getDefaultApiBaseUrl();
}

export function setConfiguredApiBaseUrl(url: string): string {
  const normalized = url.trim().replace(/\/+$/, "");
  try {
    if (normalized) {
      window.localStorage.setItem(STORAGE_KEY, normalized);
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage restrictions
  }
  return normalized;
}

export function buildApiUrl(path: string, baseUrlOverride?: string): string {
  const base =
    baseUrlOverride !== undefined
      ? baseUrlOverride.trim().replace(/\/+$/, "")
      : getConfiguredApiBaseUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

async function requestJson<T>(
  path: string,
  init: RequestInit,
  baseUrlOverride?: string
): Promise<T> {
  const url = buildApiUrl(path, baseUrlOverride);
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    const detail = err instanceof Error ? err.message : "Network request failed";
    throw new ApiClientError(
      `Unable to reach the backend API (${detail}). Verify the Django server is running.`,
      { status: 0, code: "network_error" }
    );
  }

  let parsed: unknown = null;
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const envelope = parsed as Partial<ApiErrorEnvelopeDto> | null;
    const errObj = envelope?.error;
    const message =
      errObj?.message ||
      `Request failed with HTTP ${response.status} ${response.statusText}`.trim();
    const code = errObj?.code || `http_${response.status}`;
    throw new ApiClientError(message, {
      status: response.status,
      code,
      details: errObj?.details,
      retryAfter: response.headers.get("Retry-After"),
    });
  }

  if (parsed === null) {
    throw new ApiClientError("Backend returned a non-JSON response.", {
      status: response.status,
      code: "invalid_response",
    });
  }

  return parsed as T;
}

export function checkHealth(baseUrlOverride?: string): Promise<HealthResponseDto> {
  return requestJson<HealthResponseDto>("/api/v1/health/", { method: "GET" }, baseUrlOverride);
}

export function evaluateWeatherRoutes(
  payload: WeatherRouteEvaluateRequestDto,
  baseUrlOverride?: string,
  signal?: AbortSignal
): Promise<WeatherRouteEvaluateResponseDto> {
  return requestJson<WeatherRouteEvaluateResponseDto>(
    "/api/v1/weather/routes/evaluate/",
    {
      method: "POST",
      body: JSON.stringify(payload),
      ...(signal ? { signal } : {}),
    },
    baseUrlOverride
  );
}
