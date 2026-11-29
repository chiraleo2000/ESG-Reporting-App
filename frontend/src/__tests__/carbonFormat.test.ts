import { describe, it, expect } from 'vitest';
import {
  SCOPE_META,
  SCOPE_HEX,
  getScopeMeta,
  formatTonnes,
  formatEmissionsDual,
  formatPercent,
  formatFactor,
  computeLedgerSummary,
} from '../lib/carbonFormat';

describe('carbonFormat scientific accounting utilities', () => {
  it('defines distinct colors and labels for Scope 1, 2, and 3', () => {
    expect(SCOPE_META.scope1.label).toBe('Scope 1');
    expect(SCOPE_META.scope2.label).toBe('Scope 2');
    expect(SCOPE_META.scope3.label).toBe('Scope 3');
    expect(new Set([SCOPE_HEX.scope1, SCOPE_HEX.scope2, SCOPE_HEX.scope3]).size).toBe(3);
  });

  it('normalizes scope strings via getScopeMeta', () => {
    expect(getScopeMeta('scope1').key).toBe('scope1');
    expect(getScopeMeta('Scope 2').key).toBe('scope2');
    expect(getScopeMeta('S3').key).toBe('scope3');
  });

  it('formats tonnes with sub-tonne 4-decimal precision and explicit precision', () => {
    expect(formatTonnes(0.4561)).toBe('0.4561');
    expect(formatTonnes(219.3064)).toBe('219.31');
    expect(formatTonnes(219.3064, 4)).toBe('219.3064');
    expect(formatTonnes(Number.NaN)).toBe('0.00');
  });

  it('converts kgCO2e to paired tonnes and kg labels', () => {
    const dual = formatEmissionsDual(145000);
    expect(dual.tonnes).toBe(145);
    expect(dual.kg).toBe(145000);
    expect(dual.tonnesLabel).toContain('145.00');
    expect(dual.kgLabel).toContain('145,000');
  });

  it('computes safe percentages and fixed factor precision', () => {
    expect(formatPercent(25, 100)).toBe('25.0%');
    expect(formatPercent(10, 0)).toBe('0.0%');
    expect(formatFactor(0.4561)).toBe('0.4561');
    expect(formatFactor(2.68, 4)).toBe('2.6800');
  });

  it('reconciles ledger totals and audit coverage across activities', () => {
    const summary = computeLedgerSummary([
      { scope: 'scope1', totalEmissionsKgCo2e: 15000, calculationStatus: 'calculated' },
      { scope: 'scope2', totalEmissionsKgCo2e: 80000, calculationStatus: 'calculated' },
      { scope: 'scope3', totalEmissionsKgCo2e: 50000, calculationStatus: 'pending' },
      { scope: 'scope3', totalEmissionsKgCo2e: 0, calculationStatus: 'error' },
    ]);

    expect(summary.scope1Kg).toBe(15000);
    expect(summary.scope2Kg).toBe(80000);
    expect(summary.scope3Kg).toBe(50000);
    expect(summary.totalKg).toBe(145000);
    expect(summary.totalCount).toBe(4);
    expect(summary.calculatedCount).toBe(2);
    expect(summary.pendingCount).toBe(1);
    expect(summary.errorCount).toBe(1);
    expect(summary.coveragePct).toBe(50);

    const empty = computeLedgerSummary([]);
    expect(empty.totalKg).toBe(0);
    expect(empty.coveragePct).toBe(0);
  });
});
