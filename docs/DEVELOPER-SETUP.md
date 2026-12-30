# 🛠️ Developer Setup

Quick guide for development environment setup.

---

## Prerequisites

- [Docker Desktop](https://www.docker.com/products/docker-desktop/)
- [Node.js 22.12+](https://nodejs.org/) (for local development)
- [Git](https://git-scm.com/)

---

## Quick Start (Docker)

```bash
# Clone and start
git clone https://github.com/chiraleo2000/ESG-Reporting-App.git
cd ESG-Reporting-App
docker compose up -d

# Seed demo data
docker compose exec backend node dist/db/seed.js

# Open http://localhost:2048
```

---

## Local Development

For developing with hot reload:

### 1. Start Database Services

```bash
docker compose up -d postgres redis
```

Postgres is published on `127.0.0.1:5434` and Redis on `127.0.0.1:6379`.

### 2. Backend Setup

```bash
cd backend
npm install
cp .env.example .env
npm run dev
# API at http://localhost:2047
```

### 3. Frontend Setup

```bash
cd frontend
npm install
npm run dev
# App at http://localhost:2048
```

---

## Environment Variables

### Backend `.env`

```env
NODE_ENV=development
PORT=2047
DATABASE_URL=postgresql://postgres:CHANGE_ME@localhost:5434/esg_reporting
REDIS_URL=redis://localhost:6379
JWT_SECRET=change_me_access_jwt_secret_min_32_chars
JWT_REFRESH_SECRET=change_me_refresh_jwt_secret_min_32_chars
MFA_ENCRYPTION_KEY=change_me_mfa_encryption_key_32ch
```

The API loads `backend/.env` for local `npm run dev`. Keep `DATABASE_URL` in that file aligned with the Postgres password of the running container. Never commit real secrets.

### Frontend `.env`

```env
VITE_API_URL=http://localhost:2047/api/v1
```

The Vite dev server listens on port **2048**.

---

## Database

### Connect to PostgreSQL

```bash
docker compose exec postgres psql -U postgres -d esg_db
```

### Useful Commands

```sql
-- List tables
\dt

-- View users
SELECT email, name, role FROM users;

-- View projects
SELECT name, organization FROM projects;
```

### Reset Database

```bash
docker compose down -v
docker compose up -d
docker compose exec backend node dist/db/seed.js
```

---

## Project Structure

```
backend/
├── src/
│   ├── config/         # Database, Redis, environment
│   ├── controllers/    # Route handlers
│   ├── middleware/     # Auth, validation
│   ├── routes/         # API endpoints
│   ├── services/       # Business logic
│   ├── db/seed.ts      # Demo data seeder
│   └── types/          # TypeScript types

frontend/
├── src/
│   ├── components/     # Reusable UI
│   ├── pages/          # Route pages
│   ├── store/          # State management
│   └── lib/            # API client, utils
```

---

## Testing

Verification date: **2026-12-24**.

| Suite | Result |
|-------|--------|
| Backend unit (Jest, `npm test`) | 50/50 suites, 1094/1094 passed |
| Frontend (Vitest, `npm run test:coverage`) | 195/195 passed |
| Live API Jest (`npm test` in `tests/e2e/`, backend at http://localhost:2047) | 6/6 suites, 161/161 passed |
| Playwright UI (`npm run test:e2e` from `esg-reporting-app/`) | 117/117 passed |

| Package | Statements | Branches | Functions | Lines |
|---------|-----------:|---------:|----------:|------:|
| Backend | 83.37% | 69.55% | 82.29% | 83.90% |
| Frontend | 63.54% | 55.13% | 51.77% | 66.39% |

UX/UI screenshots from the Playwright tour live in `test-reports/screenshots/desktop/` and `test-reports/screenshots/mobile/`.

Re-run dependency audits with `npm audit` in the app root, `backend/`, `frontend/`, and `tests/e2e/`.

### Backend Tests (Jest)

```bash
cd backend

# Run all tests with coverage
npm test

# Run a single test file
npx jest tests/unit/goalsController.test.ts --forceExit

# Run tests matching a pattern
npx jest --testPathPattern="unit" --forceExit

# Run tests for a specific controller
npx jest --testPathPattern="authController" --forceExit

# Run only service tests
npx jest --testPathPattern="Service" --forceExit

# Run with verbose output
npx jest --forceExit --verbose

# Run in watch mode (re-runs on file change)
npx jest --watch

# Generate HTML coverage report
npx jest --forceExit --coverage --coverageReporters=html
# Open backend/coverage/index.html in a browser
```

Backend tests live under `backend/tests/`. `npm test` runs Jest with coverage.

### Frontend Tests (Vitest)

```bash
cd frontend

# Run all tests
npx vitest run

# Run with UI
npx vitest --ui

# Run with coverage
npm run test:coverage

# Run specific test file
npx vitest run src/__tests__/pages.test.tsx

# Run in watch mode
npx vitest
```

Frontend tests live under `frontend/src/__tests__/`. Page-level unit coverage is modest; Playwright covers the main signed-in screens.

### Live API Tests (Jest)

Start Postgres and Redis, then the backend on port 2047 (and the frontend on 2048 if you want the file-import proxy check). Repeated logins can hit `AUTH_RATE_LIMIT_MAX` (default 20 / 15 min); raise the limits for the test process only, then restart the API with the defaults.

```bash
# From esg-reporting-app/
cd tests/e2e
npm test
```

```powershell
$env:BACKEND_URL = "http://localhost:2047"
cd tests/e2e
npm test
```

Live API tests live under `tests/e2e/*.test.ts` (Jest, sequential). `npm test` is the package entrypoint and runs the full suite.

### E2E Tests (Playwright)

```bash
# From esg-reporting-app/ (Postgres/Redis up; backend :2047 and frontend :2048)
npx playwright install chromium
npm run test:e2e

# With headed browser
npm run test:e2e:headed

# Show report
npm run test:e2e:report

# Run specific test
npx playwright test e2e/app.spec.ts
```

Playwright writes screenshots to `test-reports/screenshots/`. Local Vite keeps a websocket open, so UI tests must not wait unbounded for `networkidle`. Full UI runs can exceed the default auth rate limit (20 sign-in attempts / 15 minutes); raise `AUTH_RATE_LIMIT_MAX` for the test process only, then restart the API with the default limits.

### Writing New Tests

1. Create a test file in `backend/tests/unit/` named `<module>.test.ts`
2. Follow the mocking pattern used in existing tests:

```typescript
// Standard mock setup
jest.mock('../../src/config/database');
jest.mock('../../src/utils/logger');
jest.mock('../../src/utils/helpers', () => ({
  ...jest.requireActual('../../src/utils/helpers'),
  logAudit: jest.fn(),
}));

// Standard request/response mocks
const mockRequest = (overrides = {}) => ({
  params: {}, query: {}, body: {},
  user: { id: 1, role: 'owner', email: 'test@test.com' },
  ...overrides,
});

const mockResponse = () => {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.send = jest.fn().mockReturnValue(res);
  return res;
};
```

3. Run the specific test file: `npx jest tests/unit/<module>.test.ts --forceExit`
4. Check coverage: `npx jest tests/unit/<module>.test.ts --forceExit --coverage`

---

## Useful Commands

```bash
# Rebuild containers
docker compose up -d --build

# View logs
docker compose logs -f backend
docker compose logs -f frontend

# Shell into container
docker compose exec backend sh

# Stop everything
docker compose down
```

---

## Agent / LLM providers

Start Ollama, LM Studio, or another OpenAI-compatible server, then probe it. After saving the provider in admin settings, AI Assistant, Analytics, and Reports can call the live chat/completions runtime:

```powershell
.\scripts\llm\probe-providers.ps1 -Provider ollama
.\scripts\llm\probe-providers.ps1 -Provider lmstudio
```

Save a working provider in **Settings → Administration → AI model**. See [AGENT-LLM-INTEGRATION.md](AGENT-LLM-INTEGRATION.md).

---

## Troubleshooting

### Port in use
```bash
# Check what's using port 2048
netstat -ano | findstr :2048
```

### Database connection failed
```bash
# Check postgres is running
docker compose ps
docker compose logs postgres
```

### Frontend not loading
```bash
# Rebuild frontend
docker compose up -d --build frontend
```

---

*Last updated: 2026-12-24*
