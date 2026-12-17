import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { userSessions, users } from '../db/schema.ts';
import { extractRequestIp } from './audit.ts';

const SIGNING_SECRET =
  process.env['SESSION_SIGNING_SECRET'] && process.env['SESSION_SIGNING_SECRET'].length >= 16
    ? process.env['SESSION_SIGNING_SECRET']
    : crypto.randomBytes(32).toString('hex');

export const SESSION_COOKIE_NAME = 'ra_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, originalHex] = storedHash.split(':');
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const originalBuf = Buffer.from(originalHex, 'hex');
  if (derived.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derived, originalBuf);
}

function signTokenPayload(rawToken: string): string {
  const mac = crypto.createHmac('sha256', SIGNING_SECRET).update(rawToken).digest('hex');
  return `ra_sess_${rawToken}.${mac}`;
}

export function verifySignedSessionToken(signedToken: string): string | null {
  if (!signedToken.startsWith('ra_sess_')) return null;
  const body = signedToken.slice('ra_sess_'.length);
  const dotIdx = body.lastIndexOf('.');
  if (dotIdx <= 0) return null;
  const rawToken = body.slice(0, dotIdx);
  const mac = body.slice(dotIdx + 1);
  if (!/^[0-9a-f]{64}$/.test(rawToken) || !/^[0-9a-f]{64}$/.test(mac)) return null;
  const expectedMac = crypto.createHmac('sha256', SIGNING_SECRET).update(rawToken).digest('hex');
  if (mac.length !== expectedMac.length) return null;
  const macBuf = Buffer.from(mac, 'hex');
  const expectedBuf = Buffer.from(expectedMac, 'hex');
  if (macBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(macBuf, expectedBuf)) return null;
  return rawToken;
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export async function createUserSession(
  user: typeof users.$inferSelect,
  req?: Request,
): Promise<{ signedToken: string; expiresAt: Date }> {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await db.insert(userSessions).values({
    userId: user.id,
    tokenHash,
    activeRole: user.role,
    activeOrganisationId: user.organisationId ?? null,
    tokenVersion: user.tokenVersion ?? 1,
    ipAddress: extractRequestIp(req),
    userAgent: String(req?.headers['user-agent'] ?? '').slice(0, 240),
    expiresAt,
  });

  return { signedToken: signTokenPayload(rawToken), expiresAt };
}

export async function validateSessionFromToken(signedToken: string): Promise<{
  session: typeof userSessions.$inferSelect;
  user: typeof users.$inferSelect;
} | null> {
  const rawToken = verifySignedSessionToken(signedToken);
  if (!rawToken) return null;
  const tokenHash = hashSessionToken(rawToken);

  const rows = await db
    .select()
    .from(userSessions)
    .where(
      and(
        eq(userSessions.tokenHash, tokenHash),
        isNull(userSessions.revokedAt),
        gt(userSessions.expiresAt, new Date()),
      ),
    )
    .limit(1);

  const session = rows[0];
  if (!session) return null;

  const userRows = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
  const user = userRows[0];
  if (!user) return null;

  // Reject stale sessions if admin updated role, permissions, or suspended account
  if ((session.tokenVersion ?? 1) !== (user.tokenVersion ?? 1)) {
    return null;
  }

  return { session, user };
}

export async function revokeSessionByToken(signedToken: string): Promise<void> {
  const rawToken = verifySignedSessionToken(signedToken);
  if (!rawToken) return;
  const tokenHash = hashSessionToken(rawToken);
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(eq(userSessions.tokenHash, tokenHash));
}

export async function revokeAllUserSessions(userId: string): Promise<void> {
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt)));
}

export function setSessionCookie(res: Response, signedToken: string, expiresAt: Date): void {
  res.cookie(SESSION_COOKIE_NAME, signedToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    expires: expiresAt,
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

export function parseCookieHeader(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx > 0) {
      const key = pair.slice(0, idx).trim();
      if (key === name) {
        return decodeURIComponent(pair.slice(idx + 1).trim());
      }
    }
  }
  return null;
}
