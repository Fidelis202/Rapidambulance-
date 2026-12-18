import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq, ilike } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users, userSessions } from '../db/schema.ts';
import {
  computeEffectivePermissions,
  isValidRole,
  type OrganisationType,
  type PermissionKey,
  type RoleKey,
} from '../lib/rbac.ts';
import {
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  validateSessionFromToken,
} from '../server/session.ts';
import { recordSecurityAudit } from '../server/audit.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: typeof users.$inferSelect;
  authSession?: typeof userSessions.$inferSelect;
  activeRole?: RoleKey;
  activeOrganisationId?: string | null;
  activeOrganisationType?: OrganisationType;
  effectivePermissions?: PermissionKey[];
  authMethod?: 'session_bearer' | 'session_cookie' | 'firebase';
}

function getAllowedHost(req: Request): string {
  const fwd = req.headers['x-forwarded-host'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim().toLowerCase();
  return String(req.headers.host || '').toLowerCase();
}

function passesCookieCsrfCheck(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  if (req.headers['x-requested-with']) return true;
  const host = getAllowedHost(req);
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin) {
    try {
      const parsed = new URL(origin);
      return parsed.host.toLowerCase() === host;
    } catch {
      return false;
    }
  }
  const referer = req.headers.referer;
  if (typeof referer === 'string' && referer) {
    try {
      const parsed = new URL(referer);
      return parsed.host.toLowerCase() === host;
    } catch {
      return false;
    }
  }
  return false;
}

function attachResolvedContext(
  req: AuthRequest,
  dbUser: typeof users.$inferSelect,
  session?: typeof userSessions.$inferSelect,
) {
  req.dbUser = dbUser;
  req.authSession = session;

  // Validate activeRole strictly against trusted DB user & explicitly granted additionalRolesJson
  let resolvedRole: RoleKey = isValidRole(dbUser.role) ? dbUser.role : 'PATIENT';
  let resolvedOrgId: string | null = dbUser.organisationId ?? null;
  let resolvedOrgType = (dbUser.organisationType || '') as OrganisationType;

  const requestedRoleHeader = req.headers['x-active-role'];
  if (typeof requestedRoleHeader === 'string' && requestedRoleHeader.trim() && isValidRole(requestedRoleHeader.trim())) {
    const extraRoles = Array.isArray(dbUser.additionalRolesJson)
      ? (dbUser.additionalRolesJson as Array<{ role?: string; organisationId?: string | null; organisationType?: string }>)
      : [];
    const matched = extraRoles.find((r) => r.role === requestedRoleHeader.trim());
    if (matched) {
      resolvedRole = requestedRoleHeader.trim() as RoleKey;
      if (matched.organisationId !== undefined) resolvedOrgId = matched.organisationId ?? null;
      if (matched.organisationType !== undefined) resolvedOrgType = (matched.organisationType || '') as OrganisationType;
    }
  }

  req.activeRole = resolvedRole;
  req.activeOrganisationId = resolvedOrgId;
  req.activeOrganisationType = resolvedOrgType;
  req.effectivePermissions = computeEffectivePermissions(
    resolvedRole,
    dbUser.extraPermissionsJson,
    dbUser.deniedPermissionsJson,
  );
}

