import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { loginViaUi, setColorMode } from './helpers';

/**
 * Whole-app health audit. Every routed page is opened as the demo owner and must:
 *  - render without a crash boundary,
 *  - produce no console errors / uncaught exceptions,
 *  - trigger no failing API calls (4xx/5xx), except the explicit allow-list,
 *  - have no horizontal page overflow (layout break),
 *  - have no serious/critical axe-core accessibility violations.
 */

const ROUTES = [
  '/dashboard',
  '/projects',
  '/activities',
  '/calculations',
  '/calculations/air-quality',
  '/reports',
  '/goals',
  '/analytics',
  '/emission-factors',
  '/signatures',
  '/audit-log',
  '/security',
  '/admin/overview',
  '/admin/appearance',
  '/admin/database',
  '/admin/llm',
  '/admin/cache',
  '/admin/security',
  '/admin/users',
  '/admin/audit',
  '/import',
  '/export',
  '/connect',
  '/ai-assistant',
  '/settings',
  '/help',
];

/** API responses that are legitimate for an empty/unconfigured demo environment. */
const ALLOWED_FAILURES: RegExp[] = [];

type Finding = string;

function watch(page: Page): Finding[] {
  const findings: Finding[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') findings.push(`console.error: ${msg.text()} @ ${msg.location().url}`);
  });
  page.on('pageerror', (err) => findings.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    const url = res.url();
    if (res.status() >= 400 && !ALLOWED_FAILURES.some((r) => r.test(`${res.status()} ${url}`))) {
      findings.push(`HTTP ${res.status()} ${res.request().method()} ${url}`);
    }
  });
  page.on('requestfailed', (req) => {
    const reason = req.failure()?.errorText ?? '';
    if (!/ERR_ABORTED/.test(reason)) findings.push(`requestfailed: ${req.method()} ${req.url()} ${reason}`);
  });
  return findings;
}

test.describe('whole-app health audit', () => {
  test.setTimeout(480000);

  test('every page: no console errors, failing requests, overflow or a11y violations', async ({ page }, testInfo) => {
    // Reduced motion: axe must not sample colours while page-enter animations are mid-fade.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const findings = watch(page);
    await loginViaUi(page);
    const report: Record<string, string[]> = {};

    const auditRoute = async (mode: string, route: string) => {
      const before = findings.length;
      await page.goto(route);
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await expect(page.locator('main, [role="main"]').first()).toBeVisible({ timeout: 15000 });
      const issues: string[] = findings.slice(before);

      const crashed = await page.getByText(/something went wrong|this page hit a problem/i).count();
      if (crashed) issues.push('crash boundary visible');

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      if (overflow > 1) issues.push(`horizontal overflow ${overflow}px`);

      // Focus order: no positive tabindex (it would override the DOM order) and the first Tab
      // press lands on a real control instead of getting lost on <body>.
      const positiveTabindex = await page.locator('[tabindex]:not([tabindex="0"]):not([tabindex^="-"])').count();
      if (positiveTabindex) issues.push(`${positiveTabindex} element(s) with a positive tabindex`);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('Tab');
      const focusLost = await page.evaluate(() => document.activeElement === document.body);
      if (focusLost) issues.push('first Tab press does not focus any control');

      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      for (const v of axe.violations.filter((x) => x.impact === 'serious' || x.impact === 'critical')) {
        const targets = v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ');
        issues.push(`axe ${v.impact} ${v.id}: ${v.nodes.length} node(s) e.g. ${targets}`);
      }
      if (issues.length) report[`[${mode}] ${route}`] = issues;
    };

    try {
      // Both appearances are audited explicitly (the choice is saved to the account).
      for (const mode of ['light', 'dark'] as const) {
        await setColorMode(page, mode);
        for (const route of ROUTES) await auditRoute(mode, route);
      }
    } finally {
      await setColorMode(page, 'light');
    }

    mkdirSync('test-results', { recursive: true });
    writeFileSync(`test-results/health-audit-${testInfo.project.name}.json`, JSON.stringify(report, null, 2));
    await testInfo.attach('health-audit.json', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
    expect(report, JSON.stringify(report, null, 2)).toEqual({});
  });
});