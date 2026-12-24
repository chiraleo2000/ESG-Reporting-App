# Test report summary

Generated: 2026-12-24

## Results

| Suite | Total | Passed | Failed | Skipped | Duration |
|---|---:|---:|---:|---:|---:|
| Backend unit (Jest) | 1094 | 1094 | 0 | 0 | this pass |
| Frontend (Vitest) | 195 | 195 | 0 | 0 | this pass |
| Live API (Jest vs running stack) | 161 | 161 | 0 | 0 | 14.5s |
| Playwright E2E (UI) | 117 | 117 | 0 | 0 | 604.2s |

**Backend unit, frontend unit, live API, and Playwright suites passed on 2026-12-24.** Live API: 6/6 suites, 161/161 tests against `http://localhost:2047`.

### Playwright by viewport project

| Project | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| desktop | 112 | 0 | 0 | 0 |
| mobile | 5 | 0 | 0 | 0 |

## Code coverage

| Package | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| Backend (Jest, src/) | 83.37% | 69.55% | 82.29% | 83.90% |
| Frontend (Vitest/v8, src/) | 63.54% | 55.13% | 51.77% | 66.39% |

Full HTML coverage reports are generated locally (and git-ignored, as before) at `backend/coverage/index.html` and `frontend/coverage/index.html`; the numeric summaries are in `test-reports/coverage/`.

## UX/UI screenshots

### desktop (28 screenshots)

- [00-login](screenshots/desktop/00-login.png)
- [01-dashboard](screenshots/desktop/01-dashboard.png)
- [02-projects](screenshots/desktop/02-projects.png)
- [03-activities](screenshots/desktop/03-activities.png)
- [04-emission-factors](screenshots/desktop/04-emission-factors.png)
- [05-calculations](screenshots/desktop/05-calculations.png)
- [06-air-quality-pm](screenshots/desktop/06-air-quality-pm.png)
- [07-reports](screenshots/desktop/07-reports.png)
- [08-goals](screenshots/desktop/08-goals.png)
- [09-signatures](screenshots/desktop/09-signatures.png)
- [10-analytics](screenshots/desktop/10-analytics.png)
- [11-connect](screenshots/desktop/11-connect.png)
- [12-import](screenshots/desktop/12-import.png)
- [13-export](screenshots/desktop/13-export.png)
- [14-settings](screenshots/desktop/14-settings.png)
- [15-audit-log](screenshots/desktop/15-audit-log.png)
- [16-security](screenshots/desktop/16-security.png)
- [17-help](screenshots/desktop/17-help.png)
- [18-dashboard-dark](screenshots/desktop/18-dashboard-dark.png)
- [19-admin-overview](screenshots/desktop/19-admin-overview.png)
- [20-admin-appearance](screenshots/desktop/20-admin-appearance.png)
- [21-admin-database](screenshots/desktop/21-admin-database.png)
- [22-admin-llm](screenshots/desktop/22-admin-llm.png)
- [23-admin-cache](screenshots/desktop/23-admin-cache.png)
- [24-admin-security](screenshots/desktop/24-admin-security.png)
- [25-admin-users](screenshots/desktop/25-admin-users.png)
- [26-admin-audit](screenshots/desktop/26-admin-audit.png)
- [27-settings-appearance](screenshots/desktop/27-settings-appearance.png)

### mobile (28 screenshots)

- [00-login](screenshots/mobile/00-login.png)
- [01-dashboard](screenshots/mobile/01-dashboard.png)
- [02-projects](screenshots/mobile/02-projects.png)
- [03-activities](screenshots/mobile/03-activities.png)
- [04-emission-factors](screenshots/mobile/04-emission-factors.png)
- [05-calculations](screenshots/mobile/05-calculations.png)
- [06-air-quality-pm](screenshots/mobile/06-air-quality-pm.png)
- [07-reports](screenshots/mobile/07-reports.png)
- [08-goals](screenshots/mobile/08-goals.png)
- [09-signatures](screenshots/mobile/09-signatures.png)
- [10-analytics](screenshots/mobile/10-analytics.png)
- [11-connect](screenshots/mobile/11-connect.png)
- [12-import](screenshots/mobile/12-import.png)
- [13-export](screenshots/mobile/13-export.png)
- [14-settings](screenshots/mobile/14-settings.png)
- [15-audit-log](screenshots/mobile/15-audit-log.png)
- [16-security](screenshots/mobile/16-security.png)
- [17-help](screenshots/mobile/17-help.png)
- [18-dashboard-dark](screenshots/mobile/18-dashboard-dark.png)
- [19-admin-overview](screenshots/mobile/19-admin-overview.png)
- [20-admin-appearance](screenshots/mobile/20-admin-appearance.png)
- [21-admin-database](screenshots/mobile/21-admin-database.png)
- [22-admin-llm](screenshots/mobile/22-admin-llm.png)
- [23-admin-cache](screenshots/mobile/23-admin-cache.png)
- [24-admin-security](screenshots/mobile/24-admin-security.png)
- [25-admin-users](screenshots/mobile/25-admin-users.png)
- [26-admin-audit](screenshots/mobile/26-admin-audit.png)
- [27-settings-appearance](screenshots/mobile/27-settings-appearance.png)

## Where things are

- `test-reports/results/` - raw results: Jest/Vitest JSON, Vitest + Playwright JUnit XML, Playwright JSON, and the console logs of every suite.
- `test-reports/playwright-report/index.html` - Playwright HTML report (open in a browser).
- `test-reports/screenshots/` - desktop and mobile screenshots of every key page (from `e2e/screenshots.spec.ts`).
- `test-reports/coverage/` - coverage summaries (JSON + text).

Regenerate with the stack up (`docker compose -f docker-compose.yml -f docker-compose.test.yml up -d --build`):

```
cd backend  && npx jest --coverage --json --outputFile=../test-reports/results/backend-unit.json
cd frontend && npx vitest run --coverage --reporter=default --reporter=junit --reporter=json --outputFile.junit=../test-reports/results/frontend-junit.xml --outputFile.json=../test-reports/results/frontend.json
cd tests/e2e && BACKEND_URL=http://localhost:2047 npm test -- --json --outputFile=../../test-reports/results/live-api.json
npx playwright test
node scripts/generate-test-summary.js
```