export async function resolveAuthFromCredentials(
  bearerToken: string | null,
  cookieToken: string | null,
): Promise<{
  dbUser: typeof users.$inferSelect;
  session?: typeof userSessions.$inferSelect;
  firebaseDecoded?: DecodedIdToken;
  method: 'session_bearer' | 'session_cookie' | 'firebase';
} | null> {
  // 1. Check Bearer token first (RapidAmbulance signed session OR Firebase ID token)
  if (bearerToken) {
    if (bearerToken.startsWith('ra_sess_')) {
      const validated = await validateSessionFromToken(bearerToken);
      if (!validated) return null;
      return {
        dbUser: validated.user,
        session: validated.session,
        method: 'session_bearer',
      };
    }

    // Try Firebase ID Token
    try {
      const decoded = await adminAuth.verifyIdToken(bearerToken);
      const email = decoded.email ?? `${decoded.uid}@rapidambulance.ng`;
      const fullName = decoded.name ?? 'RapidAmbulance User';
      const existing = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);

      let dbUser: typeof users.$inferSelect;
      if (existing.length > 0) {
        dbUser = existing[0];
      } else {
        const superAdminEmail = process.env['SUPER_ADMIN_EMAIL']?.trim().toLowerCase();
        const isConfiguredOwner =
          Boolean(superAdminEmail) &&
          decoded.email_verified === true &&
          email.toLowerCase() === superAdminEmail;

        const existingByEmail =
          decoded.email_verified === true && decoded.email
            ? await db.select().from(users).where(ilike(users.email, email.toLowerCase())).limit(1)
            : [];

        if (
          existingByEmail.length > 0 &&
          (existingByEmail[0].uid.startsWith('local_') || existingByEmail[0].uid.startsWith('admin_'))
        ) {
          const [linked] = await db
            .update(users)
            .set({
              uid: decoded.uid,
              role: isConfiguredOwner ? 'SUPER_ADMIN' : existingByEmail[0].role,
              updatedAt: new Date(),
            })
            .where(eq(users.id, existingByEmail[0].id))
            .returning();
          dbUser = linked;
        } else {
          const inserted = await db
            .insert(users)
            .values({
              uid: decoded.uid,
              email,
              fullName,
              role: isConfiguredOwner ? 'SUPER_ADMIN' : 'PATIENT',
              accountStatus: 'ACTIVE',
              verificationStatus: 'VERIFIED',
            })
            .onConflictDoUpdate({
              target: users.uid,
              set: { email },
            })
            .returning();
          dbUser = inserted[0];
        }
      }
      return { dbUser, firebaseDecoded: decoded, method: 'firebase' };
    } catch {
      return null;
    }
  }

  // 2. Check HttpOnly session cookie
  if (cookieToken && cookieToken.startsWith('ra_sess_')) {
    const validated = await validateSessionFromToken(cookieToken);
    if (!validated) return null;
    return {
      dbUser: validated.user,
      session: validated.session,
      method: 'session_cookie',
    };
  }

  return null;
}

export const authenticateUser = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  const bearerToken =
    authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : null;
  const cookieToken = parseCookieHeader(req.headers.cookie, SESSION_COOKIE_NAME);

  if (!bearerToken && !cookieToken) {
    res.status(401).json({ error: 'Unauthorized: Authentication required' });
    return;
  }

  const resolved = await resolveAuthFromCredentials(bearerToken, cookieToken);
  if (!resolved) {
    await recordSecurityAudit(
      {
        action: 'AUTH_INVALID_OR_EXPIRED_SESSION',
        targetEntity: 'Session',
        result: 'DENIED',
      },
      req,
    );
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session' });
    return;
  }

  if (resolved.method === 'session_cookie' && !passesCookieCsrfCheck(req)) {
    await recordSecurityAudit(
      {
        userId: resolved.dbUser.id,
        actorEmail: resolved.dbUser.email,
        actorRole: resolved.dbUser.role,
        action: 'CSRF_ORIGIN_BLOCKED',
        targetEntity: 'Session',
        result: 'DENIED',
      },
      req,
    );
    res.status(403).json({ error: 'Forbidden: Cross-origin request check failed' });
    return;
  }

  req.user = resolved.firebaseDecoded;
  req.authMethod = resolved.method;
  attachResolvedContext(req, resolved.dbUser, resolved.session);
  next();
};

// Keep backward-compatible alias
export const requireAuth = authenticateUser;

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  const bearerToken =
    authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : null;
  const cookieToken = parseCookieHeader(req.headers.cookie, SESSION_COOKIE_NAME);

  if (bearerToken || cookieToken) {
    try {
      const resolved = await resolveAuthFromCredentials(bearerToken, cookieToken);
      if (resolved && resolved.dbUser.accountStatus !== 'SUSPENDED' && resolved.dbUser.accountStatus !== 'DEACTIVATED') {
        req.user = resolved.firebaseDecoded;
        req.authMethod = resolved.method;
        attachResolvedContext(req, resolved.dbUser, resolved.session);
      }
    } catch {
      // Guest flow proceeds without session
    }
  }
  next();
};

export const requireActiveSession = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const dbUser = req.dbUser;
  if (!dbUser) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const status = dbUser.accountStatus;
  if (!dbUser.isActive || status === 'SUSPENDED' || status === 'REJECTED' || status === 'DEACTIVATED' || status === 'EXPIRED') {
    await recordSecurityAudit(
      {
        userId: dbUser.id,
        actorEmail: dbUser.email,
        actorRole: dbUser.role,
        action: 'BLOCKED_INACTIVE_ACCOUNT',
        targetEntity: 'User',
        targetId: dbUser.id,
        result: 'DENIED',
        details: { accountStatus: status, isActive: dbUser.isActive },
      },
      req,
    );
    res.status(403).json({
      error: `Account ${status.toLowerCase()}. Access to operational resources is revoked.`,
      accountStatus: status,
    });
    return;
  }
  next();
};

