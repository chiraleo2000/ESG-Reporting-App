import { assertSafeSshConfig, SshConnector } from '../../src/integrations/sshConnector';

jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

describe('SSH connector input validation', () => {
  const base = {
    host: 'sftp.example.com',
    username: 'esg',
    authMethod: 'key' as const,
    privateKeyPath: '/run/secrets/sftp_key',
    remotePath: '/data/emissions',
  };

  it('accepts a well-formed key-based config', () => {
    expect(() => assertSafeSshConfig(base)).not.toThrow();
  });

  it.each([
    { ...base, host: 'sftp.example.com;id' },
    { ...base, host: '169.254.169.254' },
    { ...base, username: 'esg;id' },
    { ...base, remotePath: '/data/../etc' },
    { ...base, filePattern: '*.csv;id' },
    { ...base, privateKeyPath: '/keys/../id_rsa' },
    { ...base, knownHostsPolicy: 'no_check' as const },
  ])('rejects unsafe config %#', (config) => {
    expect(() => assertSafeSshConfig(config)).toThrow();
  });

  it('fails closed when the SSH handshake cannot complete', async () => {
    const connector = new SshConnector();
    await expect(connector.connect({ ...base, connectTimeout: 200 })).resolves.toBe(false);
  });
});
