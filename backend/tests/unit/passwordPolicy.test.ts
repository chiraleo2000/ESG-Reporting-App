import {
  checkPasswordPolicy,
  DEFAULT_PASSWORD_POLICY,
  durationToMs,
  setPasswordPolicy,
} from '../../src/config/runtimeSettings';
import { passwordPolicySchema, registerSchema } from '../../src/middleware/validation';

afterEach(() => setPasswordPolicy({ ...DEFAULT_PASSWORD_POLICY }));

describe('password policy (administrator configurable)', () => {
  it('keeps the original defaults and messages', () => {
    const result = passwordPolicySchema.safeParse('short');
    expect(result.success).toBe(false);
    const messages = result.error!.issues.map((i) => i.message);
    expect(messages).toEqual(
      expect.arrayContaining([
        'Password must be at least 10 characters',
        'Password must include an uppercase letter',
        'Password must include a digit',
        'Password must include a special character',
      ])
    );
    expect(passwordPolicySchema.safeParse('Str0ng!Passw0rd').success).toBe(true);
  });

  it('reads the live policy on every parse', () => {
    expect(passwordPolicySchema.safeParse('simplepassword').success).toBe(false);
    setPasswordPolicy({ minLength: 12, requireLowercase: true, requireUppercase: false, requireDigit: false, requireSpecial: false });
    expect(passwordPolicySchema.safeParse('simplepassword').success).toBe(true);
    expect(passwordPolicySchema.safeParse('tooshort').success).toBe(false);
  });

  it('is enforced by the register schema', () => {
    const base = { email: 'a@b.com', name: 'A', password: 'simplepassword' };
    expect(registerSchema.safeParse(base).success).toBe(false);
    setPasswordPolicy({ minLength: 8, requireLowercase: false, requireUppercase: false, requireDigit: false, requireSpecial: false });
    expect(registerSchema.safeParse(base).success).toBe(true);
  });

  it('checkPasswordPolicy lists every violated rule', () => {
    expect(checkPasswordPolicy('')).toHaveLength(5);
    expect(checkPasswordPolicy('Str0ng!Passw0rd')).toEqual([]);
  });
});

describe('durationToMs', () => {
  it('parses s/m/h/d durations', () => {
    expect(durationToMs('30s')).toBe(30_000);
    expect(durationToMs('15m')).toBe(900_000);
    expect(durationToMs('24h')).toBe(86_400_000);
    expect(durationToMs('7d')).toBe(604_800_000);
  });
  it('returns 0 for invalid input', () => {
    expect(durationToMs('abc')).toBe(0);
    expect(durationToMs('10')).toBe(0);
  });
});
