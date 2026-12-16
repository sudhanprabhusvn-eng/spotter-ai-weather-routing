import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  CloudSun,
  Compass,
  LayoutDashboard,
  MapPin,
  Navigation,
  Search,
  Settings,
  ShieldCheck,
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
import { RecommendedRouteCard } from "./components/RecommendedRouteCard";
import { RouteComparisonPanel } from "./components/RouteComparisonPanel";
import {
  HeroTruckBackdrop,
  SidebarTruckArtwork,
  SpotterBrandLogo,
} from "./components/SpotterArtwork";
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
type NavSection = "dashboard" | "plan" | "analytics" | "forecast" | "settings";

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

  const [activeNav, setActiveNav] = useState<NavSection>("dashboard");
  const [quickSearch, setQuickSearch] = useState("");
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

  const scrollToTarget = (id: string, focusSelector?: string) => {
    const el = document.getElementById(id);
    el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    if (focusSelector) {
      const target = document.querySelector<HTMLInputElement>(focusSelector);
      target?.focus();
    }
  };

  const handleNavClick = (section: NavSection) => {
    setActiveNav(section);
    if (section === "dashboard") {
      window.scrollTo?.({ top: 0, behavior: "smooth" });
    } else if (section === "plan") {
      scrollToTarget("spotter-route-planning", "#weather-start-address");
    } else if (section === "analytics") {
      scrollToTarget("spotter-analytics-section");
    } else if (section === "forecast") {
      scrollToTarget("spotter-forecast-section");
    } else if (section === "settings") {
      setShowApiSettings((prev) => !prev);
    }
  };

  const handleQuickSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickSearch.trim();
    if (!cleaned) {
      scrollToTarget("spotter-route-planning", "#weather-start-address");
      return;
    }
    if (cleaned.includes("->") || cleaned.includes("→")) {
      const [start, dest] = cleaned.split(/->|→/, 2).map((s) => s.trim());
      handleFormChange({
        ...(start ? { startAddress: start } : {}),
        ...(dest ? { destinationAddress: dest } : {}),
      });
    } else if (!form.startAddress.trim()) {
      handleFormChange({ startAddress: cleaned });
    } else {
      handleFormChange({ destinationAddress: cleaned });
    }
    scrollToTarget("spotter-route-planning", "#weather-start-address");
  };

  const selectedRoute =
    result?.routes.find((r) => r.route_id === selectedRouteId) ??
    result?.routes[0] ??
    null;

  return (
    <div className="dashboard-shell">
      {/* Dark Forest Left Navigation Rail */}
      <aside className="left-rail" aria-label="Primary navigation">
        <div>
          <div className="rail-brand">
            <SpotterBrandLogo />
            <div>
              <h2 className="rail-brand-title">Spotter AI</h2>
              <p className="rail-brand-sub">Smarter Routes. Safer Journeys</p>
            </div>
          </div>

          <nav className="rail-nav">
            <button
              type="button"
              onClick={() => handleNavClick("dashboard")}
              className={`rail-nav-btn ${activeNav === "dashboard" ? "is-active" : ""}`}
            >
              <LayoutDashboard size={16} /> Dashboard
            </button>
            <button
              type="button"
              onClick={() => handleNavClick("plan")}
              className={`rail-nav-btn ${activeNav === "plan" ? "is-active" : ""}`}
            >
              <MapPin size={16} /> Plan Route
            </button>
            <button
              type="button"
              onClick={() => handleNavClick("analytics")}
              className={`rail-nav-btn ${activeNav === "analytics" ? "is-active" : ""}`}
            >
              <BarChart3 size={16} /> Analytics
            </button>
            <button
              type="button"
              onClick={() => handleNavClick("forecast")}
              className={`rail-nav-btn ${activeNav === "forecast" ? "is-active" : ""}`}
            >
              <CloudSun size={16} /> Weather Forecast
            </button>
            <button
              type="button"
              onClick={() => handleNavClick("settings")}
              className={`rail-nav-btn ${activeNav === "settings" ? "is-active" : ""}`}
            >
              <Settings size={16} /> Settings
            </button>
          </nav>
        </div>

        <div className="rail-promo-card" aria-hidden="true">
          <SidebarTruckArtwork />
          <div className="rail-promo-caption">
            <div className="text-xs font-bold leading-tight text-white">Drive Safer</div>
            <div className="text-[10px] text-emerald-200/90 mt-0.5">
              With Weather Intelligence
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="main-workspace">
        <header className="top-header">
          <form className="search-bar-form" onSubmit={handleQuickSearchSubmit}>
            <Search size={15} className="text-slate-400 shrink-0" />
            <input
              type="text"
              placeholder="Search locations (e.g., Boston, MA -> Portland, ME)..."
              value={quickSearch}
              onChange={(e) => setQuickSearch(e.target.value)}
              aria-label="Quick search US locations"
            />
          </form>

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
              className="btn btn-secondary"
              onClick={() => setShowApiSettings((prev) => !prev)}
              aria-expanded={showApiSettings}
            >
              <Settings size={14} /> API Settings
            </button>

            <div className="operator-avatar" title="Spotter Dispatch Operator" aria-hidden="true">
              S
            </div>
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

        <main className="content-stack">
          {/* Hero Banner */}
          <section className="hero-banner" aria-label="Spotter weather routing overview">
            <HeroTruckBackdrop />

            <div className="hero-left">
              <h1 className="hero-title">Weather-Aware Truck Routing</h1>
              <p className="hero-subtitle">Plan smarter. Drive safer.</p>
              <button
                type="button"
                className="hero-cta"
                onClick={() => scrollToTarget("spotter-route-planning", "#weather-start-address")}
              >
                Plan a New Route <ArrowRight size={15} />
              </button>
            </div>

            <div className="hero-badges">
              <div className="hero-glass-pill">
                <div className="hero-glass-icon">
                  <ShieldCheck size={17} />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-900">Safer Routes</div>
                  <div className="text-[11px] text-slate-600">Weather Intelligence</div>
                </div>
              </div>
              <div className="hero-glass-pill">
                <div className="hero-glass-icon">
                  <CloudSun size={17} />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-900">Real-Time Weather</div>
                  <div className="text-[11px] text-slate-600">0–48h Horizon</div>
                </div>
              </div>
              <div className="hero-glass-pill is-wide">
                <div className="hero-glass-icon">
                  <Navigation size={17} />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-900">Optimized Truck Corridors</div>
                  <div className="text-[11px] text-slate-600">
                    Based on Risk & HGV Load Weight Analysis
                  </div>
                </div>
              </div>
            </div>
          </section>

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

          {/* Primary 3-Column Row: Route Planning | Route Overview Map | Recommended Route */}
          <div className="primary-trio-grid">
            <WeatherRouteForm
              form={form}
              errors={validationErrors}
              isLoading={isLoading}
              onChange={handleFormChange}
              onSwapAddresses={handleSwapAddresses}
              onSubmit={() => void handleEvaluate()}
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

            <RecommendedRouteCard
              result={result}
              onViewDetails={() => scrollToTarget("spotter-checkpoint-section")}
            />
          </div>

          {/* Bottom 4-Card Telemetry & Forecast Timeline Row */}
          <div id="spotter-analytics-section" className="bottom-quad-grid">
            <CorridorAnalyticsPanel
              result={result}
              selectedRoute={selectedRoute}
              selectedCheckpointSeq={selectedCheckpointSeq}
              onSelectCheckpoint={setSelectedCheckpointSeq}
              onViewAllRoutes={() => scrollToTarget("spotter-comparison-section")}
            />

            <ForecastSliderBar
              offsetHours={form.forecastOffsetHours ?? 0}
              requestedDepartureTime={result?.query.departure_time ?? null}
              effectiveDepartureTime={result?.query.effective_departure_time ?? null}
              selectedRoute={selectedRoute}
              hasEvaluatedRoutes={result !== null}
              isLoading={isLoading}
              onOffsetChange={handleForecastOffsetChange}
              onReset={handleResetForecastOffset}
              onSelectCheckpoint={setSelectedCheckpointSeq}
            />
          </div>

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

          {/* Detailed Route Comparison Cards & Checkpoint Telemetry Table */}
          {result && (
            <div id="spotter-comparison-section">
              <RouteComparisonPanel
                result={result}
                selectedRouteId={selectedRoute?.route_id ?? null}
                onSelectRoute={handleSelectRoute}
              />
            </div>
          )}

          {selectedRoute && (
            <div id="spotter-checkpoint-section">
              <CheckpointDetailsPanel
                route={selectedRoute}
                selectedCheckpointSeq={selectedCheckpointSeq}
                etaDisclaimer={result?.methodology.eta_disclaimer}
                onSelectCheckpoint={setSelectedCheckpointSeq}
              />
            </div>
          )}
        </main>

        <footer className="dashboard-footer">
          <div className="inline-flex items-center gap-2 font-semibold text-white">
            <Compass size={15} className="text-lime-400" /> Spotter AI
          </div>
          <span className="text-emerald-200/80">Smarter Logistics. Safer Roads.</span>
          <div className="flex items-center gap-4">
            <a
              href="https://github.com/sudhanprabhusvn-eng/spotter-ai-weather-routing"
              target="_blank"
              rel="noreferrer"
              className="footer-link"
            >
              GitHub
            </a>
            <a href="/api/v1/docs/" target="_blank" rel="noreferrer" className="footer-link">
              Documentation
            </a>
            <a
              href="/api/v1/health/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-900/90 border border-emerald-600/40 px-2.5 py-0.5 text-[11px] font-semibold text-lime-200 no-underline"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-lime-400" /> Live
            </a>
          </div>
        </footer>
      </div>
    </div>
  );
}

export default App;
