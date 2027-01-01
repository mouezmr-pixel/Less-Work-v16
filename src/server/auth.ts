import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt) as (
  password: crypto.BinaryLike,
  salt: crypto.BinaryLike,
  keylen: number
) => Promise<Buffer>;

/** Passwords longer than this are rejected everywhere (prevents CPU/memory abuse via huge inputs). */
export const MAX_PASSWORD_LENGTH = 128;
export const MIN_PASSWORD_LENGTH = 8;

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  createdAt: string;
  ip?: string;
}

/**
 * Hash password with salt using scrypt (Node.js built-in)
 * Format: <salt-hex>:<derived-key-hex>
 */
export function hashPassword(password: string): string {
  if (!password || typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error('كلمة المرور يجب أن تتكون من 8 أحرف على الأقل (Password must be at least 8 characters)');
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new Error('كلمة المرور طويلة جداً (الحد الأقصى 128 حرفاً)');
  }
  const normalized = password.normalize('NFC');
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.scryptSync(normalized, salt, 64);
  return `${salt}:${derivedKey.toString('hex')}`;
}

/**
 * Verify password against stored salted hash with timing-safe comparison
 */
export function verifyPassword(password: string, storedHash?: string): boolean {
  if (!password || typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) return false;
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  try {
    const normalized = password.normalize('NFC');
    const derivedKey = crypto.scryptSync(normalized, salt, 64);
    const keyBuffer = Buffer.from(keyHex, 'hex');
    if (derivedKey.length !== keyBuffer.length) return false;
    return crypto.timingSafeEqual(derivedKey, keyBuffer);
  } catch {
    return false;
  }
}


/**
 * Non-blocking variant of verifyPassword (does not freeze the event loop while scrypt runs).
 */
export async function verifyPasswordAsync(password: string, storedHash?: string): Promise<boolean> {
  if (!password || typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) return false;
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  try {
    const derivedKey = await scryptAsync(password.normalize('NFC'), salt, 64);
    const keyBuffer = Buffer.from(keyHex, 'hex');
    if (derivedKey.length !== keyBuffer.length) return false;
    return crypto.timingSafeEqual(derivedKey, keyBuffer);
  } catch {
    return false;
  }
}

let cachedDummyHash: string | null = null;
/**
 * Performs a full scrypt verification against a throw-away hash. Called when the username does not exist
 * so that "unknown user" and "wrong password" take the same time (prevents username enumeration by timing).
 */
export async function burnPasswordCheck(password: string): Promise<void> {
  if (!cachedDummyHash) cachedDummyHash = hashPassword('timing-equalizer-not-a-real-password');
  await verifyPasswordAsync(typeof password === 'string' ? password : '', cachedDummyHash);
}

/**
 * Hash arbitrary token using SHA-256
 */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token.trim()).digest('hex');
}

/**
 * Generate a random 32-byte session token and its SHA-256 hash
 */
export function generateSessionToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  return { rawToken, tokenHash };
}

// -------------------------------------------------------------
// Login Rate Limiter (per IP and per username)
// -------------------------------------------------------------
export interface RateLimitEntry {
  count: number;
  resetAt: number;
}

export class LoginRateLimiter {
  // key = "ip:username" (pair), plus independent counters per IP and per username
  private attempts = new Map<string, RateLimitEntry>();
  private byIp = new Map<string, RateLimitEntry>();
  private byUser = new Map<string, RateLimitEntry>();
  private maxAttempts: number;
  private maxPerIp: number;
  private maxPerUser: number;
  private windowMs: number;

  constructor(options: { maxAttempts?: number; windowMs?: number; maxPerIp?: number; maxPerUser?: number } = {}) {
    this.maxAttempts = options.maxAttempts ?? 5;
    this.windowMs = options.windowMs ?? 15 * 60 * 1000; // 15 minutes default
    // An IP rotating through many usernames, or many IPs hammering one username, is also throttled.
    this.maxPerIp = options.maxPerIp ?? 25;
    this.maxPerUser = options.maxPerUser ?? 60;
  }

  private cleanIp(ip: string) {
    return ip || 'unknown';
  }

  private cleanUser(username: string) {
    return (username || '').toLowerCase().trim();
  }

  private getKey(ip: string, username: string): string {
    return `${this.cleanIp(ip)}:${this.cleanUser(username)}`;
  }

  private static blockedFor(entry: RateLimitEntry | undefined, max: number, now: number): number {
    if (entry && entry.resetAt > now && entry.count >= max) {
      return Math.ceil((entry.resetAt - now) / 1000);
    }
    return 0;
  }

