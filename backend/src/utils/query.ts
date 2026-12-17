/**
 * Narrow an Express `req.query` value (string | string[] | ParsedQs | ParsedQs[] | undefined)
 * to a plain string. Arrays yield their first string element; nested objects yield undefined.
 */
export function qs(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value.find((item): item is string => typeof item === 'string');
  }
  return undefined;
}