export const requireVerifiedAccount = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const dbUser = req.dbUser;
  if (!dbUser) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (dbUser.accountStatus === 'PENDING' || dbUser.verificationStatus === 'PENDING') {
    await recordSecurityAudit(
      {
        userId: dbUser.id,
        actorEmail: dbUser.email,
        actorRole: dbUser.role,
        action: 'PENDING_ACCOUNT_BLOCKED',
        targetEntity: 'User',
        targetId: dbUser.id,
        result: 'DENIED',
      },
      req,
    );
    res.status(403).json({
      error: 'Account pending administrative verification. Only verification workflow access is permitted.',
      accountStatus: dbUser.accountStatus,
      verificationStatus: dbUser.verificationStatus,
    });
    return;
  }
  next();
};

export function requireRole(...allowedRoles: RoleKey[]) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    const dbUser = req.dbUser;
    const role = req.activeRole;
    if (!dbUser || !role) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!allowedRoles.includes(role)) {
      await recordSecurityAudit(
        {
          userId: dbUser.id,
          actorEmail: dbUser.email,
          actorRole: role,
          action: 'ROLE_ACCESS_DENIED',
          targetEntity: 'Endpoint',
          result: 'DENIED',
          details: { requiredRoles: allowedRoles },
        },
        req,
      );
      res.status(403).json({
        error: `Forbidden: Role ${role} is not authorised for this resource.`,
      });
      return;
    }
    next();
  };
}

export function requirePermission(...requiredPermissions: PermissionKey[]) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    const dbUser = req.dbUser;
    const perms = req.effectivePermissions ?? [];
    if (!dbUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const allowed = requiredPermissions.some((p) => perms.includes(p));
    if (!allowed) {
      await recordSecurityAudit(
        {
          userId: dbUser.id,
          actorEmail: dbUser.email,
          actorRole: req.activeRole ?? dbUser.role,
          action: 'PERMISSION_DENIED',
          targetEntity: 'Permission',
          result: 'DENIED',
          details: { requiredPermissions },
        },
        req,
      );
      res.status(403).json({
        error: 'Forbidden: Insufficient permissions.',
      });
      return;
    }
    next();
  };
}

export function requireOrganisationAccess(
  allowedOrgTypes: OrganisationType[],
  resolveTargetOrgId?: (req: AuthRequest) => string | null | undefined,
) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    const dbUser = req.dbUser;
    if (!dbUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const userOrgType = req.activeOrganisationType ?? (dbUser.organisationType as OrganisationType);
    const userOrgId = req.activeOrganisationId ?? dbUser.organisationId;

    if (!allowedOrgTypes.includes(userOrgType)) {
      await recordSecurityAudit(
        {
          userId: dbUser.id,
          actorEmail: dbUser.email,
          actorRole: req.activeRole ?? dbUser.role,
          action: 'ORGANISATION_TYPE_DENIED',
          targetEntity: 'Organisation',
          result: 'DENIED',
          details: { userOrgType, allowedOrgTypes },
        },
        req,
      );
      res.status(403).json({ error: 'Forbidden: Organisation scope mismatch.' });
      return;
    }

    if (userOrgType !== 'OWNED_FLEET' && !userOrgId) {
      res.status(403).json({ error: 'Forbidden: No verified organisation bound to this account.' });
      return;
    }

    if (resolveTargetOrgId) {
      const targetOrgId = resolveTargetOrgId(req);
      if (targetOrgId && userOrgId && targetOrgId !== userOrgId) {
        await recordSecurityAudit(
          {
            userId: dbUser.id,
            actorEmail: dbUser.email,
            actorRole: req.activeRole ?? dbUser.role,
            action: 'CROSS_TENANT_IDOR_BLOCKED',
            targetEntity: 'Organisation',
            targetId: targetOrgId,
            result: 'DENIED',
            details: { userOrgId, attemptedOrgId: targetOrgId },
          },
          req,
        );
        res.status(403).json({ error: 'Forbidden: Cannot access another organisation’s records.' });
        return;
      }
    }

    next();
  };
}

export function requireOwnership(
  checkFn: (req: AuthRequest) => Promise<boolean> | boolean,
) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    const dbUser = req.dbUser;
    if (!dbUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const ok = await checkFn(req);
    if (!ok) {
      await recordSecurityAudit(
        {
          userId: dbUser.id,
          actorEmail: dbUser.email,
          actorRole: req.activeRole ?? dbUser.role,
          action: 'OWNERSHIP_CHECK_DENIED',
          targetEntity: 'Resource',
          targetId: String(req.params.id ?? ''),
          result: 'DENIED',
        },
        req,
      );
      res.status(403).json({ error: 'Forbidden: You do not own or have assignment to this resource.' });
      return;
    }
    next();
  };
}
