import { config } from '../config/env';
import { redis } from '../config/redis';
import { logger } from '../utils/logger';

const SERPAPI_BASE_URL = 'https://serpapi.com/search';

interface SerpAPIResponse {
  organic_results?: Array<{
    title: string;
    link: string;
    snippet: string;
  }>;
  error?: string;
}

interface EmissionFactorResult {
  activityType: string;
  factor: number;
  unit: string;
  source: string;
  url: string;
  confidence: 'high' | 'medium' | 'low';
  notes?: string;
}

/**
 * Search for emission factors using SERPAPI
 */
export async function searchEmissionFactors(
  activityType: string,
  unit?: string,
  region?: string,
  preferredSource?: string
): Promise<EmissionFactorResult[]> {
  // Build search query
  const searchTerms = [
    activityType,
    'emission factor',
    'kg CO2e',
    unit,
    region,
    preferredSource,
  ].filter(Boolean).join(' ');

  // Check cache
  const cacheKey = `serpapi:ef:${Buffer.from(searchTerms).toString('base64')}`;
  const cached = await redis.get(cacheKey);
  
  if (cached) {
    logger.debug(`SERPAPI cache hit for: ${activityType}`);
    return JSON.parse(cached);
  }

  // Make API request
  try {
    const params = new URLSearchParams({
      api_key: config.serpapi.key || '',
      q: searchTerms,
      engine: 'google',
      num: '10',
    });

    const response = await fetch(`${SERPAPI_BASE_URL}?${params}`);
    
    if (!response.ok) {
      throw new Error(`SERPAPI request failed: ${response.status}`);
    }

    const data: SerpAPIResponse = await response.json();

    if (data.error) {
      throw new Error(`SERPAPI error: ${data.error}`);
    }

    // Parse results to extract emission factors
    const results = parseSearchResults(data.organic_results || [], activityType, unit);

    // Cache for 24 hours
    await redis.setex(cacheKey, 86400, JSON.stringify(results));

    return results;
  } catch (error) {
    logger.error('SERPAPI search failed:', error);
    
    // Return fallback data
    return getFallbackEmissionFactors(activityType, unit);
  }
}

/**
 * Search for grid emission factors by region
 */
export async function searchGridEmissionFactors(
  region: string,
  year?: number
): Promise<EmissionFactorResult[]> {
  const searchYear = year || new Date().getFullYear();
  const searchTerms = `${region} grid emission factor ${searchYear} kg CO2 kWh electricity`;

  const cacheKey = `serpapi:grid:${region}:${searchYear}`;
  const cached = await redis.get(cacheKey);
  
  if (cached) {
    return JSON.parse(cached);
  }

  try {
    const params = new URLSearchParams({
      api_key: config.serpapi.key || '',
      q: searchTerms,
      engine: 'google',
      num: '10',
    });

    const response = await fetch(`${SERPAPI_BASE_URL}?${params}`);
    
    if (!response.ok) {
      throw new Error(`SERPAPI request failed: ${response.status}`);
    }

    const data: SerpAPIResponse = await response.json();
    const results = parseGridResults(data.organic_results || [], region, searchYear);

    await redis.setex(cacheKey, 86400, JSON.stringify(results));

    return results;
  } catch (error) {
    logger.error('SERPAPI grid search failed:', error);
    return [];
  }
}

/**
 * Search for precursor emission factors
 */
export async function searchPrecursorFactors(
  material: string,
  productionRoute?: string
): Promise<EmissionFactorResult[]> {
  const searchTerms = [
    material,
    'embedded carbon',
    'emission factor',
    productionRoute,
    'kg CO2 per kg',
  ].filter(Boolean).join(' ');

  const cacheKey = `serpapi:precursor:${material}:${productionRoute || 'default'}`;
  const cached = await redis.get(cacheKey);
  
  if (cached) {
    return JSON.parse(cached);
  }

  try {
    const params = new URLSearchParams({
      api_key: config.serpapi.key || '',
      q: searchTerms,
      engine: 'google',
      num: '10',
    });

    const response = await fetch(`${SERPAPI_BASE_URL}?${params}`);
    
    if (!response.ok) {
      throw new Error(`SERPAPI request failed: ${response.status}`);
    }

    const data: SerpAPIResponse = await response.json();
    const results = parsePrecursorResults(data.organic_results || [], material);

    await redis.setex(cacheKey, 86400, JSON.stringify(results));

    return results;
  } catch (error) {
    logger.error('SERPAPI precursor search failed:', error);
    return [];
  }
}

