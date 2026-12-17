# Spotter AI — Weather-Aware Truck Routing

A standalone **React + Vite + Tailwind CSS + Leaflet** and **Django + Django REST Framework + PostgreSQL** web application that recommends safe commercial truck routes using live **OpenRouteService** alternative routing, **US Census / Nominatim** geocoding, **Open-Meteo** hourly forecasts (`0–48` hours), exact wind/rain/snow and truck-load weight rules, and distance-weighted corridor risk scoring.

## Live Deployment

- **Primary URL:** https://spotter-ai-weather-routing.ethiodeploy.app/
- **Active Mirror (`.xyz`):** https://spotter-ai-weather-routing.ethiodeploy.xyz/ *(active EthioDeploy mirror while `.app` DNS is temporarily unreachable)*

---

## Architecture Overview

```text
spotter Full Stack Developer/
├── config/                    # Django settings, URLs, CORS & request logging middleware, JSON error handler & secret redaction
├── apps/
│   ├── core/                  # Shared exceptions & GET /api/v1/health/ database check
│   ├── geocoding/             # GeocodeCache + US Census Batch/Single-line + Nominatim US fallback
│   ├── routing/               # AlternativeRouteCache + OpenRouteService provider (<=100 km native + fast CH/via-waypoint strategies) + 10/25/50-mi polyline checkpoints + DST-safe UTC ETAs
│   └── weather/               # WeatherForecastCache + Open-Meteo client + exact risk thresholds + load escalations + non-overlapping segment mileage + 4-tier recommendation ranking + POST /api/v1/weather/routes/evaluate/
├── frontend/                  # Vite 6 + React 18 + TypeScript + Tailwind CSS v4 + Leaflet 1.9.4 UI
│   ├── src/components/        # WeatherRouteForm, ForecastSliderBar (0–48h), WeatherRouteMap (corridor heatmap pane + routes + checkpoints), RouteComparisonPanel, CheckpointDetailsPanel
│   └── src/api/ & src/utils/  # Typed fetch client + AbortSignal + form validation & corridor heatmap extraction
└── tests/                     # Cross-app CORS, secret redaction, and health tests
```

---

## Core Requirements Implemented

1. **Three Alternative Driving Routes:** Queries OpenRouteService (`driving-hgv` / `driving-car`) using native `alternative_routes` (`<= 55 mi` straight-line) and distinct Contraction-Hierarchy/via-waypoint corridors (`ors_recommended`, `ors_shortest`, `ors_via_corridor_side_a`/`b`, `ors_avoid_tollways`) for longer corridors, surfacing honest `limitations[]` if fewer than 3 distinct routes exist.
2. **Configurable Route Checkpoints (`10`, `25`, `50` miles):** Samples geodesic points along actual GeoJSON LineString geometry while preserving origin and destination without duplicates.
3. **DST-Safe Checkpoint ETAs:** Interpolates distance-proportional elapsed time from departure using UTC arithmetic converted back into the departure timezone.
4. **Open-Meteo Forecast Matching:** Fetches hourly `wind_speed_10m`, `rain`, and `snowfall`, converts units (`km/h -> mph`, `mm -> in/hr`, `cm -> in/hr`), batches coordinates (`<= 50` per call), caches results, and handles individual missing hours cleanly.
5. **Exact Hazard Thresholds & Truck-Load Rules:**

| Risk | Score | Wind (`mph`) | Rain (`in/hr`) | Snow (`in/hr`) |
|---|---:|---|---|---|
| **Low** | `1` | `< 25` | `< 0.10` | `< 0.50` |
| **Moderate** | `2` | `25 – < 35` | `0.10 – < 0.25` | `0.50 – < 1.00` |
| **High** | `3` | `35 – < 45` | `0.25 – < 0.50` | `1.00 – < 2.00` |
| **Severe** | `4` | `45 – < 55` | `0.50 – 1.00` | `2.00 – 3.00` |
| **No Travel** | `5` | `>= 55` | `> 1.00` | `> 3.00` |

- **Load Weight Adjustments:**
  - Wind `>= 55 mph`: **`No Travel`** for all loads
  - Wind `45–54 mph` AND load `> 30,000 lb`: **`No Travel`**
  - Wind `35–44 mph` AND load `> 40,000 lb`: escalated to **`Severe`**

6. **Distance-Weighted Risk Mileage & Exact Ranking Order:**
   - Assigns non-overlapping segment mileage (`max` of adjacent checkpoint risks) into `low_miles`, `moderate_miles`, `high_miles`, `severe_miles`, and `no_travel_miles`, plus `average_risk_score` (`1..5`).
   - Ranks strictly by:
     1. Safe routes before any `No Travel` route (`No Travel` is never marked recommended/safe; returns `NO_SAFE_ROUTE_AVAILABLE` if all routes fail)
     2. Fewest `severe_miles`
     3. Fewest `high_miles`
     4. Lowest `average_risk_score`
     5. Shortest travel time (`duration_minutes`)
