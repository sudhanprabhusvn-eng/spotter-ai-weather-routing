import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Settings,
  WifiOff,
} from "lucide-react";
import {
  ApiClientError,
  checkHealth,
  evaluateWeatherRoutes,
  getConfiguredApiBaseUrl,
  getDefaultApiBaseUrl,
  setConfiguredApiBaseUrl,
} from "./api/client";
import { CheckpointDetailsPanel } from "./components/CheckpointDetailsPanel";
import { CorridorAnalyticsPanel } from "./components/CorridorAnalyticsPanel";
import { ForecastSliderBar } from "./components/ForecastSliderBar";
import { RouteComparisonPanel } from "./components/RouteComparisonPanel";
import { WeatherRouteForm } from "./components/WeatherRouteForm";
import { WeatherRouteMap } from "./components/WeatherRouteMap";
import type {
  WeatherRouteEvaluateRequestDto,
  WeatherRouteEvaluateResponseDto,
} from "./types/api";
import {
  toLocalDateTimeInputValue,
  validateWeatherForm,
  type WeatherFormState,
  type WeatherValidationErrors,
} from "./utils/weather";

type HealthState = "checking" | "healthy" | "unhealthy";
const SLIDER_DEBOUNCE_MS = 250;

const createInitialWeatherForm = (): WeatherFormState => ({
  startAddress: "",
  destinationAddress: "",
  departureTimeLocal: toLocalDateTimeInputValue(),
  loadWeightLbs: "40000",
  checkpointIntervalMiles: 25,
  profile: "driving-hgv",
  forecastOffsetHours: 0,
});