function stripEdgePunctuation(token: string): string {
  const punct = '.,;:!?()[]{}"\'';
  let start = 0;
  let end = token.length;
  while (start < end && punct.includes(token[start])) start++;
  while (end > start && punct.includes(token[end - 1])) end--;
  return token.slice(start, end);
}

function parsePlainDecimal(raw: string): number | null {
  if (!raw) return null;
  let dots = 0;
  let hasDigit = false;
  for (const ch of raw) {
    if (ch >= '0' && ch <= '9') {
      hasDigit = true;
    } else if (ch === '.') {
      dots++;
      if (dots > 1) return null;
    } else {
      return null;
    }
  }
  if (!hasDigit) return null;
  const val = Number.parseFloat(raw);
  return Number.isFinite(val) ? val : null;
}

function extractNumerator(
  tokens: string[],
  co2Index: number,
  allowedNumUnits: readonly string[]
): { factor: number; numUnit: string } | null {
  const numUnit = tokens[co2Index - 1].toLowerCase();
  if (allowedNumUnits.includes(numUnit)) {
    const val = co2Index >= 2 ? parsePlainDecimal(tokens[co2Index - 2]) : null;
    return val === null ? null : { factor: val, numUnit };
  }
  const matchedSuffix = allowedNumUnits.find(
    (u) => numUnit.endsWith(u) && numUnit.length > u.length
  );
  if (!matchedSuffix) return null;
  const val = parsePlainDecimal(numUnit.slice(0, numUnit.length - matchedSuffix.length));
  return val === null ? null : { factor: val, numUnit: matchedSuffix };
}

function extractCo2Factor(
  snippet: string,
  allowedNumUnits: readonly string[],
  normalizeDenominator: (rawDen: string) => string | null
): { factor: number; numUnit: string; denUnit: string } | null {
  const tokens = snippet
    .replaceAll('/', ' / ')
    .split(' ')
    .flatMap((part) => part.split('\t'))
    .flatMap((part) => part.split('\n'))
    .map(stripEdgePunctuation)
    .filter(Boolean);

  for (let i = 1; i < tokens.length; i++) {
    const co2Candidate = tokens[i].toLowerCase();
    if (co2Candidate !== 'co2' && co2Candidate !== 'co2e') continue;

    const numerator = extractNumerator(tokens, i, allowedNumUnits);
    if (!numerator) continue;

    let denIndex = i + 1;
    if (denIndex < tokens.length && (tokens[denIndex].toLowerCase() === 'per' || tokens[denIndex] === '/')) {
      denIndex++;
    }
    if (denIndex >= tokens.length) continue;

    const denUnit = normalizeDenominator(tokens[denIndex].toLowerCase());
    if (denUnit) {
      return { factor: numerator.factor, numUnit: numerator.numUnit, denUnit };
    }
  }
  return null;
}