  private static bump(map: Map<string, RateLimitEntry>, key: string, now: number, windowMs: number) {
    const entry = map.get(key);
    if (!entry || entry.resetAt <= now) {
      map.set(key, { count: 1, resetAt: now + windowMs });
    } else {
      entry.count++;
    }
  }

  public check(ip: string, username: string): { allowed: boolean; retryAfterSeconds?: number } {
    const now = Date.now();
    const retry = Math.max(
      LoginRateLimiter.blockedFor(this.attempts.get(this.getKey(ip, username)), this.maxAttempts, now),
      LoginRateLimiter.blockedFor(this.byIp.get(this.cleanIp(ip)), this.maxPerIp, now),
      LoginRateLimiter.blockedFor(this.byUser.get(this.cleanUser(username)), this.maxPerUser, now)
    );
    return retry > 0 ? { allowed: false, retryAfterSeconds: retry } : { allowed: true };
  }

  public recordFailure(ip: string, username: string) {
    const now = Date.now();
    if (this.attempts.size > 500 || this.byIp.size > 500 || this.byUser.size > 500) {
      this.sweep();
    }
    LoginRateLimiter.bump(this.attempts, this.getKey(ip, username), now, this.windowMs);
    LoginRateLimiter.bump(this.byIp, this.cleanIp(ip), now, this.windowMs);
    LoginRateLimiter.bump(this.byUser, this.cleanUser(username), now, this.windowMs);
  }

  public recordSuccess(ip: string, username: string) {
    // Only the (ip, user) pair is cleared; the per-IP / per-user counters keep decaying with their window,
    // so a successful login cannot be used to reset a brute-force counter.
    this.attempts.delete(this.getKey(ip, username));
  }

  /** Remove expired entries so the maps cannot grow forever. */
  public sweep() {
    const now = Date.now();
    for (const map of [this.attempts, this.byIp, this.byUser]) {
      for (const [k, v] of map) {
        if (v.resetAt <= now) map.delete(k);
      }
    }
  }

  public resetAll() {
    this.attempts.clear();
    this.byIp.clear();
    this.byUser.clear();
  }
}

export const loginRateLimiter = new LoginRateLimiter();

export class SimpleIpRateLimiter {
  private ipAttempts = new Map<string, { count: number; resetAt: number }>();
  private maxRequests: number;
  private windowMs: number;

  constructor(maxRequests = 10, windowMs = 15 * 60 * 1000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  public check(ip: string): { allowed: boolean; retryAfterSeconds?: number } {
    const now = Date.now();
    const cleanIp = ip || 'unknown';
    const entry = this.ipAttempts.get(cleanIp);
    if (entry && entry.resetAt > now && entry.count >= this.maxRequests) {
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000),
      };
    }
    return { allowed: true };
  }

  public record(ip: string) {
    const now = Date.now();
    if (this.ipAttempts.size > 500) {
      this.sweep();
    }
    const cleanIp = ip || 'unknown';
    const entry = this.ipAttempts.get(cleanIp);
    if (!entry || entry.resetAt <= now) {
      this.ipAttempts.set(cleanIp, { count: 1, resetAt: now + this.windowMs });
    } else {
      entry.count++;
    }
  }

  public sweep() {
    const now = Date.now();
    for (const [k, v] of this.ipAttempts) {
      if (v.resetAt <= now) this.ipAttempts.delete(k);
    }
  }

  public resetAll() {
    this.ipAttempts.clear();
  }
}

export const inviteRateLimiter = new SimpleIpRateLimiter(15, 15 * 60 * 1000);
export const requestAccessRateLimiter = new SimpleIpRateLimiter(5, 15 * 60 * 1000);

/** Every way of changing a password goes through here: a reset link issued earlier must die with the old one. */
export function setPassword(
  user: { passwordHash?: string; resetTokenHash?: string; resetTokenExpiresAt?: string },
  password: string
) {
  user.passwordHash = hashPassword(password);
  delete user.resetTokenHash;
  delete user.resetTokenExpiresAt;
}

export function generateRandomToken32(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  return { rawToken, tokenHash };
}

// Periodic cleanup of expired limiter entries (unref'd so it never keeps the process alive).
const limiterSweepTimer = setInterval(() => {
  loginRateLimiter.sweep();
  inviteRateLimiter.sweep();
  requestAccessRateLimiter.sweep();
}, 5 * 60 * 1000);
if (typeof (limiterSweepTimer as any).unref === 'function') (limiterSweepTimer as any).unref();
