# 🌱 Open ESG Reporting App

A comprehensive **Environmental, Social, and Governance (ESG)** reporting platform for tracking, calculating, and reporting greenhouse gas (GHG) emissions following **GHG Protocol**, **EU CBAM**, and regional ESG standards. Features external data integration via **REST API**, **SSH/SFTP**, and **manual file upload**.

[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![Docker](https://img.shields.io/badge/Docker-Ready-blue.svg)](https://www.docker.com/)
[![Node.js](https://img.shields.io/badge/Node.js-26+-green.svg)](https://nodejs.org/)
[![Tests](https://img.shields.io/badge/Tests-1289_unit_%2B_161_live_API_%2B_117_e2e-brightgreen.svg)](#-testing)

---

## ✨ Features

- **📊 Complete GHG Protocol Coverage**
  - **Scope 1**: Stationary combustion, Mobile combustion, Process emissions, Fugitive emissions
  - **Scope 2**: Purchased electricity, Steam, Heating, Cooling (4 categories)
  - **Scope 3**: All 14 categories as per GHG Protocol
- **🧮 Built-in Calculator** - Tier 1/2/3 calculation methods with formula display
- **📈 Analytics Dashboard** - Real-time trends, benchmarks, AI-powered insights with dynamic API data
- **📑 Multi-Standard Compliance** - EU CBAM, UK CBAM, China Carbon Market, K-ESG, MAFF ESG, Thai ESG
- **🌫️ Thailand Clean Air Act (PM2.5 & PM10)** - Process dust estimation via US EPA AP-42 / EMEP-EEA factors, abatement control efficiencies (Cyclone, Wet Scrubber, ESP, Baghouse), stack CEMS mass conversion, ambient average monitoring/CSV import, and Thailand PCD/DIW/WHO compliance tracking (PRTR-ready)
- **🎯 ESG Goals & Targets** - SBTi/Paris-aligned goal tracking with progress visualization
- **🔐 Role-Based Access** - Owner, Director, Editor, Viewer, Auditor roles
- **📤 Import/Export** - CSV, JSON, Excel, PDF support with file parsing
- **🔌 External Data Integration** - REST API, SSH/SFTP, and manual file upload with scheduled sync
- **🔍 Vector Search** - AI-powered document similarity (pgvector)
- **✍️ Digital Signatures** - Report approval workflow with cryptographic signatures
- **🤖 Agent / LLM** - In-app chat, project trend and data-quality analysis, and custom narrative reports via OpenAI, Azure OpenAI, Ollama, LM Studio, or a custom OpenAI-compatible endpoint. Full MCP transport remains TBD.

---

## 🚀 Quick Start

### Prerequisites

- [Docker Desktop](https://www.docker.com/products/docker-desktop/)

### Run with Docker

```bash
# Clone repository
git clone https://github.com/chiraleo2000/Open-ESG-Reporting-app.git
cd Open-ESG-Reporting-app

# Start all services (database auto-seeds on first run)
docker compose up -d

# Wait for services to be ready (check health)
docker compose ps

# Open application
# Frontend: http://localhost:2048
# API: http://localhost:2047/api/v1
```

### Development Setup

```bash
# Install dependencies
cd backend && npm install && cd ..
cd frontend && npm install && cd ..

# Start PostgreSQL and Redis with Docker
docker compose -f docker-compose.dev.yml up -d

# Run backend (terminal 1)
cd backend && npm run dev

# Run frontend (terminal 2)
cd frontend && npm run dev

# Run tests
cd backend && npm test
cd frontend && npm test
```

### Demo Accounts

| Email | Password | Role |
|-------|----------|------|
| <admin@esgdemo.com> | Demo@123 | Full admin access |
| <director@esgdemo.com> | Demo@123 | Sustainability Director |
| <editor@esgdemo.com> | Demo@123 | Project Editor |
| <viewer@esgdemo.com> | Demo@123 | Read-only access |
| <auditor@esgdemo.com> | Demo@123 | External Auditor |

**Sugar Factory Demo** (50 tons/year white sugar, export to China):

| Email | Password | Role |
|-------|----------|------|
| <manager@thaisugar.co.th> | Demo@123 | Factory Owner |
| <env@thaisugar.co.th> | Demo@123 | Environmental Editor |
| <auditor@thaiaudit.co.th> | Demo@123 | External Auditor |

**Note:** Demo accounts come with 3 sample projects, 30+ activities covering all scopes, and comprehensive emission factors. The sugar factory demo includes 16 activities across all 3 scopes with 219.3 tCO2e total emissions and 5 ESG goals.

---

## 📁 Project Structure

```
esg-reporting-app/
├── backend/                 # Node.js Express API
│   ├── src/
│   │   ├── controllers/    # Request handlers
│   │   ├── routes/         # API endpoints
│   │   ├── services/       # Business logic
│   │   ├── integrations/   # External data connectors (REST, SSH, File)
│   │   ├── db/             # Database seed
│   │   └── config/         # Configuration
│   └── Dockerfile
│
├── frontend/               # React + Vite + Tailwind
│   ├── src/
│   │   ├── pages/          # Application pages
│   │   ├── components/     # UI components
│   │   └── lib/            # API client
│   └── Dockerfile
│
├── database/               # PostgreSQL schema, migrations, and DB scripts
├── k8s/                    # Kubernetes manifests
├── security/               # OWASP ZAP & SonarQube scan scripts
├── docs/                   # Documentation
│
├── docker-compose.yml      # Production setup
└── docker-compose.dev.yml  # Development (DB only)
```

---

## 🧪 Testing

Scan / verification date: **2026-12-24**.

| Suite | Result |
|-------|--------|
| Backend unit (Jest) | 50/50 suites, **1094/1094** passed |
| Frontend (Vitest) | **195/195** passed |
| Live API Jest (`tests/e2e`) | 6/6 suites, **161/161** passed |
| Playwright UI | **117/117** passed (112 desktop + 5 mobile) |

Playwright refreshes the UX/UI screenshot tour in [test-reports/screenshots/](test-reports/screenshots/) (desktop + mobile: login, dashboard, projects, activities, reports, goals, security, settings, admin). A live walkthrough of the same flows was also exercised after the suite.

Live API tests ran on 2026-12-24 against `http://localhost:2047` (`cd tests/e2e && npm test`).

### Quick Test Commands

```bash
# Dependency audit (repeat in root, backend, frontend, tests/e2e)
npm audit

# Backend tests with coverage, typecheck, lint
cd backend && npm test
cd backend && npm run typecheck && npm run lint

# Frontend tests with coverage, lint, production build
cd frontend && npm run test:coverage
cd frontend && npm run lint && npm run build

# Live API tests (backend must be reachable at http://localhost:2047; frontend at :2048 for the proxy upload check)
# PowerShell: $env:BACKEND_URL = "http://localhost:2047"; cd tests/e2e; npm test
cd tests/e2e && npm test

# Playwright UI tests. Start Postgres/Redis first (`docker compose up -d postgres redis`).
# Local `npm run dev` servers are enough; Playwright reuses http://localhost:2047 and :2048.
# Repeated logins can hit AUTH_RATE_LIMIT_MAX (default 20 / 15 min). For a full UI run only:
#   set RATE_LIMIT_MAX / AUTH_RATE_LIMIT_MAX / MFA_RATE_LIMIT_MAX high, or use
#   docker compose -f docker-compose.yml -f docker-compose.test.yml up -d --build
# Restore the default rate-limited stack afterwards. Never leave the test override running.
npx playwright install chromium    # first run, or after a Playwright upgrade
npm run test:e2e                   # desktop + mobile; refreshes test-reports/screenshots
```

### Coverage Summary

| Package | Statements | Branches | Functions | Lines |
|---------|-----------:|---------:|----------:|------:|
| **Backend** (Jest) | 83.37% | 69.55% | 82.29% | 83.90% |
| **Frontend** (Vitest) | 63.54% | 55.13% | 51.77% | 66.39% |

Frontend page coverage is modest: many screens are exercised by Playwright, while Vitest statement coverage remains in the mid-60% range.

### Security hardening (current release)

- Report signing requires an auditor-or-higher role *and* membership of the report's project; batch/report/file/data-source routes check project membership.
- Changing a password revokes every other refresh-token session; MFA/refresh tokens are rejected as access tokens.
- Session restore re-checks `/auth/me`; protected routes require both the authenticated flag and a stored access token.
- MFA setup only renders `otpauth://` links; other URL schemes are dropped.
- API path segments are encoded before they are interpolated into request URLs.
- Admin LLM / data-source test-connections and the embeddings-cache cleanup (owner only) are validated and authorised server side; REST connectors refuse cloud metadata-service addresses (private/loopback hosts remain allowed by design for on-prem connectors).
- Rate limits are on by default (only `docker-compose.test.yml` or explicit test env vars relax them).
- PostgreSQL (5434) and Redis (6379) are published on `127.0.0.1` only.
- `k8s/secrets.yaml` is git-ignored; use `k8s/secrets.example.yaml` as a template. **Any credentials that previously lived in git history must be treated as compromised and rotated.**
- Dependencies: `npm audit` on 2026-12-24 reported 0 vulnerabilities in the app root, backend, frontend and `tests/e2e` packages.

### Residual risks

- Access and refresh tokens are stored in browser `localStorage` (`esg-app-storage`). XSS would expose them; keep the CSP tight and treat token theft as a residual SPA risk.
- Private and loopback outbound URLs stay allowed so on-prem REST/SFTP connectors can reach internal hosts.
- Frontend unit coverage of pages is modest compared with backend coverage.

> See [DEVELOPER-SETUP.md](docs/DEVELOPER-SETUP.md) and [security/README.md](security/README.md) for setup, audit, and scan instructions.

---

## 🤖 Agent / LLM integration

Status: **implemented** for chat, project-scoped trends/analysis, and custom narrative reports. Admin LLM settings select OpenAI, Azure OpenAI, Ollama, or a custom OpenAI-compatible endpoint (LM Studio uses `custom`). If no provider is configured or the provider is down, project analysis still returns a labeled **non-LLM** summary from calculated data. GHG totals, signatures, and report approval stay deterministic.

Capabilities:

- **Chat** grounded in the selected project's calculated activities and totals
- **Trend analysis** over time, scopes, and categories
- **Data analysis** for missing factors, outliers, and data-quality gaps
- **Custom narrative reports** with tone, language, wording, and markdown/text/JSON/CSV/PDF/Excel output
- **Connections**: hosted APIs, Ollama, LM Studio, OpenCode-compatible gateways, and other custom OpenAI-compatible servers
- **Read-only tools** at `/api/v1/agent/tools`; full MCP transport remains TBD

Probe a local or custom provider before saving it in Admin → AI model:

```powershell
.\scripts\llm\probe-providers.ps1
.\scripts\llm\probe-providers.ps1 -Provider ollama
.\scripts\llm\probe-providers.ps1 -Provider lmstudio
```

Full plan, security rules, API sketch, and implementation checklist: [docs/AGENT-LLM-INTEGRATION.md](docs/AGENT-LLM-INTEGRATION.md). Probe scripts: [scripts/llm/README.md](scripts/llm/README.md).

---

## 🛠️ Technology Stack

| Layer | Technology |
|-------|------------|
| **Frontend** | React 19, TypeScript 6, Vite 8, Tailwind CSS 4 |
| **Backend** | Node.js 26, Express 5, TypeScript 6 |
| **Database** | PostgreSQL 19 (19.0) + pgvector |
| **Cache** | Redis 8 |
| **Container** | Docker, Docker Compose |

---

## 📡 Services & Ports

| Service | Port | URL |
|---------|------|-----|
| Frontend | 2048 | <http://localhost:2048> |
| Backend API | 2047 | <http://localhost:2047/api/v1> |
| PostgreSQL | 5434 | 127.0.0.1:5434 (loopback only) |
| Redis | 6379 | 127.0.0.1:6379 (loopback only) |

---

## 📖 Documentation

| Document | Description |
|----------|-------------|
| [User Guide](docs/USER-GUIDE.md) | Complete feature documentation |
| [API Reference](docs/API-REFERENCE.md) | REST API endpoints |
| [GHG Calculations](docs/GHG-CALCULATIONS.md) | Emission calculation methods |
| [Standards](docs/STANDARDS-COMPLIANCE.md) | Compliance requirements |
| [Developer Setup](docs/DEVELOPER-SETUP.md) | Development environment |
| [Agent / LLM integration](docs/AGENT-LLM-INTEGRATION.md) | Chat, trends, analysis, custom narrative reports, providers; MCP remaining TBD |

---

## 🔧 Common Commands

```bash
# Start services
docker compose up -d

# View logs
docker compose logs -f

# Rebuild after changes
docker compose up -d --build

# Stop services
docker compose down

# Reset database (removes all data)
docker compose down -v
docker compose up -d

# Backup / restore / upgrade PostgreSQL Docker volume (retaining data)
# Windows (PowerShell):
./database/scripts/backup-postgres.ps1
./database/scripts/upgrade-postgres.ps1            # upgrades docker-compose.yml PG volume to 19.0
./database/scripts/upgrade-postgres.ps1 -ComposeFile docker-compose.dev.yml

# Linux / macOS:
./database/scripts/backup-postgres.sh
./database/scripts/upgrade-postgres.sh
```

---

## Changelog

### Unreleased (2026-12-24)

- Security hardening for outbound connectors, SSH validation, file-path handling, session restore, and dependency audits (`npm audit` reports 0 vulnerabilities)
- Full verification: backend 1094, frontend 195, live API 161, Playwright 117 tests passing
- SonarLint clean-up for unused `async` handlers, REST connector complexity, test DB credentials, and Playwright fixed waits
- In-app LLM chat, project trend/data analysis, and custom narrative reports. Full MCP transport remains TBD. See [docs/AGENT-LLM-INTEGRATION.md](docs/AGENT-LLM-INTEGRATION.md)

### v0.6.0 (2026-11-30)

- **Thailand Clean Air Act (พ.ร.บ. อากาศสะอาด) · PM2.5 & PM10 Accounting**:
  - Added database migration `database/migrations/20261130_particulate_matter.sql` and updated `database/schema.sql` with PM2.5/PM10 calculation columns, abatement control technology metadata on `activities`, and the `particulate_measurements` table
  - Added `backend/src/services/particulateService.ts`, `particulateController.ts`, and `/api/v1/particulates/*` endpoints implementing 22 US EPA AP-42 / EMEP-EEA emission factors, abatement efficiency reduction ($E_{PM} = Q \times EF \times (1 - \eta/100)$), stack CEMS mass conversion (`mg/Nm³` $\to$ `kg`), and Thailand PCD ambient / DIW stack compliance evaluation
  - Integrated automatic PM2.5/PM10 computation into `calculationController.ts` (`calculateActivity`, `calculateAllActivities`), Excel/CSV template parsing in `fileController.ts`, and Thai-ESG `clean_air_pm` requirements in `standardController.ts`
  - Built `frontend/src/pages/AirQualityPM.tsx` (`/calculations/air-quality`) with Process PM Estimator, Ambient Average & Stack CEMS recording, and bulk CSV import, plus Dashboard telemetry summary and Activities abatement controls
  - Added unit tests (`particulateService.test.ts`, `particulateController.test.ts`, `airQualityPM.test.tsx`) bringing verified passing suites to `994` (`859` backend + `135` frontend)
  - Resolved all SonarLint/SonarQube findings (`0` bugs, `0` vulnerabilities, `0` code smells, `0` security hotspots across `34,059` NCLOC; Quality Gate `OK`, `67.5%` combined LCOV coverage)

### v0.5.1 (2026-11-29)

- **Zero-Issue SonarQube Remediation & ReDoS Hardening**:
  - Resolved all remaining SonarQube findings across the full codebase (`0` bugs, `0` vulnerabilities, `0` code smells, `0` security hotspots across `31,799` NCLOC; Quality Gate `OK`)
  - Replaced super-linear regex patterns in `backend/src/services/serpAPIService.ts` with linear-time `extractCo2Factor` token parsing and replaced the email regex in `frontend/src/pages/Login.tsx` with linear-time `isValidEmail` validation
  - Guarded all floating promises with `void` / `.catch()`, standardized `Number.parseInt` / `Number.parseFloat` / `Number.isNaN` across backend & frontend, and resolved accessibility label and interactive-element issues across `Projects.tsx` and `DataExport.tsx`
- **Full Unit Test Coverage Expansion**:
  - Added backend `auditService.test.ts` + slash-notation SERPAPI test coverage (`37` backend suites, `850` tests passing; `79.79%` statements / `80.47%` lines)
  - Added frontend suites `utilsAndStores.test.ts`, `hooks.test.tsx`, and `uiExtrasAndPages.test.tsx` (`11` frontend suites, `132` tests passing; `60.08%` statements / `63.41%` lines)
  - Unified `sonar-project.properties` LCOV reporting for both `frontend/coverage/lcov.info` and `backend/coverage/lcov.info` (`66.6%` combined SonarQube coverage, `82.4%` new-code coverage)

### v0.5.0 (2026-11-29)

- **Scientific Carbon Accounting & Monitoring UX/UI**:
  - Added unified GHG Protocol semantic scope palette and formatting module (`frontend/src/lib/carbonFormat.ts`: Scope 1 Teal `#0D9488`, Scope 2 Sky `#0284C7`, Scope 3 Amber `#D97706`) with deterministic sub-tonne precision and `tabular-nums` alignment
  - Upgraded core primitives (`Card`, `StatCard`, `Table` with sticky uppercase headers, `numeric` right-aligned monospace columns & accounting `TableFooter` rule, `Badge`, `ScopeBadge`, `TierBadge`, `Button`, `Input`, `Tabs`, `Progress`)
  - Upgraded `Header`, `MainNav`, and `Layout` into a telemetry command bar (`GHG · ISO 14064` indicator, boundary/reporting-year context pill, synced status dot)
  - Redesigned `Dashboard` (live telemetry header, real accounting KPIs replacing static YoY deltas, Scope reconciliation & audit coverage strip, stacked area & donut charts in unified scope colors, dense recent ledger preview) and `Activities` (reconciliation summary cards, `Tier / DQI` badge column, filtered ledger `TableFooter` totals row, formula preview block)
  - Upgraded `Calculations`, `EmissionCalculator`, `EmissionFactors`, `Analytics`, `Reports`, `ESGGoals`, and `AuditLog` with equation blocks, uncertainty/GWP tags, and immutable audit table styling while maintaining strict `nginx.conf` CSP compliance
- **Dependency Sync & Testing**:
  - Updated compatible minor/patch packages (`vite` 8.4.0, `vitest` 5.1.2, `recharts` 3.11.2, `lucide-react` 1.84.0, `eslint` 10.16.0, `@types/node` 26.6.11, `@types/react` 19.3.3, `@types/lodash` 4.17.28), added `carbonFormat.test.ts` and `uiComponentsAndFeatures.test.tsx` (`962` total tests passing across backend & frontend), and resolved all SonarQube findings across the updated frontend files (`0` remaining issues across all modified UI/page files)

### v0.4.2 (2026-11-25)

- Upgraded PostgreSQL Docker and Kubernetes deployments to `pgvector/pgvector:pg19` (PostgreSQL 19.0 + pgvector 0.8.7) and migrated existing volumes while retaining data
- Generalized `database/scripts/*` (`upgrade-postgres`, `backup-postgres`, `restore-postgres`) to detect any PG 18+ version layout dynamically and added `-SkipSafetyVolume` in PowerShell
- Upgraded Docker base images to `node:26-alpine` and latest `nginx:alpine` / `redis:8-alpine`
- Upgraded major dependencies across backend and frontend (`typescript` 6.0, `jest` 30, `eslint` 10, `@typescript-eslint/*` 8, `ioredis` 6, `redis` 6, `uuid` 14, `node-cron` 4.6, `otplib` 13.6, `pdfkit` 0.21, `multer` 2.5, `bcryptjs` 3, `dotenv` 18, `jsdom` 31, `react-dropzone` 20, `react-is` 19.3)
- Updated `mfaService.ts` for `otplib` v13 sync API and `jobs/index.ts` / `syncScheduler.ts` for `node-cron` v4; frontend `npm audit` now reports `0` vulnerabilities

### v0.4.1 (2026-11-18)

- Upgraded PostgreSQL in Docker and Kubernetes deployments to `pgvector/pgvector:pg18` (PostgreSQL 18.7 + pgvector 0.8.7) with the `/var/lib/postgresql` PG 18 volume layout
- Added cross-platform Docker PostgreSQL backup, restore, and PG 16 → PG 18 upgrade scripts (`database/scripts/*.ps1` and `*.sh`) that preserve existing data
- Upgraded Redis to `redis:8-alpine`, refreshed backend/frontend dependencies (`pg`, `pg-pool`, `helmet`, `express`, `ioredis`, `uuid`, `react`, `vite`, `vitest`, `@playwright/test`), and rebuilt container images on latest `node:22-alpine` and `nginx:alpine`
- Verified with full test suites (943 tests passing) and OWASP ZAP baseline/API scans (`0` failures)

### v0.4.0 (2026-11-10)

- Role checks, TOTP multi-factor sign-in, and a security alerts view
- TypeScript 6 settings: dropped deprecated `baseUrl` and `moduleResolution: node`
- Split the functions Sonar flagged for cognitive complexity

### v0.3.0 (2026-10-04)

- Large main tabs replace the nested sidebar, with a project switcher in the header
- Connect hub for REST, SFTP, and spreadsheet sources, with a required connection test
- Import, export, signatures, audit log, and calculation history use the live API
- Access tokens refresh once on expiry, and GET requests retry once after a failure
- Frontend moved to React 19, Vite 8, and Tailwind 4; backend moved to Express 5 and Zod 4
- Demo `admin` accounts are treated as owners so they can connect sources and sign reports

### v3.0.0 (2026-02-26)

**🔌 External Data Integration Layer**

- REST API connector with OAuth2, Bearer, API Key, and Basic auth
- SSH/SFTP connector for remote file transfer with key/password auth
- Manual file upload with CSV/Excel/JSON parsing and validation
- Sync scheduler with cron-based scheduling and audit trail
- Connector registry with factory pattern for extensibility
- Full CRUD API for data source management (`/api/v1/data-sources`)
- Database schema: `data_sources` table with type/status enums

**🏗️ Architecture Improvements**

- Integration layer (`backend/src/integrations/`) with connector pattern
- Data source service with connection testing and sync orchestration
- Role-based authorization (owner, director, editor) for data source operations
- Pagination, retry logic, and JSONPath extraction for REST connectors

**🧪 Testing**

- 822 backend tests across 32 suites — all passing
- 90 frontend tests across 3 suites — all passing
- Fixed TypeScript type errors in data source routes
### v2.1.1 (2025-06-29)

**🐛 Bug Fixes & Improvements**

- Fixed `healthCheck` URL in API client — no longer hardcoded to localhost:2047
- Fixed Sidebar to display real user name/role instead of hardcoded "John Doe"
- Fixed Settings profile page to show actual logged-in user data
- Connected Audit Log page to real backend API with fallback to demo data
- Connected Emission Factors page to backend API with live data indicator
- Connected Signatures page to backend API for real signature history
- Connected Data Import page with functional file upload (drag & drop + browse)
- Connected Data Export page with real project list from API
- All project dropdowns now load from API instead of hardcoded options

**🎯 ESG Goals (MS Cloud / SAP style)**

- Goal tracking with SBTi/Paris-aligned targets
- Progress visualization with cost tracking
- Sugar factory demo: 5 pre-configured ESG goals

**📊 Sugar Factory Demo Data**

- 16 activities across all 3 scopes (combustion, electricity, supply chain)
- CFP result: 2.026 kgCO2e per 500g sugar bag
- CFO result: 219,306 kgCO2e total annual footprint
- 5 ESG goals, 6 custom emission factors, 3 grid emission factors
- Full audit trail and compliance reports

**🧪 Testing**

- Comprehensive Playwright E2E test suite for sugar factory demo
- Full user journey: Auth → Dashboard → Projects → Activities → Calculations → Reports → Goals → Analytics
- Multi-role access testing (owner, editor, auditor)
- Responsive design tests (mobile, tablet, desktop)

---

## �📄 License

Apache License 2.0 - see [LICENSE](LICENSE)

---

<div align="center">
<b>Built for a sustainable future 🌍</b>
</div>
