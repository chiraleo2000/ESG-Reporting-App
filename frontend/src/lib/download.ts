/**
 * Small client-side download helpers used by the "Export" buttons.
 */

export type CsvCell = string | number | boolean | null | undefined;

/** Quote a CSV field (RFC 4180) and neutralise spreadsheet formula injection. */
export function csvEscape(value: CsvCell): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // Cells starting with these characters are executed as formulas by spreadsheet apps.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(rows: CsvCell[][]): string {
  return rows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = globalThis.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  globalThis.URL.revokeObjectURL(url);
}

export function downloadCsv(filename: string, rows: CsvCell[][]): void {
  // BOM so Excel opens UTF-8 (tCO₂e etc.) correctly.
  downloadBlob(filename, new Blob(['\uFEFF', toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
}

export function downloadJson(filename: string, data: unknown): void {
  downloadBlob(filename, new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
}
