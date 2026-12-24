/**
 * Outbound URL guard for server-side HTTP (REST connectors, OAuth token URLs,
 * LLM / embedding providers). Blocks non-http(s) schemes and cloud metadata
 * endpoints. Private and loopback hosts stay allowed because on-prem sources
 * are a supported use case.
 */
import { lookup } from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_HOSTS = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
]);

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^\[|\]$/g, '');
}

function ipv4FromMapped(host: string): string | null {
  const dotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(host);
  if (dotted) return dotted[1];
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(host);
  if (!hex) return null;
  const hi = Number.parseInt(hex[1], 16);
  const lo = Number.parseInt(hex[2], 16);
  return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
}

/**
 * AWS IMDSv2 IPv6 metadata endpoint (unique-local). Listed so SSRF checks can
 * reject it; this is a blocklist literal, not a configured service address.
 */
const AWS_IMDS_IPV6_METADATA_ADDRESS = 'fd00:ec2::254'; // NOSONAR typescript:S1313 -- SSRF metadata blocklist, not a service address

function ipv4FromInteger(host: string): string | null {
  if (/^\d+$/.test(host)) {
    const n = Number(host);
    if (!Number.isSafeInteger(n) || n < 0 || n > 0xffffffff) return null;
    return `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
  }
  if (/^0x[0-9a-f]+$/i.test(host)) {
    const n = Number.parseInt(host, 16);
    if (!Number.isSafeInteger(n) || n < 0 || n > 0xffffffff) return null;
    return `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
  }
  return null;
}

export function isBlockedMetadataAddress(address: string): boolean {
  const host = normalizeHost(address);
  const v4 = ipv4FromMapped(host) || ipv4FromInteger(host) || host;
  return (
    v4.startsWith('169.254.') ||
    host === AWS_IMDS_IPV6_METADATA_ADDRESS ||
    host.startsWith('fe80:')
  );
}

export function isBlockedMetadataHost(hostname: string): boolean {
  const host = normalizeHost(hostname);
  return BLOCKED_HOSTS.has(host) || isBlockedMetadataAddress(host);
}

/** Connector fetch paths must stay on the configured base URL. */
export function assertRelativeEndpoint(endpoint: string): void {
  const value = String(endpoint || '').trim();
  if (!value) {
    throw new Error('Endpoint is required');
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) || value.startsWith('//') || value.includes('\\')) {
    throw new Error('Endpoint must be a relative path');
  }
}

/** Parse `raw` and reject schemes / metadata hosts. Does not resolve DNS. */
export function assertAllowedOutboundUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Invalid base URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Base URL must use http or https');
  }
  if (url.username || url.password) {
    throw new Error('Base URL must not include credentials');
  }
  if (isBlockedMetadataHost(url.hostname)) {
    throw new Error('Base URL host is not allowed');
  }
  return url;
}

/**
 * Hostname checks plus DNS resolution so a name that points at a metadata
 * address cannot bypass the literal-IP blocklist.
 */
export async function assertSafeOutboundUrl(raw: string): Promise<URL> {
  const url = assertAllowedOutboundUrl(raw);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isBlockedMetadataAddress(host)) {
      throw new Error('Base URL host is not allowed');
    }
    return url;
  }

  let records: Array<{ address: string }>;
  try {
    records = await lookup(host, { all: true });
  } catch {
    throw new Error('Base URL host could not be resolved');
  }
  if (records.some((record) => isBlockedMetadataAddress(record.address))) {
    throw new Error('Base URL host is not allowed');
  }
  return url;
}