7. **Interactive Map, Corridor Weather Heatmap & 0–48h Forecast Slider:** Renders all routes, risk-colored checkpoint markers, a toggleable radial corridor weather heatmap in a lower Leaflet pane (`weatherHeatmapPane`, `zIndex: 350`), and a debounced `0–48` hour forecast slider (`AbortController` + stale-response guard).

---

## Setup & Startup (Windows PowerShell)

### 1. Database & Environment
Create PostgreSQL database `spotter_weather_routing`:
```sql
CREATE DATABASE spotter_weather_routing;
```
Copy `.env.example` to `.env` and configure `DJANGO_SECRET_KEY`, `DB_*` credentials, and `ORS_API_KEY`.

### 2. Backend
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
.\.venv\Scripts\python.exe manage.py makemigrations
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py runserver
```

### 3. Frontend
```powershell
cd frontend
npm install
npm run dev
```

---

## API Endpoints

- `GET /api/v1/health/` — Service & PostgreSQL connectivity probe
- `POST /api/v1/routes/alternatives/` — Up to 3 driving route alternatives
- `POST /api/v1/routes/checkpoints/` — Checkpoint sampling (`10`/`25`/`50` mi) & ETAs
- `POST /api/v1/weather/routes/evaluate/` — Complete weather evaluation, load-risk classification, mileage summaries, and ranked route recommendation
- `GET /api/v1/docs/` — Swagger UI (`GET /api/v1/schema/` for OpenAPI JSON)

---

## Testing & Verification

```powershell
.\.venv\Scripts\python.exe manage.py check
.\.venv\Scripts\pytest.exe
cd frontend
npm test
npm run build
```

---

## Production Deployment Notes

The application is prepared for production deployment using Gunicorn, WhiteNoise static asset serving, and PostgreSQL (no live cloud hosting environment is provisioned yet).

1. **Required Environment Variables (use secure placeholders, never commit `.env`):**
   - `DJANGO_DEBUG=False`
   - `DJANGO_SECRET_KEY=<generate-strong-50+-char-random-secret>`
   - `DJANGO_ALLOWED_HOSTS=<comma-separated-production-domains>`
   - Database variables: `DB_ENGINE=django.db.backends.postgresql`, `DB_NAME=<db-name>`, `DB_USER=<db-user>`, `DB_PASSWORD=<strong-db-password>`, `DB_HOST=<db-host>`, `DB_PORT=5432`
   - `ORS_API_KEY=<openrouteservice-api-key>`
   - `CORS_ALLOWED_ORIGINS=<https://your-frontend-domain>` *(required only when the React frontend and Django backend are hosted on separate origins)*
2. **HTTPS & Reverse-Proxy Configuration:**
   - `DJANGO_SECURE_SSL_REDIRECT=True` enforces HTTPS redirects when `DJANGO_DEBUG=False`, alongside secure `SESSION_COOKIE_SECURE`, `CSRF_COOKIE_SECURE`, `X_FRAME_OPTIONS="DENY"`, and `SECURE_HSTS_SECONDS=31536000`.
   - Set `DJANGO_TRUST_X_FORWARDED_PROTO=True` **only** when running behind a trusted TLS-terminating reverse proxy (e.g., Nginx, Render, Railway, Cloudflare) that strips and overwrites client-supplied `X-Forwarded-Proto` headers. Leave unset/false on untrusted direct deployments.
3. **Frontend Build, Database Migrations & Static Collection:**
   ```bash
   cd frontend
   npm ci
   npm run build
   cd ..
   python manage.py migrate
   python manage.py collectstatic --noinput
   ```
4. **Gunicorn WSGI Startup:**
   Serves `/api/v1/*` endpoints and built `frontend/dist/` assets via WhiteNoise + SPA fallback:
   ```bash
   gunicorn config.wsgi:application --bind 0.0.0.0:8000
   ```

---

## Known Limitations

- **ETA Calculation:** Uses distance-proportional interpolation (`total_duration_minutes * cumulative_miles / total_miles`), which does not model live traffic congestion, speed-limit variance, or driver rest hours.
- **Route Alternatives:** OpenRouteService caps native `alternative_routes` at 100 km straight-line corridors (~55 mi); longer routes use distinct ORS preference, avoidance, and via-corridor queries and return honest `routing.limitations[]` messages when fewer than 3 distinct routes exist.
- **Weather Sampling:** Evaluates forecast risk at discrete route checkpoints (`10`, `25`, or `50` miles); hazardous localized conditions strictly between adjacent checkpoints may not be reflected.
- **Database Engine:** Uses standard PostgreSQL (`psycopg[binary]`) rather than PostGIS (`django.contrib.gis`).