export function App() {
  const [form, setForm] = useState<WeatherFormState>(createInitialWeatherForm);
  const [validationErrors, setValidationErrors] = useState<WeatherValidationErrors>({});
  const [isLoading, setIsLoading] = useState(false);
  const [apiError, setApiError] = useState<ApiClientError | null>(null);
  const [result, setResult] = useState<WeatherRouteEvaluateResponseDto | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [selectedCheckpointSeq, setSelectedCheckpointSeq] = useState<number | null>(null);

  const [healthState, setHealthState] = useState<HealthState>("checking");
  const [showApiSettings, setShowApiSettings] = useState(false);
  const [apiBaseUrlInput, setApiBaseUrlInput] = useState(() => getConfiguredApiBaseUrl());

  const routesRef = useRef(result?.routes ?? []);
  const selectedRouteIdRef = useRef<string | null>(selectedRouteId);
  const selectedCheckpointSeqRef = useRef<number | null>(selectedCheckpointSeq);
  const isLoadingRef = useRef(isLoading);
  const lastEvaluatedPayloadRef = useRef<WeatherRouteEvaluateRequestDto | null>(null);
  const activeRequestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const inFlightPayloadKeyRef = useRef<string | null>(null);

  const refreshHealth = useCallback(async (baseOverride?: string) => {
    setHealthState("checking");
    try {
      const res = await checkHealth(baseOverride);
      setHealthState(res.success && res.status === "healthy" ? "healthy" : "unhealthy");
    } catch {
      setHealthState("unhealthy");
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
  }, [refreshHealth]);

  useEffect(() => {
    routesRef.current = result?.routes ?? [];
  }, [result]);

  useEffect(() => {
    selectedRouteIdRef.current = selectedRouteId;
    selectedCheckpointSeqRef.current = selectedCheckpointSeq;
  }, [selectedRouteId, selectedCheckpointSeq]);

  useEffect(() => {
    isLoadingRef.current = isLoading;
  }, [isLoading]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const clearPendingSliderDebounce = () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  };

  const runEvaluation = useCallback(
    async (
      payload: WeatherRouteEvaluateRequestDto,
      options: { preserveSelection: boolean }
    ) => {
      const payloadKey = JSON.stringify(payload);
      if (inFlightPayloadKeyRef.current === payloadKey) {
        return;
      }

      clearPendingSliderDebounce();
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const reqId = ++activeRequestIdRef.current;
      inFlightPayloadKeyRef.current = payloadKey;
      isLoadingRef.current = true;
      setApiError(null);
      setIsLoading(true);

      try {
        const response = await evaluateWeatherRoutes(payload, undefined, controller.signal);
        if (reqId !== activeRequestIdRef.current || controller.signal.aborted) {
          return;
        }

        lastEvaluatedPayloadRef.current = payload;
        setResult(response);

        const prevRouteId = selectedRouteIdRef.current;
        const prevCpSeq = selectedCheckpointSeqRef.current;

        const chosenRoute =
          options.preserveSelection && prevRouteId
            ? response.routes.find((r) => r.route_id === prevRouteId) ??
              response.routes[0] ??
              null
            : response.routes[0] ?? null;

        setSelectedRouteId(chosenRoute?.route_id ?? null);

        if (chosenRoute && chosenRoute.checkpoints.length > 0) {
          const preservedCp =
            options.preserveSelection && prevCpSeq !== null
              ? chosenRoute.checkpoints.find((cp) => cp.sequence_number === prevCpSeq)
              : undefined;
          setSelectedCheckpointSeq(
            preservedCp?.sequence_number ?? chosenRoute.checkpoints[0].sequence_number
          );
        } else {
          setSelectedCheckpointSeq(null);
        }
      } catch (err) {
        if (reqId !== activeRequestIdRef.current || controller.signal.aborted) {
          return;
        }
        setApiError(
          err instanceof ApiClientError
            ? err
            : new ApiClientError("Unexpected error while evaluating weather routes.", {
                status: 0,
                code: "unknown_error",
              })
        );
      } finally {
        if (reqId === activeRequestIdRef.current) {
          inFlightPayloadKeyRef.current = null;
          isLoadingRef.current = false;
          setIsLoading(false);
        }
      }
    },
    []
  );

  const handleFormChange = (patch: Partial<WeatherFormState>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    const cleared: WeatherValidationErrors = { ...validationErrors };
    for (const key of Object.keys(patch) as (keyof WeatherValidationErrors)[]) {
      delete cleared[key];
    }
    setValidationErrors(cleared);
  };

  const handleSwapAddresses = () => {
    setForm((prev) => ({
      ...prev,
      startAddress: prev.destinationAddress,
      destinationAddress: prev.startAddress,
    }));
    setValidationErrors({});
  };

  const handleEvaluate = async () => {
    if (isLoadingRef.current) {
      return;
    }
    const { errors, payload } = validateWeatherForm(form);
    if (!payload) {
      setValidationErrors(errors);
      return;
    }
    await runEvaluation(payload, { preserveSelection: false });
  };

  const handleForecastOffsetChange = useCallback(
    (nextHours: number) => {
      const clamped = Math.min(48, Math.max(0, Math.round(nextHours)));
      setForm((prev) => ({ ...prev, forecastOffsetHours: clamped }));

      const basePayload = lastEvaluatedPayloadRef.current;
      if (!basePayload) {
        return;
      }
      if (result?.query.forecast_offset_hours === clamped && !apiError && !isLoadingRef.current) {
        clearPendingSliderDebounce();
        return;
      }

      clearPendingSliderDebounce();
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void runEvaluation(
          {
            ...basePayload,
            forecast_offset_hours: clamped,
          },
          { preserveSelection: true }
        );
      }, SLIDER_DEBOUNCE_MS);
    },
    [apiError, result, runEvaluation]
  );

  const handleResetForecastOffset = useCallback(() => {
    if (isLoadingRef.current) {
      return;
    }
    clearPendingSliderDebounce();
    setForm((prev) => ({ ...prev, forecastOffsetHours: 0 }));

    const basePayload = lastEvaluatedPayloadRef.current;
    if (!basePayload) {
      return;
    }
    if (result?.query.forecast_offset_hours === 0 && !apiError) {
      return;
    }

    void runEvaluation(
      {
        ...basePayload,
        forecast_offset_hours: 0,
      },
      { preserveSelection: true }
    );
  }, [apiError, result, runEvaluation]);

  const handleSelectRoute = useCallback((routeId: string) => {
    setSelectedRouteId(routeId);
    const chosen = routesRef.current.find((r) => r.route_id === routeId) ?? null;
    setSelectedCheckpointSeq(chosen?.checkpoints[0]?.sequence_number ?? null);
  }, []);

  const handleSaveApiBaseUrl = () => {
    const saved = setConfiguredApiBaseUrl(apiBaseUrlInput);
    setApiBaseUrlInput(saved);
    void refreshHealth(saved);
  };

  const handleResetApiBaseUrl = () => {
    const fallback = getDefaultApiBaseUrl();
    setConfiguredApiBaseUrl("");
    setApiBaseUrlInput(fallback);
    void refreshHealth(fallback);
  };

  const selectedRoute =
    result?.routes.find((r) => r.route_id === selectedRouteId) ??
    result?.routes[0] ??
    null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path
                d="M4 17l6-8.5 4.5 5 5.5-6"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="20" cy="7.5" r="2.2" fill="currentColor" />
            </svg>
          </div>
          <div className="brand-copy">
            <h1>Spotter Weather-Aware Truck Routing</h1>
            <p>
              Open-Meteo checkpoint forecasts · Load-adjusted safety ranking · Alternative corridors
            </p>
          </div>
        </div>

        <div className="topbar-controls">
          <button
            type="button"
            className={`health-pill ${healthState}`}
            onClick={() => void refreshHealth()}
            title="Click to re-check backend API health"
          >
            {healthState === "healthy" && (
              <>
                <span className="health-dot" aria-hidden="true" />
                <CheckCircle2 size={14} />
              </>
            )}
            {healthState === "unhealthy" && <WifiOff size={14} />}
            {healthState === "healthy"
              ? "API Connected"
              : healthState === "checking"
                ? "Checking API..."
                : "API Unreachable"}
          </button>

          <button
            type="button"
            className="topbar-settings-btn"
            onClick={() => setShowApiSettings((prev) => !prev)}
            aria-expanded={showApiSettings}
          >
            <Settings size={14} /> API Settings
          </button>
        </div>
      </header>

      {showApiSettings && (
        <div className="settings-bar">
          <label>
            Backend API Base URL (blank uses Vite proxy / same-origin `/api/v1`)
            <input
              type="text"
              placeholder="http://127.0.0.1:8000"
              value={apiBaseUrlInput}
              onChange={(e) => setApiBaseUrlInput(e.target.value)}
            />
          </label>
          <button type="button" className="btn btn-primary" onClick={handleSaveApiBaseUrl}>
            Apply & Test Health
          </button>
          <button type="button" className="btn btn-secondary" onClick={handleResetApiBaseUrl}>
            Reset Default
          </button>
          <p className="settings-hint">
            Default env: {getDefaultApiBaseUrl() || "(same-origin proxy)"}
          </p>
        </div>
      )}

      <main className="workspace-grid">
        <WeatherRouteForm
          form={form}
          errors={validationErrors}
          isLoading={isLoading}
          onChange={handleFormChange}
          onSwapAddresses={handleSwapAddresses}
          onSubmit={() => void handleEvaluate()}
        />

        <div className="main-stage">
          {apiError && (
            <div className="alert alert-error" role="alert">
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: "2px" }} />
              <div>
                <strong>
                  {apiError.status > 0 ? `API Error (${apiError.status})` : "Connection Error"}:
                </strong>{" "}
                {apiError.message}
                {apiError.retryAfter && <span> (Retry after {apiError.retryAfter}s)</span>}
                <div>
                  <span className="error-code">{apiError.code}</span>
                </div>
              </div>
            </div>
          )}

          <ForecastSliderBar
            offsetHours={form.forecastOffsetHours ?? 0}
            requestedDepartureTime={result?.query.departure_time ?? null}
            effectiveDepartureTime={result?.query.effective_departure_time ?? null}
            hasEvaluatedRoutes={result !== null}
            isLoading={isLoading}
            onOffsetChange={handleForecastOffsetChange}
            onReset={handleResetForecastOffset}
          />

          <WeatherRouteMap
            origin={result?.query.origin ?? null}
            destination={result?.query.destination ?? null}
            routes={result?.routes ?? []}
            selectedRouteId={selectedRoute?.route_id ?? null}
            selectedCheckpointSeq={selectedCheckpointSeq}
            isLoading={isLoading}
            onSelectRoute={handleSelectRoute}
            onSelectCheckpoint={setSelectedCheckpointSeq}
            onSelectPreset={(startAddress, destinationAddress) => {
              handleFormChange({ startAddress, destinationAddress });
            }}
          />

          {!result && !isLoading && (
            <section className="card spotter-animate-in" aria-label="Spotter safety threshold reference">
              <div className="card-title">
                <span>Active Fleet Safety & Risk Matrix</span>
                <span className="mono text-[11px] font-medium text-slate-500">
                  4-Level Priority: Safe → Severe mi → High mi → Avg Risk → Time
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                <div className="kpi-tile">
                  <div className="kpi-label">Wind Thresholds</div>
                  <div className="kpi-value mono text-sm">25 · 35 · 45 · 55 mph</div>
                  <div className="kpi-sub">Mod / High / Severe / No Travel</div>
                </div>
                <div className="kpi-tile">
                  <div className="kpi-label">Rain Intensity</div>
                  <div className="kpi-value mono text-sm">0.10 · 0.25 · 0.50 · &gt;1.0</div>
                  <div className="kpi-sub">Inches/hr Open-Meteo hourly rate</div>
                </div>
                <div className="kpi-tile">
                  <div className="kpi-label">Snowfall Rate</div>
                  <div className="kpi-value mono text-sm">0.5 · 1.0 · 2.0 · &gt;3.0</div>
                  <div className="kpi-sub">Inches/hr along corridor checkpoints</div>
                </div>
                <div className="kpi-tile">
                  <div className="kpi-label">HGV Load Escalation</div>
                  <div className="kpi-value mono text-sm">&gt;30k · &gt;40k lb</div>
                  <div className="kpi-sub">45–54 mph→No Travel · 35–44 mph→Severe</div>
                </div>
              </div>
            </section>
          )}

          {isLoading && !result && (
            <section className="card" aria-label="Loading route evaluation">
              <div className="flex items-center justify-between mb-3">
                <div className="skeleton-line h-4 w-56" />
                <div className="skeleton-line h-3.5 w-36" />
              </div>
              <div className="grid grid-cols-1 gap-2.5">
                <div className="skeleton-line h-20 w-full" />
                <div className="skeleton-line h-20 w-full" />
              </div>
            </section>
          )}

          {result && (
            <RouteComparisonPanel
              result={result}
              selectedRouteId={selectedRoute?.route_id ?? null}
              onSelectRoute={handleSelectRoute}
            />
          )}

          {result && selectedRoute && (
            <CorridorAnalyticsPanel
              result={result}
              selectedRoute={selectedRoute}
              selectedCheckpointSeq={selectedCheckpointSeq}
              onSelectCheckpoint={setSelectedCheckpointSeq}
            />
          )}

          {selectedRoute && (
            <CheckpointDetailsPanel
              route={selectedRoute}
              selectedCheckpointSeq={selectedCheckpointSeq}
              etaDisclaimer={result?.methodology.eta_disclaimer}
              onSelectCheckpoint={setSelectedCheckpointSeq}
            />
          )}
        </div>
      </main>
    </div>
  );
}

export default App;