function isWordDenominator(den: string): string | null {
  if (!den) return null;
  for (const c of den) {
    const ok = (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c === '_';
    if (!ok) return null;
  }
  return den;
}

// Helper function to parse search results for emission factors
function parseSearchResults(
  results: SerpAPIResponse['organic_results'],
  activityType: string,
  unit?: string
): EmissionFactorResult[] {
  if (!results) return [];

  const parsed: EmissionFactorResult[] = [];

  for (const result of results) {
    // Try to extract emission factor from snippet
    const factorMatch = extractCo2Factor(result.snippet, ['kg', 'g', 't'], isWordDenominator);
    if (factorMatch) {
      let factor = factorMatch.factor;
      const factorUnit = factorMatch.numUnit;
      const perUnit = factorMatch.denUnit;

      // Normalize to kg CO2e
      if (factorUnit === 'g') factor /= 1000;
      if (factorUnit === 't') factor *= 1000;

      // Determine confidence based on source
      let confidence: 'high' | 'medium' | 'low' = 'low';
      const trustedSources = ['gov', 'epa', 'ipcc', 'defra', 'ghgprotocol', 'iea'];
      if (trustedSources.some(s => result.link.toLowerCase().includes(s))) {
        confidence = 'high';
      } else if (result.link.includes('.org') || result.link.includes('.edu')) {
        confidence = 'medium';
      }

      parsed.push({
        activityType,
        factor,
        unit: unit || perUnit,
        source: new URL(result.link).hostname,
        url: result.link,
        confidence,
        notes: result.snippet.substring(0, 200),
      });
    }
  }

  // Sort by confidence
  return parsed.sort((a, b) => {
    const order = { high: 0, medium: 1, low: 2 };
    return order[a.confidence] - order[b.confidence];
  });
}

// Helper function to parse grid emission factor results
function parseGridResults(
  results: SerpAPIResponse['organic_results'],
  region: string,
  year: number
): EmissionFactorResult[] {
  if (!results) return [];

  const parsed: EmissionFactorResult[] = [];

  for (const result of results) {
    // Look for kgCO2/kWh patterns
    const factorMatch = extractCo2Factor(
      result.snippet,
      ['kg', 'g'],
      (den) => (den === 'kwh' || den === 'wh' ? den : null)
    );
    if (factorMatch) {
      let factor = factorMatch.factor;
      const factorUnit = factorMatch.numUnit;

      // Normalize to kg CO2e per kWh
      if (factorUnit === 'g') factor /= 1000;

      // Check for MWh
      if (result.snippet.toLowerCase().includes('/mwh') || result.snippet.toLowerCase().includes('per mwh')) {
        factor /= 1000;
      }

      let confidence: 'high' | 'medium' | 'low' = 'low';
      const trustedSources = ['iea', 'gov', 'epa', 'carbonfootprint', 'electricitymap'];
      if (trustedSources.some(s => result.link.toLowerCase().includes(s))) {
        confidence = 'high';
      }

      parsed.push({
        activityType: 'grid_electricity',
        factor,
        unit: 'kWh',
        source: new URL(result.link).hostname,
        url: result.link,
        confidence,
        notes: `${region} grid emission factor ${year}`,
      });
    }
  }

  return parsed.sort((a, b) => {
    const order = { high: 0, medium: 1, low: 2 };
    return order[a.confidence] - order[b.confidence];
  });
}

// Helper function to parse precursor results
function parsePrecursorResults(
  results: SerpAPIResponse['organic_results'],
  material: string
): EmissionFactorResult[] {
  if (!results) return [];

  const parsed: EmissionFactorResult[] = [];

  for (const result of results) {
    // Look for kg CO2/kg patterns
    const factorMatch = extractCo2Factor(
      result.snippet,
      ['kg', 't'],
      (den) => (den === 'kg' || den === 't' || den === 'tonne' ? den : null)
    );
    if (factorMatch) {
      let factor = factorMatch.factor;
      const numUnit = factorMatch.numUnit;
      const denUnit = factorMatch.denUnit;

      // Normalize to kg CO2e per kg
      if (numUnit === 't') factor *= 1000;
      if (denUnit === 't' || denUnit === 'tonne') factor /= 1000;

      let confidence: 'high' | 'medium' | 'low' = 'low';
      const trustedSources = ['worldsteel', 'aluminum', 'cembureau', 'gov', 'lca'];
      if (trustedSources.some(s => result.link.toLowerCase().includes(s))) {
        confidence = 'high';
      }

      parsed.push({
        activityType: `precursor_${material}`,
        factor,
        unit: 'kg',
        source: new URL(result.link).hostname,
        url: result.link,
        confidence,
        notes: `Embedded carbon for ${material}`,
      });
    }
  }

  return parsed.sort((a, b) => {
    const order = { high: 0, medium: 1, low: 2 };
    return order[a.confidence] - order[b.confidence];
  });
}

// Fallback emission factors when API fails
function getFallbackEmissionFactors(activityType: string, unit?: string): EmissionFactorResult[] {
  const fallbacks: Record<string, EmissionFactorResult> = {
    electricity: {
      activityType: 'purchased_electricity',
      factor: 0.42,
      unit: 'kWh',
      source: 'global_average',
      url: '',
      confidence: 'medium',
      notes: 'Global average grid emission factor',
    },
    natural_gas: {
      activityType: 'stationary_combustion',
      factor: 2.02,
      unit: 'm3',
      source: 'ipcc_default',
      url: '',
      confidence: 'medium',
      notes: 'IPCC default for natural gas',
    },
    diesel: {
      activityType: 'mobile_combustion',
      factor: 2.68,
      unit: 'L',
      source: 'ipcc_default',
      url: '',
      confidence: 'medium',
      notes: 'IPCC default for diesel',
    },
  };

  const key = activityType.toLowerCase().replace(/\s+/g, '_');
  const fallback = fallbacks[key];

  if (fallback) {
    return [fallback];
  }

  return [];
}
