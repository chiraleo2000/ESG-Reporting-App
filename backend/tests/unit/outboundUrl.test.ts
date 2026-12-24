import {
  assertAllowedOutboundUrl,
  assertRelativeEndpoint,
  assertSafeOutboundUrl,
  isBlockedMetadataHost,
} from '../../src/utils/outboundUrl';

jest.mock('node:dns/promises', () => ({
  lookup: jest.fn(),
}));

import { lookup } from 'node:dns/promises';

const mockedLookup = lookup as jest.MockedFunction<typeof lookup>;

describe('outbound URL guard', () => {
  it('allows ordinary https hosts and on-prem loopback', () => {
    expect(assertAllowedOutboundUrl('https://erp.example.com/api').hostname).toBe('erp.example.com');
    expect(assertAllowedOutboundUrl('http://127.0.0.1:8080').hostname).toBe('127.0.0.1');
  });

  it.each([
    'http://169.254.169.254/latest/meta-data',
    'http://metadata.google.internal/',
    'http://2852039166/',
    'http://[fd00:ec2::254]/',
    'file:///etc/passwd',
    'http://user:pass@example.com/',
  ])('rejects %s', (url) => {
    expect(() => assertAllowedOutboundUrl(url)).toThrow();
  });

  it('treats metadata hostnames as blocked', () => {
    expect(isBlockedMetadataHost('metadata.google.internal')).toBe(true);
    expect(isBlockedMetadataHost('erp.internal')).toBe(false);
  });

  it('rejects a hostname that resolves to a metadata address', async () => {
    mockedLookup.mockResolvedValue([{ address: '169.254.169.254', family: 4 }] as never);
    await expect(assertSafeOutboundUrl('https://rebinder.example')).rejects.toThrow('not allowed');
  });

  it('requires connector endpoints to stay relative', () => {
    expect(() => assertRelativeEndpoint('/data')).not.toThrow();
    expect(() => assertRelativeEndpoint('https://169.254.169.254/latest')).toThrow('relative');
    expect(() => assertRelativeEndpoint('//evil.example/path')).toThrow('relative');
  });

  it('allows a hostname that resolves to a public address', async () => {
    mockedLookup.mockResolvedValue([{ address: '203.0.113.10', family: 4 }] as never);
    await expect(assertSafeOutboundUrl('https://erp.example.com')).resolves.toMatchObject({
      hostname: 'erp.example.com',
    });
  });
});
