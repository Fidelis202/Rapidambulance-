import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { and, count, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  ambulances,
  auditLogs,
  bloodBanks,
  bloodRequests,
  corporateAccounts,
  corporateEmployees,
  corporateStandbyRequests,
  crewMembers,
  dispatchNotificationLogs,
  emergencyAssignments,
  emergencyRequests,
  emergencyTriageAssessments,
  firstResponders,
  fleetMaintenanceLogs,
  gpsLocationHistory,
  hospitalCapacityHistory,
  hospitalReferrals,
  hospitals,
  incidentEvents,
  ledgerTransactions,
  medicalProducts,
  oxygenOrders,
  oxygenSuppliers,
  patientProfiles,
  providers,
  responderAssignments,
  supplyOrders,
  supportTickets,
  systemSettings,
  users,
} from '../db/schema.ts';
import {
  ALL_PERMISSIONS,
  ALL_ROLES,
  computeEffectivePermissions,
  getDefaultPathForRole,
  getPortalForRole,
  isValidRole,
  ROLE_DEFINITIONS,
  type PortalKey,
  type RoleKey,
} from '../lib/rbac.ts';
import {
  authenticateUser,
  optionalAuth,
  requireActiveSession,
  requireOrganisationAccess,
  requirePermission,
  requireRole,
  requireVerifiedAccount,
  type AuthRequest,
} from '../middleware/auth.ts';
import { recordSecurityAudit } from './audit.ts';
import {
  canTransitionEmergencyStatus,
  evaluateTriageAssessment,
} from './dispatchEngine.ts';
import { registerDispatchRoutes } from './dispatchRoutes.ts';
import { registerEcosystemRoutes } from './ecosystemRoutes.ts';
import { registerTrackingRoutes } from './trackingRoutes.ts';
import { seedLagosPilotTerritory } from './pilotSeed.ts';
import {
  clearSessionCookie,
  createUserSession,
  hashPassword,
  parseCookieHeader,
  revokeAllUserSessions,
  revokeSessionByToken,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  verifyPassword,
} from './session.ts';

export type BroadcastFn = (eventName: string, payload: unknown, room?: string) => void;

export function sanitizeUser(user: typeof users.$inferSelect) {
  const { passwordHash: _omitted, ...safe } = user;
  const activeRole = isValidRole(user.role) ? user.role : 'PATIENT';
  return {
    ...safe,
    portal: getPortalForRole(activeRole),
    defaultPath: getDefaultPathForRole(activeRole, user.accountStatus),
    permissions: computeEffectivePermissions(
      activeRole,
      user.extraPermissionsJson,
      user.deniedPermissionsJson,
    ),
  };
}

export function registerApiRoutes(app: Express, broadcastEvent: BroadcastFn): void {
  // 1. Health & Bootstrap Status
  app.get('/api/v1/health', (_req, res) => {
    res.json({ status: 'ok', service: 'RapidAmbulance API v1', timestamp: new Date().toISOString() });
  });

  app.get('/api/v1/auth/bootstrap-status', async (_req, res) => {
    try {
      const superAdmins = await db
        .select({ value: count() })
        .from(users)
        .where(and(eq(users.role, 'SUPER_ADMIN'), eq(users.isActive, true)));
      res.json({ needsSuperAdminSetup: Number(superAdmins[0]?.value ?? 0) === 0 });
    } catch {
      res.json({ needsSuperAdminSetup: false });
    }
  });

  // Explicit pilot data seeder (only populates when tables are empty)
  app.post('/api/v1/system/seed-pilot', async (_req, res) => {
    try {
      const result = await seedLagosPilotTerritory();
      res.json(result);
    } catch (error) {
      console.error('Pilot seed failed:', error);
      res.status(500).json({ error: 'Unable to initialize pilot data. Check database schema.' });
    }
  });

  // 2. Role-Aware Authentication, Registration & Session Lifecycle
  const registerSchema = z
    .object({
      email: z.string().email().max(180),
      password: z.string().min(8, 'Password must be at least 8 characters').max(128),
      fullName: z.string().min(2).max(120),
      phone: z.string().min(6).max(30),
      registrationType: z
        .enum([
          'PATIENT',
          'PROVIDER',
          'HOSPITAL',
          'CORPORATE',
          'BLOOD_BANK',
          'OXYGEN_SUPPLIER',
          'MEDICAL_VENDOR',
          'FIRST_RESPONDER',
        ])
        .default('PATIENT'),
      organisationName: z.string().max(160).optional().default(''),
      address: z.string().max(250).optional().default('Lagos, Nigeria'),
      territory: z.string().max(100).optional().default('Lagos'),
      cacNumber: z.string().max(40).optional().default(''),
      licenceRef: z.string().max(80).optional().default(''),
      industry: z.string().max(100).optional().default('Corporate'),
      planTier: z.enum(['BASIC_CORPORATE', 'BUSINESS_PLUS', 'ENTERPRISE', 'INSTITUTIONAL', 'EVENT_COVERAGE']).optional().default('ENTERPRISE'),
    })
    .strict();

  app.post('/api/v1/auth/register', async (req: Request, res: Response) => {
    try {
      // Block any attempt to inject privileged roles, permissions, orgIds, or statuses
      const raw = req.body ?? {};
      const forbiddenKeys = ['role', 'permissions', 'extraPermissionsJson', 'organisationId', 'accountStatus', 'verificationStatus', 'isActive', 'tokenVersion'];
      const hasForbidden = forbiddenKeys.some((k) => k in raw);
      const requestedRole = typeof raw.role === 'string' ? raw.role.toUpperCase() : '';
      if (hasForbidden || ['SUPER_ADMIN', 'DISPATCHER', 'DISPATCH_SUPERVISOR', 'OPERATIONS_MANAGER', 'FLEET_MANAGER'].includes(requestedRole)) {
        await recordSecurityAudit(
          {
            actorEmail: typeof raw.email === 'string' ? raw.email : 'anonymous',
            actorRole: 'GUEST',
            action: 'PRIVILEGE_ESCALATION_BLOCKED',
            targetEntity: 'Registration',
            result: 'DENIED',
            details: { attemptedKeys: Object.keys(raw), requestedRole },
          },
          req,
        );
        res.status(403).json({
          error: 'Forbidden: Role, permissions, and account status cannot be specified during public registration.',
        });
        return;
      }

      const parsed = registerSchema.safeParse(raw);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid registration details', details: parsed.error.flatten() });
        return;
      }

      const emailLower = parsed.data.email.trim().toLowerCase();
      const existing = await db.select().from(users).where(ilike(users.email, emailLower)).limit(1);
      if (existing.length > 0) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const passwordHash = hashPassword(parsed.data.password);
      const uid = `local_${crypto.randomUUID()}`;
      const regType = parsed.data.registrationType;

      let assignedRole: RoleKey = 'PATIENT';
      let accountStatus = 'ACTIVE';
      let verificationStatus = 'VERIFIED';
      let organisationType = '';
      let organisationId: string | null = null;

      // Create user first for org owner reference when needed
      if (regType === 'PATIENT') {
        assignedRole = 'PATIENT';
      } else {
        accountStatus = 'PENDING';
        verificationStatus = 'PENDING';
      }

      const [createdUser] = await db
        .insert(users)
        .values({
          uid,
          email: emailLower,
          fullName: parsed.data.fullName.trim(),
          phone: parsed.data.phone.trim(),
          passwordHash,
          role: assignedRole,
          accountStatus,
          verificationStatus,
        })
        .returning();

      if (regType === 'PROVIDER') {
        assignedRole = 'AMBULANCE_PROVIDER_OWNER';
        organisationType = 'PROVIDER';
        const [prov] = await db
          .insert(providers)
          .values({
            ownerUserId: createdUser.id,
            businessName: parsed.data.organisationName || `${parsed.data.fullName} EMS`,
            cacNumber: parsed.data.cacNumber,
            contactPerson: parsed.data.fullName,
            phone: parsed.data.phone,
            email: emailLower,
            officeAddress: parsed.data.address,
            territory: parsed.data.territory,
            verificationStatus: 'SUBMITTED',
            licenceRef: parsed.data.licenceRef,
          })
          .returning();
        organisationId = prov.id;
      } else if (regType === 'HOSPITAL') {
        assignedRole = 'HOSPITAL_ADMIN';
        organisationType = 'HOSPITAL';
        const [hosp] = await db
          .insert(hospitals)
          .values({
            name: parsed.data.organisationName || `${parsed.data.fullName} Medical Centre`,
            territory: parsed.data.territory,
            address: parsed.data.address,
            phone: parsed.data.phone,
            emergencyContact: parsed.data.phone,
            lat: 6.4541,
            lng: 3.4284,
            verificationStatus: 'PENDING',
            receivingStatus: 'UNKNOWN',
            servicesJson: ['General Emergency'],
          })
          .returning();
        organisationId = hosp.id;
      } else if (regType === 'CORPORATE') {
        assignedRole = 'CORPORATE_ADMIN';
        organisationType = 'CORPORATE';
        const [corp] = await db
          .insert(corporateAccounts)
          .values({
            ownerUserId: createdUser.id,
            companyName: parsed.data.organisationName || `${parsed.data.fullName} Enterprise`,
            industry: parsed.data.industry,
            contactPerson: parsed.data.fullName,
            email: emailLower,
            phone: parsed.data.phone,
            locationsSummary: parsed.data.address,
            planTier: parsed.data.planTier,
            status: 'PENDING',
          })
          .returning();
        organisationId = corp.id;
      } else if (regType === 'BLOOD_BANK') {
        assignedRole = 'BLOOD_BANK_ADMIN';
        organisationType = 'BLOOD_BANK';
        const [bank] = await db
          .insert(bloodBanks)
          .values({
            ownerUserId: createdUser.id,
            name: parsed.data.organisationName || `${parsed.data.fullName} Blood Bank`,
            territory: parsed.data.territory,
            licenceNumber: parsed.data.licenceRef || 'PENDING-VERIFICATION',
            address: parsed.data.address,
            phone: parsed.data.phone,
          })
          .returning();
        organisationId = bank.id;
      } else if (regType === 'OXYGEN_SUPPLIER') {
        assignedRole = 'OXYGEN_SUPPLIER';
        organisationType = 'OXYGEN_SUPPLIER';
        const [sup] = await db
          .insert(oxygenSuppliers)
          .values({
            ownerUserId: createdUser.id,
            name: parsed.data.organisationName || `${parsed.data.fullName} Medical Gases`,
            territory: parsed.data.territory,
            phone: parsed.data.phone,
            status: 'PENDING',
          })
          .returning();
        organisationId = sup.id;
      } else if (regType === 'MEDICAL_VENDOR') {
        assignedRole = 'MEDICAL_VENDOR';
        organisationType = 'MEDICAL_VENDOR';
        organisationId = createdUser.id;
      } else if (regType === 'FIRST_RESPONDER') {
        assignedRole = 'FIRST_RESPONDER';
        organisationType = 'RESPONDER';
        const [resp] = await db
          .insert(firstResponders)
          .values({
            userId: createdUser.id,
            fullName: parsed.data.fullName,
            phone: parsed.data.phone,
            territory: parsed.data.territory,
            qualification: parsed.data.industry || 'Emergency First Responder',
            licenceRef: parsed.data.licenceRef || 'PENDING-VERIFICATION',
            verificationStatus: 'PENDING',
            availabilityStatus: 'OFF_DUTY',
            lat: 6.4541,
            lng: 3.4284,
          })
          .returning();
        organisationId = resp.id;
      }

      const [finalUser] = await db
        .update(users)
        .set({
          role: assignedRole,
          organisationId,
          organisationType,
          accountStatus,
          verificationStatus,
        })
        .where(eq(users.id, createdUser.id))
        .returning();

      const { signedToken, expiresAt } = await createUserSession(finalUser, req);
      setSessionCookie(res, signedToken, expiresAt);

      await recordSecurityAudit(
        {
          userId: finalUser.id,
          actorEmail: finalUser.email,
          actorRole: finalUser.role,
          action: 'REGISTER_SUCCESS',
          targetEntity: 'User',
          targetId: finalUser.id,
          result: 'SUCCESS',
          details: { registrationType: regType, accountStatus, organisationId },
        },
        req,
      );

      res.status(201).json({
        user: sanitizeUser(finalUser),
        sessionToken: signedToken,
      });
    } catch (error) {
      console.error('Registration error:', error);
      res.status(500).json({ error: 'Registration failed' });
    }
  });

  app.post('/api/v1/auth/login', async (req: Request, res: Response) => {
    try {
      const schema = z.object({
        email: z.string().email(),
        password: z.string().min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const emailLower = parsed.data.email.trim().toLowerCase();
      const found = await db.select().from(users).where(ilike(users.email, emailLower)).limit(1);
      const user = found[0];

      if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
        await recordSecurityAudit(
          {
            userId: user?.id ?? '',
            actorEmail: emailLower,
            actorRole: user?.role ?? 'GUEST',
            action: 'LOGIN_FAILED',
            targetEntity: 'Session',
            result: 'FAILED',
          },
          req,
        );
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      if (!user.isActive || ['SUSPENDED', 'REJECTED', 'DEACTIVATED', 'EXPIRED'].includes(user.accountStatus)) {
        await recordSecurityAudit(
          {
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.role,
            action: 'LOGIN_BLOCKED_INACTIVE',
            targetEntity: 'User',
            targetId: user.id,
            result: 'DENIED',
            details: { accountStatus: user.accountStatus },
          },
          req,
        );
        res.status(403).json({
          error: `Account is ${user.accountStatus.toLowerCase()}. Contact platform administration.`,
          accountStatus: user.accountStatus,
        });
        return;
      }

      const { signedToken, expiresAt } = await createUserSession(user, req);
      setSessionCookie(res, signedToken, expiresAt);

      await recordSecurityAudit(
        {
          userId: user.id,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'LOGIN_SUCCESS',
          targetEntity: 'Session',
          targetId: user.id,
          result: 'SUCCESS',
        },
        req,
      );

      res.json({
        user: sanitizeUser(user),
        sessionToken: signedToken,
      });
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ error: 'Login failed' });
    }
  });

  app.post('/api/v1/auth/logout', optionalAuth, async (req: AuthRequest, res: Response) => {
    const authHeader = req.headers.authorization;
    const bearer = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const cookie = parseCookieHeader(req.headers.cookie, SESSION_COOKIE_NAME);
    if (bearer) await revokeSessionByToken(bearer);
    if (cookie) await revokeSessionByToken(cookie);
    clearSessionCookie(res);

    if (req.dbUser) {
      await recordSecurityAudit(
        {
          userId: req.dbUser.id,
          actorEmail: req.dbUser.email,
          actorRole: req.activeRole ?? req.dbUser.role,
          action: 'LOGOUT',
          targetEntity: 'Session',
          targetId: req.dbUser.id,
          result: 'SUCCESS',
        },
        req,
      );
    }
    res.json({ loggedOut: true });
  });

  app.post('/api/v1/auth/password-recovery', async (req: Request, res: Response) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email) {
      res.status(400).json({ error: 'Email is required' });
      return;
    }
    await recordSecurityAudit(
      {
        actorEmail: email,
        actorRole: 'GUEST',
        action: 'PASSWORD_RECOVERY_REQUESTED',
        targetEntity: 'User',
        result: 'SUCCESS',
      },
      req,
    );
    res.json({
      message: 'If an account matches this email, recovery instructions have been recorded and queued.',
    });
  });

  // One-time First-Run Super Admin Claim (strictly locked forever once 1 Super Admin exists)
  app.post('/api/v1/auth/claim-super-admin', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const existingAdmins = await db
        .select({ value: count() })
        .from(users)
        .where(and(eq(users.role, 'SUPER_ADMIN'), eq(users.isActive, true)));

      if (Number(existingAdmins[0]?.value ?? 0) > 0) {
        await recordSecurityAudit(
          {
            userId: req.dbUser?.id ?? '',
            actorEmail: req.dbUser?.email ?? 'anonymous',
            actorRole: req.dbUser?.role ?? 'GUEST',
            action: 'SUPER_ADMIN_CLAIM_BLOCKED',
            targetEntity: 'System',
            result: 'DENIED',
          },
          req,
        );
        res.status(403).json({ error: 'Forbidden: Platform Super Admin has already been provisioned.' });
        return;
      }

      if (req.dbUser) {
        const [promoted] = await db
          .update(users)
          .set({
            role: 'SUPER_ADMIN',
            accountStatus: 'ACTIVE',
            verificationStatus: 'VERIFIED',
            tokenVersion: (req.dbUser.tokenVersion ?? 1) + 1,
            updatedAt: new Date(),
          })
          .where(eq(users.id, req.dbUser.id))
          .returning();

        const { signedToken, expiresAt } = await createUserSession(promoted, req);
        setSessionCookie(res, signedToken, expiresAt);

        await recordSecurityAudit(
          {
            userId: promoted.id,
            actorEmail: promoted.email,
            actorRole: 'SUPER_ADMIN',
            action: 'SUPER_ADMIN_CLAIMED',
            targetEntity: 'User',
            targetId: promoted.id,
            result: 'SUCCESS',
          },
          req,
        );
        res.json({ user: sanitizeUser(promoted), sessionToken: signedToken });
        return;
      }

      const schema = z.object({
        email: z.string().email(),
        password: z.string().min(10, 'Super Admin password must be at least 10 characters'),
        fullName: z.string().min(2).max(120),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid Super Admin setup details', details: parsed.error.flatten() });
        return;
      }

      const emailLower = parsed.data.email.trim().toLowerCase();
      const existingByEmail = await db.select().from(users).where(ilike(users.email, emailLower)).limit(1);
      let created: typeof users.$inferSelect;
      if (existingByEmail.length > 0) {
        const [updated] = await db
          .update(users)
          .set({
            fullName: parsed.data.fullName.trim(),
            passwordHash: hashPassword(parsed.data.password),
            role: 'SUPER_ADMIN',
            organisationId: null,
            organisationType: '',
            accountStatus: 'ACTIVE',
            verificationStatus: 'VERIFIED',
            isActive: true,
            tokenVersion: (existingByEmail[0].tokenVersion ?? 1) + 1,
            updatedAt: new Date(),
          })
          .where(eq(users.id, existingByEmail[0].id))
          .returning();
        created = updated;
      } else {
        const [inserted] = await db
          .insert(users)
          .values({
            uid: `admin_${crypto.randomUUID()}`,
            email: emailLower,
            fullName: parsed.data.fullName.trim(),
            passwordHash: hashPassword(parsed.data.password),
            role: 'SUPER_ADMIN',
            accountStatus: 'ACTIVE',
            verificationStatus: 'VERIFIED',
          })
          .returning();
        created = inserted;
      }

      const { signedToken, expiresAt } = await createUserSession(created, req);
      setSessionCookie(res, signedToken, expiresAt);

      await recordSecurityAudit(
        {
          userId: created.id,
          actorEmail: created.email,
          actorRole: 'SUPER_ADMIN',
          action: 'SUPER_ADMIN_CLAIMED',
          targetEntity: 'User',
          targetId: created.id,
          result: 'SUCCESS',
        },
        req,
      );

      res.status(201).json({ user: sanitizeUser(created), sessionToken: signedToken });
    } catch (error) {
      console.error('Claim super admin error:', error);
      res.status(500).json({ error: 'Failed to provision Super Admin' });
    }
  });

  app.post('/api/v1/auth/sync', authenticateUser, async (req: AuthRequest, res) => {
    try {
      res.json({ user: sanitizeUser(req.dbUser!) });
    } catch (error) {
      console.error('Auth sync error:', error);
      res.status(500).json({ error: 'Failed to sync user profile' });
    }
  });

  app.get('/api/v1/auth/me', authenticateUser, async (req: AuthRequest, res) => {
    res.json({
      user: sanitizeUser(req.dbUser!),
      activeRole: req.activeRole,
      activeOrganisationId: req.activeOrganisationId,
      activeOrganisationType: req.activeOrganisationType,
      permissions: req.effectivePermissions,
    });
  });

  // 3. Patient Portal Routes (Strictly Owner-Only)
  app.get(
    '/api/v1/patient/profile',
    authenticateUser,
    requireActiveSession,
    requireRole('PATIENT', 'CORPORATE_EMPLOYEE'),
    async (req: AuthRequest, res) => {
      try {
        const userId = req.dbUser!.id;
        const rows = await db.select().from(patientProfiles).where(eq(patientProfiles.userId, userId)).limit(1);
        const history = await db
          .select()
          .from(emergencyRequests)
          .where(eq(emergencyRequests.patientUserId, userId))
          .orderBy(desc(emergencyRequests.createdAt))
          .limit(20);
        res.json({ user: sanitizeUser(req.dbUser!), profile: rows[0] ?? null, history });
      } catch (error) {
        console.error('Patient profile error:', error);
        res.status(500).json({ error: 'Failed to load patient profile' });
      }
    },
  );

  const patientProfileSchema = z.object({
    fullName: z.string().min(2).max(120).optional(),
    phone: z.string().min(6).max(30).optional(),
    bloodGroup: z.string().max(10).optional(),
    allergies: z.string().max(500).optional(),
    chronicConditions: z.string().max(500).optional(),
    emergencyContactsJson: z
      .array(z.object({ name: z.string(), relationship: z.string(), phone: z.string() }))
      .optional(),
    dependantsJson: z
      .array(z.object({ name: z.string(), age: z.string(), bloodGroup: z.string().optional() }))
      .optional(),
  });

  app.put(
    '/api/v1/patient/profile',
    authenticateUser,
    requireActiveSession,
    requireRole('PATIENT', 'CORPORATE_EMPLOYEE'),
    async (req: AuthRequest, res) => {
      try {
        const parsed = patientProfileSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid profile data', details: parsed.error.flatten() });
          return;
        }
        const userId = req.dbUser!.id;
        if (parsed.data.fullName || parsed.data.phone) {
          await db
            .update(users)
            .set({
              ...(parsed.data.fullName ? { fullName: parsed.data.fullName } : {}),
              ...(parsed.data.phone ? { phone: parsed.data.phone } : {}),
              updatedAt: new Date(),
            })
            .where(eq(users.id, userId));
        }
        const upserted = await db
          .insert(patientProfiles)
          .values({
            userId,
            bloodGroup: parsed.data.bloodGroup ?? '',
            allergies: parsed.data.allergies ?? '',
            chronicConditions: parsed.data.chronicConditions ?? '',
            emergencyContactsJson: parsed.data.emergencyContactsJson ?? [],
            dependantsJson: parsed.data.dependantsJson ?? [],
            ndpaConsentAt: new Date(),
          })
          .onConflictDoUpdate({
            target: patientProfiles.userId,
            set: {
              bloodGroup: parsed.data.bloodGroup ?? '',
              allergies: parsed.data.allergies ?? '',
              chronicConditions: parsed.data.chronicConditions ?? '',
              emergencyContactsJson: parsed.data.emergencyContactsJson ?? [],
              dependantsJson: parsed.data.dependantsJson ?? [],
              updatedAt: new Date(),
            },
          })
          .returning();

        await recordSecurityAudit(
          {
            userId,
            actorEmail: req.dbUser!.email,
            actorRole: req.activeRole,
            action: 'PATIENT_PROFILE_UPDATED',
            targetEntity: 'PatientProfile',
            targetId: userId,
            result: 'SUCCESS',
          },
          req,
        );
        res.json({ profile: upserted[0] });
      } catch (error) {
        console.error('Profile update failed:', error);
        res.status(500).json({ error: 'Failed to update patient profile' });
      }
    },
  );

  // 4. Emergency Requests (Guest SOS never blocked; detail & list access strictly authorized!)
  const createEmergencySchema = z.object({
    callerName: z.string().max(120).optional().default('Emergency Caller'),
    callerPhone: z.string().min(6, 'Phone number is required').max(30),
    category: z.string().min(2).max(80),
    patientCount: z.number().int().min(1).max(50).optional().default(1),
    addressText: z.string().min(3, 'Address or landmark is required').max(300),
    landmark: z.string().max(200).optional().default(''),
    description: z.string().max(600).optional().default(''),
    lat: z.number().min(-90).max(90).optional().default(6.4541),
    lng: z.number().min(-180).max(180).optional().default(3.4284),
    paymentCoverage: z
      .enum(['POST_SERVICE', 'CORPORATE', 'SPONSORED', 'SUBSIDISED', 'DIRECT'])
      .optional()
      .default('POST_SERVICE'),
  });

  app.post('/api/v1/emergencies', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const parsed = createEmergencySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Please provide caller phone, emergency category, and address.', details: parsed.error.flatten() });
        return;
      }

      const cat = parsed.data.category.toLowerCase();
      const priority =
        cat.includes('cardiac') || cat.includes('unconscious') || cat.includes('stroke') || cat.includes('breathing')
          ? 'CRITICAL'
          : cat.includes('road') || cat.includes('injury') || cat.includes('maternity') || cat.includes('burns') || cat.includes('drowning')
            ? 'HIGH'
            : 'MEDIUM';

      const refNum = Math.floor(10000 + Math.random() * 89999);
      const referenceCode = `RA-${refNum}`;
      const trackingToken = crypto.randomBytes(16).toString('hex');

      const corporateId =
        req.activeOrganisationType === 'CORPORATE' && req.activeOrganisationId
          ? req.activeOrganisationId
          : null;

      const created = await db
        .insert(emergencyRequests)
        .values({
          referenceCode,
          callerName: parsed.data.callerName || req.dbUser?.fullName || 'Emergency Caller',
          callerPhone: parsed.data.callerPhone,
          patientUserId: req.dbUser?.id ?? null,
          corporateId,
          guestTrackingToken: trackingToken,
          guestTrackingExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          category: parsed.data.category,
          patientCount: parsed.data.patientCount,
          priority,
          addressText: parsed.data.addressText,
          landmark: parsed.data.landmark,
          description: parsed.data.description,
          lat: parsed.data.lat,
          lng: parsed.data.lng,
          status: 'AWAITING_ASSIGNMENT',
          paymentCoverage: corporateId ? 'CORPORATE' : parsed.data.paymentCoverage,
        })
        .returning();

      const emergency = created[0];
      const { guestTrackingToken: _hidden, ...safeEmergency } = emergency;

      await db.insert(incidentEvents).values({
        emergencyId: emergency.id,
        eventType: 'EMERGENCY_RECEIVED',
        fromStatus: '',
        toStatus: 'AWAITING_ASSIGNMENT',
        actorName: emergency.callerName,
        actorRole: req.dbUser ? req.activeRole ?? 'PATIENT' : 'GUEST_CALLER',
        notes: `Emergency logged (${emergency.category}) at ${emergency.addressText}`,
        lat: emergency.lat,
        lng: emergency.lng,
      });

      const triageEval = evaluateTriageAssessment({
        category: emergency.category,
        consciousness: cat.includes('unconscious') ? 'UNCONSCIOUS' : 'ALERT',
        breathingStatus: cat.includes('breathing') || cat.includes('cardiac') ? 'DIFFICULT' : 'NORMAL',
        severeBleeding: false,
        seriousInjury: cat.includes('road') || cat.includes('injury'),
        maternityStatus: cat.includes('maternity'),
        ageGroup: cat.includes('child') ? 'CHILD' : cat.includes('elderly') ? 'ELDERLY' : 'ADULT',
        reportedSymptoms: emergency.description || emergency.category,
      });

      await db
        .insert(emergencyTriageAssessments)
        .values({
          emergencyId: emergency.id,
          reportedSymptoms: emergency.description || emergency.category,
          highRiskFlagsJson: triageEval.highRiskFlags,
          recommendedPriority: triageEval.recommendedPriority,
          confirmedPriority: emergency.priority,
          clinicalAssistanceRequested: triageEval.clinicalAssistanceRecommended,
          assessedBy: 'Automated Intake Assessment',
        })
        .onConflictDoNothing();

      await db
        .insert(dispatchNotificationLogs)
        .values({
          idempotencyKey: `sos-${emergency.id}`,
          eventType: 'emergency.created',
          emergencyId: emergency.id,
          channel: 'IN_APP',
          recipientRole: 'DISPATCHER',
          title: `New SOS · ${emergency.referenceCode} (${emergency.priority})`,
          body: `${emergency.category} at ${emergency.addressText}`,
          status: 'DELIVERED',
        })
        .onConflictDoNothing();

      broadcastEvent('emergency.created', safeEmergency, `emergency:${emergency.referenceCode}`);
      broadcastEvent('emergency:received', safeEmergency, `emergency:${emergency.referenceCode}`);
      res.status(201).json({ emergency: safeEmergency, trackingToken });
    } catch (error) {
      console.error('Emergency creation failed:', error);
      res.status(500).json({ error: 'Server error receiving emergency. Please call Nigeria 112 immediately if urgent.' });
    }
  });

  // Only Dispatchers / Operations Managers / Super Admins can list all emergencies
  app.get(
    '/api/v1/emergencies',
    authenticateUser,
    requireActiveSession,
    requirePermission('emergency:read_all'),
    async (_req, res) => {
      try {
        const rows = await db.select().from(emergencyRequests).orderBy(desc(emergencyRequests.createdAt)).limit(50);
        res.json({
          emergencies: rows.map(({ guestTrackingToken: _t, ...e }) => e),
        });
      } catch (error) {
        console.error('Fetch emergencies error:', error);
        res.status(500).json({ error: 'Failed to load emergencies' });
      }
    },
  );

  // Scoped emergency detail: authorized dispatchers, owning patient, assigned unit/hospital, or matching guest trackingToken
  app.get('/api/v1/emergencies/:refOrId', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const param = req.params.refOrId.trim();
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(param);
      const found = await db
        .select()
        .from(emergencyRequests)
        .where(isUuid ? eq(emergencyRequests.id, param) : ilike(emergencyRequests.referenceCode, param))
        .limit(1);

      if (found.length === 0) {
        res.status(404).json({ error: 'Emergency reference not found' });
        return;
      }

      const emergency = found[0];
      const providedToken = String(req.query.token || req.headers['x-tracking-token'] || '').trim();
      const tokenExpired =
        Boolean(emergency.guestTrackingExpiresAt) &&
        new Date(emergency.guestTrackingExpiresAt!).getTime() < Date.now();
      const isClosedForGuest = ['CLOSED', 'CANCELLED', 'COMPLETED', 'HANDED_OVER', 'HANDOVER_COMPLETED'].includes(
        emergency.status,
      );
      const hasValidGuestToken =
        Boolean(providedToken) &&
        Boolean(emergency.guestTrackingToken) &&
        providedToken === emergency.guestTrackingToken &&
        !tokenExpired &&
        !isClosedForGuest;

      const user = req.dbUser;
      const perms = req.effectivePermissions ?? [];
      let isAuthorized = hasValidGuestToken || perms.includes('emergency:read_all');

      if (!isAuthorized && user) {
        if (emergency.patientUserId && emergency.patientUserId === user.id) {
          isAuthorized = true;
        } else if (req.activeOrganisationType === 'CORPORATE' && req.activeOrganisationId && emergency.corporateId === req.activeOrganisationId && perms.includes('corporate:read_incidents')) {
          isAuthorized = true;
        } else if (req.activeOrganisationType === 'HOSPITAL' && req.activeOrganisationId && emergency.targetHospitalId === req.activeOrganisationId) {
          isAuthorized = true;
        } else if (req.activeOrganisationType === 'PROVIDER' && req.activeOrganisationId && emergency.assignedAmbulanceId) {
          const amb = await db.select().from(ambulances).where(eq(ambulances.id, emergency.assignedAmbulanceId)).limit(1);
          if (amb[0]?.providerId === req.activeOrganisationId) isAuthorized = true;
        } else if (req.activeOrganisationType === 'OWNED_FLEET' && emergency.assignedAmbulanceId) {
          const amb = await db.select().from(ambulances).where(eq(ambulances.id, emergency.assignedAmbulanceId)).limit(1);
          if (amb[0]?.ownershipType === 'COMPANY_OWNED') isAuthorized = true;
        }
      }

      if (!isAuthorized) {
        await recordSecurityAudit(
          {
            userId: user?.id ?? '',
            actorEmail: user?.email ?? 'anonymous',
            actorRole: req.activeRole ?? 'GUEST',
            action: 'EMERGENCY_ACCESS_DENIED',
            targetEntity: 'EmergencyRequest',
            targetId: emergency.id,
            result: 'DENIED',
          },
          req,
        );
        res.status(user ? 403 : 401).json({
          error: user
            ? 'Forbidden: You are not authorised to view this emergency record.'
            : 'Unauthorized: Tracking token or authorised sign-in is required to view this emergency.',
        });
        return;
      }

      const [events, ambList, hospList, assignments] = await Promise.all([
        db.select().from(incidentEvents).where(eq(incidentEvents.emergencyId, emergency.id)).orderBy(incidentEvents.createdAt),
        emergency.assignedAmbulanceId
          ? db.select().from(ambulances).where(eq(ambulances.id, emergency.assignedAmbulanceId)).limit(1)
          : Promise.resolve([]),
        emergency.targetHospitalId
          ? db.select().from(hospitals).where(eq(hospitals.id, emergency.targetHospitalId)).limit(1)
          : Promise.resolve([]),
        db.select().from(emergencyAssignments).where(eq(emergencyAssignments.emergencyId, emergency.id)).orderBy(desc(emergencyAssignments.assignedAt)),
      ]);

      let crew: Array<{ id: string; fullName: string; roleType: string; rating: number }> = [];
      let providerName = 'RapidAmbulance Fleet';
      if (ambList[0]) {
        const rawCrew = await db.select().from(crewMembers).where(eq(crewMembers.ambulanceId, ambList[0].id));
        crew = rawCrew.map((c) => ({ id: c.id, fullName: c.fullName, roleType: c.roleType, rating: c.rating }));
        if (ambList[0].providerId) {
          const prov = await db.select().from(providers).where(eq(providers.id, ambList[0].providerId)).limit(1);
          if (prov[0]) providerName = prov[0].businessName;
        }
      }

      const isGuestOrPatient = !perms.includes('emergency:read_all') && (!user || req.activeRole === 'PATIENT');
      const { guestTrackingToken: _t, ...safeEmergency } = emergency;
      const sanitizedAmbulance = ambList[0]
        ? isGuestOrPatient
          ? {
              id: ambList[0].id,
              unitCode: ambList[0].unitCode,
              category: ambList[0].category,
              status: ambList[0].status,
              lat: ambList[0].lat,
              lng: ambList[0].lng,
              heading: ambList[0].heading,
              gpsUpdatedAt: ambList[0].gpsUpdatedAt,
              gpsSource: ambList[0].gpsSource,
              locationConfidence: ambList[0].locationConfidence,
              currentSpeedKmh: ambList[0].currentSpeedKmh,
              currentAccuracyMeters: ambList[0].currentAccuracyMeters,
              providerName,
            }
          : { ...ambList[0], providerName }
        : null;
      const sanitizedCrew = isGuestOrPatient
        ? crew.map((c) => ({ roleType: c.roleType, rating: c.rating }))
        : crew;
      res.json({
        emergency: safeEmergency,
        ambulance: sanitizedAmbulance,
        crew: sanitizedCrew,
        hospital: hospList[0] ?? null,
        assignments,
        events,
      });
    } catch (error) {
      console.error('Get emergency detail error:', error);
      res.status(500).json({ error: 'Failed to retrieve emergency details' });
    }
  });

  app.post('/api/v1/emergencies/:id/cancel', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const id = req.params.id;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : 'Cancelled by caller';
      const found = await db.select().from(emergencyRequests).where(eq(emergencyRequests.id, id)).limit(1);
      if (!found[0]) {
        res.status(404).json({ error: 'Emergency not found' });
        return;
      }

      const providedToken = String(req.headers['x-tracking-token'] || req.body?.trackingToken || '').trim();
      const canCancel =
        (req.effectivePermissions ?? []).includes('emergency:assign') ||
        (req.dbUser && found[0].patientUserId === req.dbUser.id) ||
        (Boolean(providedToken) && providedToken === found[0].guestTrackingToken);

      if (!canCancel) {
        res.status(req.dbUser ? 403 : 401).json({ error: 'Forbidden: Not authorised to cancel this request.' });
        return;
      }

      if (!canTransitionEmergencyStatus(found[0].status, 'CANCELLED')) {
        res.status(400).json({ error: `Cannot cancel emergency in ${found[0].status} state.` });
        return;
      }
      const updated = await db
        .update(emergencyRequests)
        .set({ status: 'CANCELLED', updatedAt: new Date() })
        .where(eq(emergencyRequests.id, id))
        .returning();

      if (found[0].assignedAmbulanceId) {
        await db.update(ambulances).set({ status: 'AVAILABLE' }).where(eq(ambulances.id, found[0].assignedAmbulanceId));
      }

      await db.insert(incidentEvents).values({
        emergencyId: id,
        eventType: 'CANCELLED',
        fromStatus: found[0].status,
        toStatus: 'CANCELLED',
        actorName: req.dbUser?.fullName || 'Caller / Coordinator',
        actorRole: req.activeRole ?? 'CALLER',
        notes: reason,
      });

      const { guestTrackingToken: _t, ...safeUpdated } = updated[0];
      broadcastEvent('emergency:cancelled', safeUpdated, `emergency:${updated[0].referenceCode}`);
      res.json({ emergency: safeUpdated });
    } catch (error) {
      console.error('Cancel emergency error:', error);
      res.status(500).json({ error: 'Failed to cancel emergency' });
    }
  });

  // 5. Emergency Dispatch Command Centre (Modular Phase 1-5 Endpoints)
  registerDispatchRoutes(app, broadcastEvent);

  // 6. Provider / Crew Assignment Response (Strict Organisation & Assignment Scoping)
  async function assertAssignmentAccess(req: AuthRequest, res: Response, assignment: typeof emergencyAssignments.$inferSelect): Promise<boolean> {
    if ((req.effectivePermissions ?? []).includes('emergency:assign')) return true;

    if (req.activeOrganisationType === 'PROVIDER') {
      if (!req.activeOrganisationId || assignment.providerId !== req.activeOrganisationId) {
        res.status(403).json({ error: 'Forbidden: Assignment belongs to a different ambulance provider.' });
        return false;
      }
      if (req.activeRole === 'PROVIDER_STAFF') {
        const crewRows = await db.select().from(crewMembers).where(eq(crewMembers.userId, req.dbUser!.id));
        if (crewRows.length > 0 && !crewRows.some((c) => c.ambulanceId === assignment.ambulanceId)) {
          res.status(403).json({ error: 'Forbidden: Not assigned to this ambulance.' });
          return false;
        }
      }
      return true;
    }

    if (req.activeOrganisationType === 'OWNED_FLEET') {
      const amb = await db.select().from(ambulances).where(eq(ambulances.id, assignment.ambulanceId)).limit(1);
      if (!amb[0] || amb[0].ownershipType !== 'COMPANY_OWNED') {
        res.status(403).json({ error: 'Forbidden: Assignment does not belong to company fleet.' });
        return false;
      }
      if (req.activeRole === 'FLEET_DRIVER' || req.activeRole === 'AMBULANCE_CREW') {
        const crewRows = await db.select().from(crewMembers).where(eq(crewMembers.userId, req.dbUser!.id));
        if (crewRows.length > 0 && !crewRows.some((c) => c.ambulanceId === assignment.ambulanceId)) {
          res.status(403).json({ error: 'Forbidden: Assignment is not scheduled for your unit.' });
          return false;
        }
      }
      return true;
    }

    res.status(403).json({ error: 'Forbidden' });
    return false;
  }

  app.post(
    '/api/v1/assignments/:id/accept',
    authenticateUser,
    requireActiveSession,
    requireVerifiedAccount,
    requirePermission('emergency:update_status'),
    async (req: AuthRequest, res) => {
      try {
        const id = req.params.id;
        const rows = await db.select().from(emergencyAssignments).where(eq(emergencyAssignments.id, id)).limit(1);
        if (!rows[0]) {
          res.status(404).json({ error: 'Assignment not found' });
          return;
        }
        const assignment = rows[0];
        if (!(await assertAssignmentAccess(req, res, assignment))) return;

        await db
          .update(emergencyAssignments)
          .set({ status: 'ACCEPTED', respondedAt: new Date() })
          .where(eq(emergencyAssignments.id, id));

        const [updatedEmergency] = await db
          .update(emergencyRequests)
          .set({ status: 'EN_ROUTE_TO_PATIENT', updatedAt: new Date() })
          .where(eq(emergencyRequests.id, assignment.emergencyId))
          .returning();

        await db.update(ambulances).set({ status: 'EN_ROUTE' }).where(eq(ambulances.id, assignment.ambulanceId));

        await db.insert(incidentEvents).values({
          emergencyId: assignment.emergencyId,
          eventType: 'CREW_ACCEPTED',
          fromStatus: 'ASSIGNED',
          toStatus: 'EN_ROUTE_TO_PATIENT',
          actorName: req.dbUser!.fullName,
          actorRole: req.activeRole ?? 'PROVIDER_CREW',
          notes: 'Crew accepted assignment and departed base.',
        });

        const { guestTrackingToken: _t, ...safeEm } = updatedEmergency;
        broadcastEvent('crew.accepted', safeEm, `emergency:${safeEm.referenceCode}`);
        broadcastEvent('assignment:accepted', safeEm, `emergency:${safeEm.referenceCode}`);
        res.json({ emergency: safeEm });
      } catch (error) {
        console.error('Accept assignment error:', error);
        res.status(500).json({ error: 'Failed to accept assignment' });
      }
    },
  );

  app.post(
    '/api/v1/assignments/:id/reject',
    authenticateUser,
    requireActiveSession,
    requireVerifiedAccount,
    requirePermission('emergency:update_status'),
    async (req: AuthRequest, res) => {
      try {
        const id = req.params.id;
        const reason = typeof req.body?.reason === 'string' ? req.body.reason : 'Crew unavailable / mechanical issue';
        const rows = await db.select().from(emergencyAssignments).where(eq(emergencyAssignments.id, id)).limit(1);
        if (!rows[0]) {
          res.status(404).json({ error: 'Assignment not found' });
          return;
        }
        const assignment = rows[0];
        if (!(await assertAssignmentAccess(req, res, assignment))) return;

        await db
          .update(emergencyAssignments)
          .set({ status: 'REJECTED', respondedAt: new Date(), overrideReason: reason })
          .where(eq(emergencyAssignments.id, id));

        const [updatedEmergency] = await db
          .update(emergencyRequests)
          .set({ status: 'AWAITING_ASSIGNMENT', assignedAmbulanceId: null, updatedAt: new Date() })
          .where(eq(emergencyRequests.id, assignment.emergencyId))
          .returning();

        await db.update(ambulances).set({ status: 'AVAILABLE' }).where(eq(ambulances.id, assignment.ambulanceId));

        await db.insert(incidentEvents).values({
          emergencyId: assignment.emergencyId,
          eventType: 'CREW_REJECTED',
          fromStatus: 'ASSIGNED',
          toStatus: 'AWAITING_ASSIGNMENT',
          actorName: req.dbUser!.fullName,
          actorRole: req.activeRole ?? 'PROVIDER_CREW',
          notes: `Returned to dispatch queue: ${reason}`,
        });

        await db
          .insert(dispatchNotificationLogs)
          .values({
            idempotencyKey: `reject-${assignment.id}`,
            eventType: 'dispatch.rejected',
            emergencyId: assignment.emergencyId,
            channel: 'IN_APP',
            recipientRole: 'DISPATCHER',
            title: `Assignment Rejected · ${updatedEmergency.referenceCode}`,
            body: `Returned to dispatch queue: ${reason}`,
            status: 'DELIVERED',
          })
          .onConflictDoNothing();

        const { guestTrackingToken: _t, ...safeEm } = updatedEmergency;
        broadcastEvent('crew.rejected', safeEm, `emergency:${safeEm.referenceCode}`);
        broadcastEvent('dispatch.rejected', safeEm, `emergency:${safeEm.referenceCode}`);
        broadcastEvent('assignment:rejected', safeEm, `emergency:${safeEm.referenceCode}`);
        res.json({ emergency: safeEm });
      } catch (error) {
        console.error('Reject assignment error:', error);
        res.status(500).json({ error: 'Failed to reject assignment' });
      }
    },
  );

  app.patch(
    '/api/v1/assignments/:id/status',
    authenticateUser,
    requireActiveSession,
    requireVerifiedAccount,
    requirePermission('emergency:update_status'),
    async (req: AuthRequest, res) => {
      try {
        const emergencyId = req.params.id;
        const nextStatus = String(req.body?.status ?? '');
        const notes = typeof req.body?.notes === 'string' ? req.body.notes : '';

        const found = await db.select().from(emergencyRequests).where(eq(emergencyRequests.id, emergencyId)).limit(1);
        if (!found[0]) {
          res.status(404).json({ error: 'Emergency not found' });
          return;
        }

        if (!found[0].assignedAmbulanceId) {
          res.status(403).json({ error: 'No ambulance assigned to update.' });
          return;
        }
        const amb = await db.select().from(ambulances).where(eq(ambulances.id, found[0].assignedAmbulanceId)).limit(1);
        if (req.activeOrganisationType === 'PROVIDER' && amb[0]?.providerId !== req.activeOrganisationId) {
          res.status(403).json({ error: 'Forbidden: Emergency assigned to another provider.' });
          return;
        }
        if (req.activeOrganisationType === 'OWNED_FLEET' && amb[0]?.ownershipType !== 'COMPANY_OWNED') {
          res.status(403).json({ error: 'Forbidden: Emergency not assigned to owned fleet.' });
          return;
        }

        if (!canTransitionEmergencyStatus(found[0].status, nextStatus)) {
          res.status(400).json({ error: `Invalid transition from ${found[0].status} to ${nextStatus}` });
          return;
        }

        const now = new Date();
        const [updated] = await db
          .update(emergencyRequests)
          .set({
            status: nextStatus,
            ...(nextStatus === 'ARRIVED_AT_SCENE' && !found[0].arrivedAtSceneAt ? { arrivedAtSceneAt: now } : {}),
            ...(nextStatus === 'HANDOVER_COMPLETED' || nextStatus === 'CLOSED'
              ? { completedAt: found[0].completedAt ?? now }
              : {}),
            ...(['CLOSED', 'CANCELLED', 'COMPLETED', 'HANDOVER_COMPLETED'].includes(nextStatus)
              ? { guestTrackingExpiresAt: now }
              : {}),
            updatedAt: now,
          })
          .where(eq(emergencyRequests.id, emergencyId))
          .returning();

        const ambMap: Record<string, string> = {
          EN_ROUTE_TO_PATIENT: 'EN_ROUTE',
          ARRIVED_AT_SCENE: 'AT_SCENE',
          PATIENT_ONBOARD: 'PATIENT_ONBOARD',
          EN_ROUTE_TO_HOSPITAL: 'TRANSPORTING',
          ARRIVED_AT_HOSPITAL: 'AT_HOSPITAL',
          HANDOVER_COMPLETED: 'RETURNING',
          CLOSED: 'AVAILABLE',
        };
        if (ambMap[nextStatus]) {
          await db
            .update(ambulances)
            .set({ status: ambMap[nextStatus] })
            .where(eq(ambulances.id, found[0].assignedAmbulanceId));
        }

        await db.insert(incidentEvents).values({
          emergencyId,
          eventType: nextStatus,
          fromStatus: found[0].status,
          toStatus: nextStatus,
          actorName: req.dbUser!.fullName,
          actorRole: req.activeRole ?? 'CREW',
          notes: notes || `Status transitioned to ${nextStatus}`,
        });

        const { guestTrackingToken: _t, ...safeEm } = updated;
        broadcastEvent('emergency.updated', safeEm, `emergency:${safeEm.referenceCode}`);
        broadcastEvent('emergency:status', safeEm, `emergency:${safeEm.referenceCode}`);
        if (nextStatus === 'ARRIVED_AT_HOSPITAL') {
          broadcastEvent('patient.arrived_at_hospital', safeEm, `emergency:${safeEm.referenceCode}`);
        } else if (nextStatus === 'HANDOVER_COMPLETED') {
          broadcastEvent('patient.handover_completed', safeEm, `emergency:${safeEm.referenceCode}`);
        }
        res.json({ emergency: safeEm });
      } catch (error) {
        console.error('Status transition error:', error);
        res.status(500).json({ error: 'Failed to update status' });
      }
    },
  );

  // GPS Telemetry Update (Strictly Authorised Fleet / Provider Unit Owner)
  app.post(
    '/api/v1/tracking/location',
    authenticateUser,
    requireActiveSession,
    requirePermission('emergency:update_status', 'fleet:manage_owned', 'ambulance:manage_organisation'),
    async (req: AuthRequest, res) => {
      try {
        const schema = z.object({
          ambulanceId: z.string().uuid(),
          emergencyId: z.string().uuid().optional().nullable(),
          lat: z.number().min(-90).max(90),
          lng: z.number().min(-180).max(180),
          heading: z.number().min(0).max(360).optional().default(0),
          speedKmh: z.number().min(0).max(220).optional().default(0),
          accuracyMeters: z.number().int().min(1).max(5000).optional().default(10),
          gpsSource: z.string().max(60).optional(),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid coordinates' });
          return;
        }

        const ambRows = await db.select().from(ambulances).where(eq(ambulances.id, parsed.data.ambulanceId)).limit(1);
        const amb = ambRows[0];
        if (!amb) {
          res.status(404).json({ error: 'Ambulance not found' });
          return;
        }

        if (req.activeOrganisationType === 'PROVIDER' && amb.providerId !== req.activeOrganisationId) {
          res.status(403).json({ error: 'Forbidden: Cannot push telemetry for another provider vehicle.' });
          return;
        }
        if (req.activeOrganisationType === 'OWNED_FLEET' && amb.ownershipType !== 'COMPANY_OWNED') {
          res.status(403).json({ error: 'Forbidden: Cannot push telemetry for non-owned vehicle.' });
          return;
        }

        const now = new Date();
        const [updated] = await db
          .update(ambulances)
          .set({
            lat: parsed.data.lat,
            lng: parsed.data.lng,
            heading: parsed.data.heading,
            connectivityStatus: 'ONLINE',
            gpsUpdatedAt: now,
            ...(parsed.data.gpsSource ? { gpsSource: parsed.data.gpsSource } : {}),
          })
          .where(eq(ambulances.id, parsed.data.ambulanceId))
          .returning();

        await db.insert(gpsLocationHistory).values({
          ambulanceId: amb.id,
          emergencyId: parsed.data.emergencyId ?? null,
          lat: parsed.data.lat,
          lng: parsed.data.lng,
          heading: parsed.data.heading,
          speedKmh: parsed.data.speedKmh,
          accuracyMeters: parsed.data.accuracyMeters,
          gpsSource: parsed.data.gpsSource || amb.gpsSource,
          recordedAt: now,
        });

        broadcastEvent('ambulance.location_updated', updated);
        broadcastEvent('gps:updated', updated);
        res.json({ ambulance: updated });
      } catch (error) {
        console.error('GPS update error:', error);
        res.status(500).json({ error: 'Failed to update GPS location' });
      }
    },
  );

  // 7. RapidAmbulance Owned Fleet Portal (Strictly Company-Owned Fleet, Never Third-Party Providers!)
  app.get(
    '/api/v1/ambulances',
    authenticateUser,
    requireActiveSession,
    requireRole('FLEET_MANAGER', 'FLEET_DRIVER', 'AMBULANCE_CREW', 'OPERATIONS_MANAGER', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const isFieldCrew = req.activeRole === 'FLEET_DRIVER' || req.activeRole === 'AMBULANCE_CREW';
        const [allOwnedAmbs, allOwnedCrew, logs] = await Promise.all([
          db.select().from(ambulances).where(eq(ambulances.ownershipType, 'COMPANY_OWNED')).orderBy(ambulances.unitCode),
          db.select().from(crewMembers).where(eq(crewMembers.ownershipType, 'COMPANY_OWNED')).orderBy(crewMembers.fullName),
          db.select().from(fleetMaintenanceLogs).orderBy(desc(fleetMaintenanceLogs.performedAt)).limit(30),
        ]);

        if (isFieldCrew) {
          const myCrew = allOwnedCrew.filter((c) => c.userId === req.dbUser!.id);
          const myAmbIds = new Set(myCrew.map((c) => c.ambulanceId).filter(Boolean));
          const assignedAmbs = allOwnedAmbs.filter((a) => myAmbIds.has(a.id));
          res.json({
            ambulances: assignedAmbs,
            crew: myCrew,
            maintenanceLogs: logs.filter((l) => myAmbIds.has(l.ambulanceId)),
          });
          return;
        }

        const ownedIds = new Set(allOwnedAmbs.map((a) => a.id));
        res.json({
          ambulances: allOwnedAmbs,
          crew: allOwnedCrew,
          maintenanceLogs: logs.filter((l) => ownedIds.has(l.ambulanceId)),
        });
      } catch (error) {
        console.error('Owned fleet error:', error);
        res.status(500).json({ error: 'Failed to load company fleet' });
      }
    },
  );

  // Add ambulance (strictly bound to caller's verified org — ignores frontend providerId/ownershipType manipulation!)
  app.post(
    '/api/v1/ambulances',
    authenticateUser,
    requireActiveSession,
    requireVerifiedAccount,
    requirePermission('ambulance:manage_organisation', 'fleet:manage_owned'),
    async (req: AuthRequest, res) => {
      try {
        const schema = z.object({
          unitCode: z.string().min(2).max(20),
          registrationNumber: z.string().min(3).max(30),
          makeModel: z.string().min(2).max(100),
          vehicleYear: z.number().int().min(2005).max(2030).default(2024),
          category: z.enum(['BLS', 'ALS', 'NEONATAL', 'MATERNITY', 'SPECIAL_TRANSPORT', 'AIR_PARTNER', 'BOAT_PARTNER']),
          baseLocation: z.string().min(2).max(150),
          territory: z.string().min(2).max(80).default('Lagos'),
          lat: z.number().default(6.4541),
          lng: z.number().default(3.4284),
          equipmentSummary: z.string().max(400).optional().default('Standard clinical kit'),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid ambulance details', details: parsed.error.flatten() });
          return;
        }

        const isProviderUser = req.activeOrganisationType === 'PROVIDER';
        if (isProviderUser && !req.activeOrganisationId) {
          res.status(403).json({ error: 'No verified provider organisation bound to account.' });
          return;
        }

        const [created] = await db
          .insert(ambulances)
          .values({
            ...parsed.data,
            ownershipType: isProviderUser ? 'THIRD_PARTY' : 'COMPANY_OWNED',
            providerId: isProviderUser ? req.activeOrganisationId : null,
          })
          .returning();
        res.status(201).json({ ambulance: created });
      } catch (error) {
        console.error('Create ambulance error:', error);
        res.status(500).json({ error: 'Failed to register ambulance (unit code may already exist).' });
      }
    },
  );

  app.patch(
    '/api/v1/ambulances/:id/status',
    authenticateUser,
    requireActiveSession,
    requireVerifiedAccount,
    requirePermission('ambulance:manage_organisation', 'fleet:manage_owned', 'emergency:update_status'),
    async (req: AuthRequest, res) => {
      try {
        const ambRows = await db.select().from(ambulances).where(eq(ambulances.id, req.params.id)).limit(1);
        const amb = ambRows[0];
        if (!amb) {
          res.status(404).json({ error: 'Ambulance not found' });
          return;
        }
        if (req.activeOrganisationType === 'PROVIDER' && amb.providerId !== req.activeOrganisationId) {
          await recordSecurityAudit(
            {
              userId: req.dbUser!.id,
              actorEmail: req.dbUser!.email,
              actorRole: req.activeRole,
              action: 'CROSS_PROVIDER_AMBULANCE_BLOCKED',
              targetEntity: 'Ambulance',
              targetId: amb.id,
              result: 'DENIED',
            },
            req,
          );
          res.status(403).json({ error: 'Forbidden: Ambulance belongs to another provider.' });
          return;
        }
        if (req.activeOrganisationType === 'OWNED_FLEET' && amb.ownershipType !== 'COMPANY_OWNED') {
          res.status(403).json({ error: 'Forbidden: Ambulance does not belong to company fleet.' });
          return;
        }

        const status = String(req.body?.status ?? '');
        const [updated] = await db
          .update(ambulances)
          .set({ status })
          .where(eq(ambulances.id, req.params.id))
          .returning();
        res.json({ ambulance: updated });
      } catch (error) {
        console.error('Ambulance status error:', error);
        res.status(500).json({ error: 'Failed to update ambulance status' });
      }
    },
  );

  app.post(
    '/api/v1/crew',
    authenticateUser,
    requireActiveSession,
    requireVerifiedAccount,
    requirePermission('crew:manage_organisation'),
    async (req: AuthRequest, res) => {
      try {
        const schema = z.object({
          fullName: z.string().min(2).max(120),
          roleType: z.enum(['DRIVER', 'PARAMEDIC', 'NURSE', 'DOCTOR']),
          licenceNumber: z.string().min(3).max(60),
          qualificationSummary: z.string().max(250).default('BLS / ACLS'),
          phone: z.string().min(6).max(30),
          ambulanceId: z.string().uuid().optional().nullable(),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid crew payload' });
          return;
        }
        const isProviderUser = req.activeOrganisationType === 'PROVIDER';
        const [created] = await db
          .insert(crewMembers)
          .values({
            ...parsed.data,
            ownershipType: isProviderUser ? 'THIRD_PARTY' : 'COMPANY_OWNED',
            providerId: isProviderUser ? req.activeOrganisationId : null,
          })
          .returning();
        res.status(201).json({ crewMember: created });
      } catch (error) {
        console.error('Create crew error:', error);
        res.status(500).json({ error: 'Failed to register crew member' });
      }
    },
  );

  app.post(
    '/api/v1/fleet/logs',
    authenticateUser,
    requireActiveSession,
    requirePermission('fleet:maintenance_log'),
    async (req: AuthRequest, res) => {
      try {
        const schema = z.object({
          ambulanceId: z.string().uuid(),
          logType: z.enum(['FUEL', 'MAINTENANCE', 'REPAIR', 'INSPECTION']),
          description: z.string().min(3).max(300),
          costNgn: z.string().or(z.number()),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid fleet log payload' });
          return;
        }
        const ambRows = await db.select().from(ambulances).where(eq(ambulances.id, parsed.data.ambulanceId)).limit(1);
        if (!ambRows[0] || ambRows[0].ownershipType !== 'COMPANY_OWNED') {
          res.status(403).json({ error: 'Forbidden: Maintenance logs apply strictly to company-owned vehicles.' });
          return;
        }
        const [log] = await db
          .insert(fleetMaintenanceLogs)
          .values({
            ambulanceId: parsed.data.ambulanceId,
            logType: parsed.data.logType,
            description: parsed.data.description,
            costNgn: String(parsed.data.costNgn),
          })
          .returning();
        res.status(201).json({ log });
      } catch (error) {
        console.error('Fleet log error:', error);
        res.status(500).json({ error: 'Failed to record fleet maintenance log' });
      }
    },
  );

  // 8. Third-Party Ambulance Provider Portal (Strictly Organisation-Scoped to Provider ID!)
  async function handleProviderDashboard(req: AuthRequest, res: Response) {
    try {
      const orgId = req.activeOrganisationId!;
      const [provList, ambList, crewList, assignList] = await Promise.all([
        db.select().from(providers).where(eq(providers.id, orgId)),
        db.select().from(ambulances).where(eq(ambulances.providerId, orgId)),
        db.select().from(crewMembers).where(eq(crewMembers.providerId, orgId)),
        db.select().from(emergencyAssignments).where(eq(emergencyAssignments.providerId, orgId)).orderBy(desc(emergencyAssignments.assignedAt)).limit(30),
      ]);

      const emIds = Array.from(new Set(assignList.map((a) => a.emergencyId)));
      const assignedEmergencies =
        emIds.length > 0
          ? await db.select().from(emergencyRequests).where(inArray(emergencyRequests.id, emIds))
          : [];

      const emMap: Record<string, Omit<typeof emergencyRequests.$inferSelect, 'guestTrackingToken'>> = {};
      for (const e of assignedEmergencies) {
        const { guestTrackingToken: _t, ...safe } = e;
        emMap[e.id] = safe;
      }

      const canReadFinance = (req.effectivePermissions ?? []).includes('finance:read_own');
      const scopedProviders = provList.map((p) =>
        canReadFinance
          ? p
          : { ...p, totalEarningsNgn: '0.00', accountNumberMasked: 'RESTRICTED', bankName: 'RESTRICTED' },
      );

      let finalAssignments = assignList.map((a) => ({ ...a, emergency: emMap[a.emergencyId] ?? null }));
      if (req.activeRole === 'PROVIDER_STAFF') {
        const staffCrew = crewList.filter((c) => c.userId === req.dbUser!.id);
        if (staffCrew.length > 0) {
          const staffAmbIds = new Set(staffCrew.map((c) => c.ambulanceId).filter(Boolean));
          finalAssignments = finalAssignments.filter((a) => staffAmbIds.has(a.ambulanceId));
        }
      }

      res.json({
        providers: scopedProviders,
        ambulances: ambList,
        crew: crewList,
        assignments: finalAssignments,
      });
    } catch (error) {
      console.error('Provider dashboard error:', error);
      res.status(500).json({ error: 'Failed to load provider portal' });
    }
  }

  app.get(
    '/api/v1/providers/dashboard',
    authenticateUser,
    requireActiveSession,
    requireRole('AMBULANCE_PROVIDER_OWNER', 'PROVIDER_MANAGER', 'PROVIDER_STAFF'),
    requireOrganisationAccess(['PROVIDER']),
    handleProviderDashboard,
  );

  app.get(
    '/api/v1/provider/dashboard',
    authenticateUser,
    requireActiveSession,
    requireRole('AMBULANCE_PROVIDER_OWNER', 'PROVIDER_MANAGER', 'PROVIDER_STAFF'),
    requireOrganisationAccess(['PROVIDER']),
    handleProviderDashboard,
  );

  // Strictly protected provider earnings endpoint (Dispatchers, Staff, Patients, Provider B -> 403)
  app.get(
    '/api/v1/provider/earnings',
    authenticateUser,
    requireActiveSession,
    requireVerifiedAccount,
    requireRole('AMBULANCE_PROVIDER_OWNER'),
    requirePermission('finance:read_own'),
    requireOrganisationAccess(['PROVIDER']),
    async (req: AuthRequest, res) => {
      try {
        const orgId = req.activeOrganisationId!;
        const provRows = await db.select().from(providers).where(eq(providers.id, orgId)).limit(1);
        const prov = provRows[0];
        if (!prov) {
          res.status(404).json({ error: 'Provider organisation not found' });
          return;
        }
        const settlements = await db
          .select()
          .from(ledgerTransactions)
          .where(
            and(
              eq(ledgerTransactions.category, 'THIRD_PARTY_TRIP'),
              ilike(ledgerTransactions.description, `%${prov.businessName}%`),
            ),
          )
          .orderBy(desc(ledgerTransactions.createdAt))
          .limit(30);

        res.json({
          providerId: prov.id,
          businessName: prov.businessName,
          totalEarningsNgn: prov.totalEarningsNgn,
          bankName: prov.bankName,
          accountNumberMasked: prov.accountNumberMasked,
          settlements,
        });
      } catch (error) {
        console.error('Provider earnings error:', error);
        res.status(500).json({ error: 'Failed to load provider earnings' });
      }
    },
  );

  // Block viewing another provider explicitly by ID
  app.get(
    '/api/v1/providers/:id',
    authenticateUser,
    requireActiveSession,
    requireRole('AMBULANCE_PROVIDER_OWNER', 'PROVIDER_MANAGER', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      if (req.activeRole !== 'SUPER_ADMIN' && req.params.id !== req.activeOrganisationId) {
        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: req.activeRole,
            action: 'CROSS_PROVIDER_READ_BLOCKED',
            targetEntity: 'Provider',
            targetId: req.params.id,
            result: 'DENIED',
          },
          req,
        );
        res.status(403).json({ error: 'Forbidden: Cannot access another provider organisation.' });
        return;
      }
      const rows = await db.select().from(providers).where(eq(providers.id, req.params.id)).limit(1);
      if (!rows[0]) {
        res.status(404).json({ error: 'Provider not found' });
        return;
      }
      res.json({ provider: rows[0] });
    },
  );

  // Public provider onboarding creates a SUBMITTED (pending) record ONLY
  app.post('/api/v1/providers/register', async (req, res) => {
    try {
      const schema = z.object({
        businessName: z.string().min(2).max(160),
        cacNumber: z.string().max(40).optional().default(''),
        contactPerson: z.string().min(2).max(120),
        phone: z.string().min(6).max(30),
        email: z.string().email(),
        officeAddress: z.string().min(4).max(250),
        territory: z.string().min(2).max(100),
        licenceRef: z.string().max(80).optional().default(''),
        bankName: z.string().max(80).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid provider registration details', details: parsed.error.flatten() });
        return;
      }
      const [created] = await db
        .insert(providers)
        .values({
          ...parsed.data,
          verificationStatus: 'SUBMITTED',
        })
        .returning();
      res.status(201).json({ provider: created });
    } catch (error) {
      console.error('Register provider error:', error);
      res.status(500).json({ error: 'Failed to submit provider application' });
    }
  });

  // Strictly Super Admin / explicit provider:approve permission (providers & default dispatchers BLOCKED!)
  app.patch(
    '/api/v1/providers/:id/verify',
    authenticateUser,
    requireActiveSession,
    requirePermission('provider:approve'),
    async (req: AuthRequest, res) => {
      try {
        const verificationStatus = String(req.body?.verificationStatus ?? 'APPROVED');
        if (!['APPROVED', 'REJECTED', 'UNDER_REVIEW', 'SUSPENDED'].includes(verificationStatus)) {
          res.status(400).json({ error: 'Invalid verification status' });
          return;
        }
        const [updated] = await db
          .update(providers)
          .set({ verificationStatus })
          .where(eq(providers.id, req.params.id))
          .returning();

        if (!updated) {
          res.status(404).json({ error: 'Provider not found' });
          return;
        }

        // Sync account status for linked provider users
        if (verificationStatus === 'APPROVED') {
          await db
            .update(users)
            .set({ accountStatus: 'ACTIVE', verificationStatus: 'VERIFIED', updatedAt: new Date() })
            .where(and(eq(users.organisationId, updated.id), eq(users.organisationType, 'PROVIDER')));
        } else if (verificationStatus === 'REJECTED' || verificationStatus === 'SUSPENDED') {
          await db
            .update(users)
            .set({
              accountStatus: verificationStatus === 'REJECTED' ? 'REJECTED' : 'SUSPENDED',
              verificationStatus: 'REJECTED',
              updatedAt: new Date(),
            })
            .where(and(eq(users.organisationId, updated.id), eq(users.organisationType, 'PROVIDER')));
        }

        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: req.activeRole,
            action: `PROVIDER_${verificationStatus}`,
            targetEntity: 'Provider',
            targetId: req.params.id,
            result: 'SUCCESS',
            details: { businessName: updated.businessName },
          },
          req,
        );
        res.json({ provider: updated });
      } catch (error) {
        console.error('Verify provider error:', error);
        res.status(500).json({ error: 'Failed to update provider verification status' });
      }
    },
  );

  // 9. Hospitals: Public Directory vs Private Scoped Hospital Portal
  app.get('/api/v1/hospitals', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const rows = q
        ? await db
            .select()
            .from(hospitals)
            .where(or(ilike(hospitals.name, `%${q}%`), ilike(hospitals.address, `%${q}%`)))
        : await db.select().from(hospitals).orderBy(hospitals.name);

      // Strictly return ONLY public directory capacity fields (never private hospital referrals!)
      const publicDirectory = rows
        .filter((h) => h.verificationStatus === 'VERIFIED')
        .map((h) => ({
          id: h.id,
          name: h.name,
          territory: h.territory,
          address: h.address,
          emergencyContact: h.emergencyContact,
          lat: h.lat,
          lng: h.lng,
          receivingStatus: h.receivingStatus,
          servicesJson: h.servicesJson,
          icuBedsAvailable: h.icuBedsAvailable,
          icuStatus: h.icuStatus,
          generalBedsAvailable: h.generalBedsAvailable,
          generalStatus: h.generalStatus,
          maternityBedsAvailable: h.maternityBedsAvailable,
          maternityStatus: h.maternityStatus,
          neonatalBedsAvailable: h.neonatalBedsAvailable,
          neonatalStatus: h.neonatalStatus,
          theatreAvailable: h.theatreAvailable,
          capacityUpdatedAt: h.capacityUpdatedAt,
        }));

      res.json({ hospitals: publicDirectory });
    } catch (error) {
      console.error('Hospitals directory error:', error);
      res.status(500).json({ error: 'Failed to load hospitals directory' });
    }
  });

  // Private Hospital Portal Dashboard (Strictly Scoped to Authenticated Hospital Organisation!)
  app.get(
    '/api/v1/hospital/dashboard',
    authenticateUser,
    requireActiveSession,
    requireRole('HOSPITAL_ADMIN', 'HOSPITAL_STAFF'),
    requireOrganisationAccess(['HOSPITAL']),
    async (req: AuthRequest, res) => {
      try {
        const hospitalId = req.activeOrganisationId!;
        const [hospRows, refRows] = await Promise.all([
          db.select().from(hospitals).where(eq(hospitals.id, hospitalId)).limit(1),
          db.select().from(hospitalReferrals).where(eq(hospitalReferrals.hospitalId, hospitalId)).orderBy(desc(hospitalReferrals.createdAt)).limit(40),
        ]);
        res.json({
          hospital: hospRows[0] ?? null,
          hospitals: hospRows,
          referrals: refRows,
        });
      } catch (error) {
        console.error('Hospital dashboard error:', error);
        res.status(500).json({ error: 'Failed to load hospital portal' });
      }
    },
  );

  // Reject cross-hospital record fetches explicitly
  app.get(
    '/api/v1/hospitals/:id/private',
    authenticateUser,
    requireActiveSession,
    requireRole('HOSPITAL_ADMIN', 'HOSPITAL_STAFF', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      if (req.activeRole !== 'SUPER_ADMIN' && req.params.id !== req.activeOrganisationId) {
        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: req.activeRole,
            action: 'CROSS_HOSPITAL_READ_BLOCKED',
            targetEntity: 'Hospital',
            targetId: req.params.id,
            result: 'DENIED',
          },
          req,
        );
        res.status(403).json({ error: 'Forbidden: Cannot access another hospital’s private records.' });
        return;
      }
      const [hosp] = await db.select().from(hospitals).where(eq(hospitals.id, req.params.id)).limit(1);
      const refs = await db.select().from(hospitalReferrals).where(eq(hospitalReferrals.hospitalId, req.params.id));
      res.json({ hospital: hosp ?? null, referrals: refs });
    },
  );

  app.post('/api/v1/hospitals', async (req, res) => {
    try {
      const schema = z.object({
        name: z.string().min(3).max(160),
        territory: z.string().min(2).max(80).default('Lagos'),
        address: z.string().min(4).max(250),
        phone: z.string().min(6).max(30),
        emergencyContact: z.string().min(6).max(30),
        lat: z.number().default(6.45),
        lng: z.number().default(3.43),
        servicesJson: z.array(z.string()).default(['General Emergency']),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid hospital details' });
        return;
      }
      // Always creates PENDING hospital facility
      const [created] = await db
        .insert(hospitals)
        .values({ ...parsed.data, verificationStatus: 'PENDING', receivingStatus: 'UNKNOWN' })
        .returning();
      res.status(201).json({ hospital: created });
    } catch (error) {
      console.error('Create hospital error:', error);
      res.status(500).json({ error: 'Failed to register hospital' });
    }
  });

  app.patch(
    '/api/v1/hospitals/:id/capacity',
    authenticateUser,
    requireActiveSession,
    requireVerifiedAccount,
    requireRole('HOSPITAL_ADMIN', 'HOSPITAL_STAFF'),
    requirePermission('hospital:manage_own', 'referral:manage_own'),
    requireOrganisationAccess(['HOSPITAL'], (req) => req.params.id),
    async (req: AuthRequest, res) => {
      try {
        const schema = z.object({
          receivingStatus: z.enum(['RECEIVING', 'LIMITED', 'DIVERTING', 'UNKNOWN']).optional(),
          icuBedsAvailable: z.number().int().min(0).optional(),
          icuStatus: z.enum(['CONFIRMED_AVAILABLE', 'REPORTED_AVAILABLE', 'UNKNOWN', 'UNAVAILABLE']).optional(),
          generalBedsAvailable: z.number().int().min(0).optional(),
          generalStatus: z.enum(['CONFIRMED_AVAILABLE', 'REPORTED_AVAILABLE', 'UNKNOWN', 'UNAVAILABLE']).optional(),
          maternityBedsAvailable: z.number().int().min(0).optional(),
          maternityStatus: z.enum(['CONFIRMED_AVAILABLE', 'REPORTED_AVAILABLE', 'UNKNOWN', 'UNAVAILABLE']).optional(),
          neonatalBedsAvailable: z.number().int().min(0).optional(),
          neonatalStatus: z.enum(['CONFIRMED_AVAILABLE', 'REPORTED_AVAILABLE', 'UNKNOWN', 'UNAVAILABLE']).optional(),
          theatreAvailable: z.boolean().optional(),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid capacity update' });
          return;
        }
        const [updated] = await db
          .update(hospitals)
          .set({ ...parsed.data, capacityUpdatedAt: new Date() })
          .where(eq(hospitals.id, req.params.id))
          .returning();
        if (updated) {
          await db.insert(hospitalCapacityHistory).values({
            hospitalId: updated.id,
            reportedByUserId: req.dbUser!.id,
            reportedByName: req.dbUser!.fullName,
            receivingStatus: updated.receivingStatus,
            icuBedsAvailable: updated.icuBedsAvailable,
            icuStatus: updated.icuStatus,
            generalBedsAvailable: updated.generalBedsAvailable,
            generalStatus: updated.generalStatus,
            maternityBedsAvailable: updated.maternityBedsAvailable,
            maternityStatus: updated.maternityStatus,
            neonatalBedsAvailable: updated.neonatalBedsAvailable,
            neonatalStatus: updated.neonatalStatus,
            theatreAvailable: updated.theatreAvailable,
            source: 'HOSPITAL_PORTAL',
            expiresAt: new Date(Date.now() + 4 * 3600 * 1000),
          });
        }
        broadcastEvent('hospital:capacity', updated);
        res.json({ hospital: updated });
      } catch (error) {
        console.error('Capacity update error:', error);
        res.status(500).json({ error: 'Failed to update hospital capacity' });
      }
    },
  );

  app.patch(
    '/api/v1/referrals/:id',
    authenticateUser,
    requireActiveSession,
    requireVerifiedAccount,
    requireRole('HOSPITAL_ADMIN', 'HOSPITAL_STAFF'),
    requirePermission('referral:manage_own'),
    requireOrganisationAccess(['HOSPITAL']),
    async (req: AuthRequest, res) => {
      try {
        const refRows = await db.select().from(hospitalReferrals).where(eq(hospitalReferrals.id, req.params.id)).limit(1);
        if (!refRows[0]) {
          res.status(404).json({ error: 'Referral not found' });
          return;
        }
        if (refRows[0].hospitalId !== req.activeOrganisationId) {
          await recordSecurityAudit(
            {
              userId: req.dbUser!.id,
              actorEmail: req.dbUser!.email,
              actorRole: req.activeRole,
              action: 'CROSS_HOSPITAL_REFERRAL_BLOCKED',
              targetEntity: 'HospitalReferral',
              targetId: req.params.id,
              result: 'DENIED',
            },
            req,
          );
          res.status(403).json({ error: 'Forbidden: Referral belongs to another hospital.' });
          return;
        }

        const schema = z.object({
          status: z.enum(['PENDING', 'ACCEPTED', 'REJECTED', 'ARRIVED', 'HANDOVER_COMPLETED']),
          rejectionReason: z.string().max(300).optional(),
          handoverSummary: z.string().max(500).optional(),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid referral update' });
          return;
        }
        const [updated] = await db
          .update(hospitalReferrals)
          .set({
            status: parsed.data.status,
            ...(parsed.data.rejectionReason ? { rejectionReason: parsed.data.rejectionReason } : {}),
            ...(parsed.data.handoverSummary ? { handoverSummary: parsed.data.handoverSummary } : {}),
            updatedAt: new Date(),
          })
          .where(eq(hospitalReferrals.id, req.params.id))
          .returning();
        broadcastEvent('hospital:referral', updated);
        if (parsed.data.status === 'ACCEPTED') {
          broadcastEvent('hospital.referral_accepted', updated);
        } else if (parsed.data.status === 'REJECTED') {
          broadcastEvent('hospital.referral_rejected', updated);
        }
        res.json({ referral: updated });
      } catch (error) {
        console.error('Referral update error:', error);
        res.status(500).json({ error: 'Failed to update hospital referral' });
      }
    },
  );

  // 10. Medical Logistics Portal (Strict Supplier-Type & Organisation-ID Isolation)
  app.get(
    '/api/v1/logistics/overview',
    authenticateUser,
    requireActiveSession,
    requireRole('BLOOD_BANK_ADMIN', 'OXYGEN_SUPPLIER', 'MEDICAL_VENDOR', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const role = req.activeRole!;
        const orgId = req.activeOrganisationId;

        if (role === 'BLOOD_BANK_ADMIN') {
          if (!orgId) {
            res.status(403).json({ error: 'No blood bank organisation assigned.' });
            return;
          }
          const [banks, reqs] = await Promise.all([
            db.select().from(bloodBanks).where(eq(bloodBanks.id, orgId)),
            db.select().from(bloodRequests).where(eq(bloodRequests.bloodBankId, orgId)).orderBy(desc(bloodRequests.createdAt)).limit(30),
          ]);
          res.json({
            bloodBanks: banks,
            bloodRequests: reqs,
            oxygenSuppliers: [],
            oxygenOrders: [],
            medicalProducts: [],
            supplyOrders: [],
          });
          return;
        }

        if (role === 'OXYGEN_SUPPLIER') {
          if (!orgId) {
            res.status(403).json({ error: 'No oxygen supplier organisation assigned.' });
            return;
          }
          const [sups, orders] = await Promise.all([
            db.select().from(oxygenSuppliers).where(eq(oxygenSuppliers.id, orgId)),
            db.select().from(oxygenOrders).where(eq(oxygenOrders.supplierId, orgId)).orderBy(desc(oxygenOrders.createdAt)).limit(30),
          ]);
          res.json({
            bloodBanks: [],
            bloodRequests: [],
            oxygenSuppliers: sups,
            oxygenOrders: orders,
            medicalProducts: [],
            supplyOrders: [],
          });
          return;
        }

        if (role === 'MEDICAL_VENDOR') {
          if (!orgId) {
            res.status(403).json({ error: 'No medical vendor organisation assigned.' });
            return;
          }
          const [products, orders] = await Promise.all([
            db.select().from(medicalProducts).where(eq(medicalProducts.vendorOrgId, orgId)),
            db.select().from(supplyOrders).where(eq(supplyOrders.vendorOrgId, orgId)).orderBy(desc(supplyOrders.createdAt)).limit(30),
          ]);
          res.json({
            bloodBanks: [],
            bloodRequests: [],
            oxygenSuppliers: [],
            oxygenOrders: [],
            medicalProducts: products,
            supplyOrders: orders,
          });
          return;
        }

        // HOSPITAL_ADMIN (ordering view) or SUPER_ADMIN
        const [banks, bRequests, oxSuppliers, oxOrders, products, sOrders] = await Promise.all([
          db.select().from(bloodBanks),
          role === 'SUPER_ADMIN'
            ? db.select().from(bloodRequests).orderBy(desc(bloodRequests.createdAt)).limit(30)
            : Promise.resolve([]),
          db.select().from(oxygenSuppliers),
          role === 'SUPER_ADMIN'
            ? db.select().from(oxygenOrders).orderBy(desc(oxygenOrders.createdAt)).limit(30)
            : Promise.resolve([]),
          db.select().from(medicalProducts),
          role === 'SUPER_ADMIN'
            ? db.select().from(supplyOrders).orderBy(desc(supplyOrders.createdAt)).limit(30)
            : Promise.resolve([]),
        ]);

        res.json({
          bloodBanks: banks,
          bloodRequests: bRequests,
          oxygenSuppliers: oxSuppliers,
          oxygenOrders: oxOrders,
          medicalProducts: products,
          supplyOrders: sOrders,
        });
      } catch (error) {
        console.error('Logistics overview error:', error);
        res.status(500).json({ error: 'Failed to load medical logistics' });
      }
    },
  );

  app.post(
    '/api/v1/logistics/blood-requests',
    authenticateUser,
    requireActiveSession,
    requireVerifiedAccount,
    requireRole('HOSPITAL_ADMIN', 'BLOOD_BANK_ADMIN', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const schema = z.object({
          bloodBankId: z.string().uuid(),
          hospitalName: z.string().min(2).max(160),
          bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-']),
          units: z.number().int().min(1).max(20),
          urgency: z.enum(['EMERGENCY', 'ROUTINE']).default('EMERGENCY'),
          requestedBy: z.string().min(2).max(120),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid blood reservation request' });
          return;
        }
        if (req.activeRole === 'BLOOD_BANK_ADMIN' && parsed.data.bloodBankId !== req.activeOrganisationId) {
          res.status(403).json({ error: 'Forbidden: Cannot reserve on another blood bank.' });
          return;
        }
        const [created] = await db
          .insert(bloodRequests)
          .values({ ...parsed.data, status: 'RESERVED' })
          .returning();
        res.status(201).json({ bloodRequest: created });
      } catch (error) {
        console.error('Blood request error:', error);
        res.status(500).json({ error: 'Failed to create blood reservation' });
      }
    },
  );

  app.post(
    '/api/v1/logistics/oxygen-orders',
    authenticateUser,
    requireActiveSession,
    requireVerifiedAccount,
    requireRole('HOSPITAL_ADMIN', 'OXYGEN_SUPPLIER', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const schema = z.object({
          supplierId: z.string().uuid(),
          facilityName: z.string().min(2).max(160),
          cylinderType: z.string().min(2).max(100),
          quantity: z.number().int().min(1).max(100),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid oxygen order' });
          return;
        }
        if (req.activeRole === 'OXYGEN_SUPPLIER' && parsed.data.supplierId !== req.activeOrganisationId) {
          res.status(403).json({ error: 'Forbidden: Cannot manage another oxygen supplier.' });
          return;
        }
        const sup = await db.select().from(oxygenSuppliers).where(eq(oxygenSuppliers.id, parsed.data.supplierId)).limit(1);
        const unitPrice = Number(sup[0]?.pricePerRefillNgn ?? 18500);
        const totalNgn = (unitPrice * parsed.data.quantity).toFixed(2);
        const [created] = await db
          .insert(oxygenOrders)
          .values({ ...parsed.data, totalNgn, deliveryStatus: 'SCHEDULED' })
          .returning();
        res.status(201).json({ order: created });
      } catch (error) {
        console.error('Oxygen order error:', error);
        res.status(500).json({ error: 'Failed to schedule oxygen delivery' });
      }
    },
  );

  app.post(
    '/api/v1/logistics/supply-orders',
    authenticateUser,
    requireActiveSession,
    requireVerifiedAccount,
    requireRole('HOSPITAL_ADMIN', 'MEDICAL_VENDOR', 'SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const schema = z.object({
          productId: z.string().uuid(),
          buyerName: z.string().min(2).max(160),
          quantity: z.number().int().min(1).max(200),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid supply order' });
          return;
        }
        const prod = await db.select().from(medicalProducts).where(eq(medicalProducts.id, parsed.data.productId)).limit(1);
        if (!prod[0]) {
          res.status(404).json({ error: 'Product not found' });
          return;
        }
        if (req.activeRole === 'MEDICAL_VENDOR' && prod[0].vendorOrgId && prod[0].vendorOrgId !== req.activeOrganisationId) {
          res.status(403).json({ error: 'Forbidden: Product belongs to another medical vendor.' });
          return;
        }
        const totalNgn = (Number(prod[0].unitPriceNgn) * parsed.data.quantity).toFixed(2);
        const [created] = await db
          .insert(supplyOrders)
          .values({
            ...parsed.data,
            vendorOrgId: prod[0].vendorOrgId ?? null,
            totalNgn,
            status: 'ORDERED',
          })
          .returning();
        res.status(201).json({ order: created });
      } catch (error) {
        console.error('Supply order error:', error);
        res.status(500).json({ error: 'Failed to place medical supply order' });
      }
    },
  );

  // 11. First Responder Portal (Strictly Own Profile & Assigned Alerts)
  app.get(
    '/api/v1/responders',
    authenticateUser,
    requireActiveSession,
    requireRole('RESPONDER_ADMIN', 'FIRST_RESPONDER'),
    async (req: AuthRequest, res) => {
      try {
        const responderRows = await db
          .select()
          .from(firstResponders)
          .where(
            or(
              eq(firstResponders.userId, req.dbUser!.id),
              ...(req.activeOrganisationId ? [eq(firstResponders.id, req.activeOrganisationId)] : []),
            ),
          );
        const responderIds = responderRows.map((r) => r.id);
        const assignments =
          responderIds.length > 0
            ? await db
                .select()
                .from(responderAssignments)
                .where(inArray(responderAssignments.responderId, responderIds))
                .orderBy(desc(responderAssignments.createdAt))
                .limit(20)
            : [];
        res.json({ responders: responderRows, assignments });
      } catch (error) {
        console.error('Responders error:', error);
        res.status(500).json({ error: 'Failed to load responder dashboard' });
      }
    },
  );

  app.post('/api/v1/responders', async (req, res) => {
    try {
      const schema = z.object({
        fullName: z.string().min(2).max(120),
        phone: z.string().min(6).max(30),
        territory: z.string().min(2).max(100),
        qualification: z.string().min(2).max(150),
        licenceRef: z.string().min(2).max(60),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid responder application' });
        return;
      }
      const [created] = await db
        .insert(firstResponders)
        .values({
          ...parsed.data,
          verificationStatus: 'PENDING',
          availabilityStatus: 'OFF_DUTY',
          lat: 6.45,
          lng: 3.43,
        })
        .returning();
      res.status(201).json({ responder: created });
    } catch (error) {
      console.error('Responder register error:', error);
      res.status(500).json({ error: 'Failed to register responder' });
    }
  });

  app.patch(
    '/api/v1/responders/:id/availability',
    authenticateUser,
    requireActiveSession,
    requireVerifiedAccount,
    requireRole('RESPONDER_ADMIN', 'FIRST_RESPONDER'),
    async (req: AuthRequest, res) => {
      try {
        const found = await db.select().from(firstResponders).where(eq(firstResponders.id, req.params.id)).limit(1);
        if (!found[0]) {
          res.status(404).json({ error: 'Responder profile not found' });
          return;
        }
        if (found[0].userId !== req.dbUser!.id && found[0].id !== req.activeOrganisationId) {
          res.status(403).json({ error: 'Forbidden: Cannot modify another responder’s availability.' });
          return;
        }
        const availabilityStatus = String(req.body?.availabilityStatus ?? 'AVAILABLE');
        const [updated] = await db
          .update(firstResponders)
          .set({ availabilityStatus })
          .where(eq(firstResponders.id, req.params.id))
          .returning();
        res.json({ responder: updated });
      } catch (error) {
        console.error('Responder availability error:', error);
        res.status(500).json({ error: 'Failed to update responder availability' });
      }
    },
  );

  // 12. Corporate / Institutional Portal (Strict Multi-Tenant Company A vs Company B Isolation)
  async function handleCorporateDashboard(req: AuthRequest, res: Response) {
    try {
      const corpId = req.activeOrganisationId!;
      const canManageOrg = (req.effectivePermissions ?? []).includes('corporate:manage_own');

      const [accounts, standbys, employees, allCorpIncidents] = await Promise.all([
        db.select().from(corporateAccounts).where(eq(corporateAccounts.id, corpId)),
        canManageOrg
          ? db.select().from(corporateStandbyRequests).where(eq(corporateStandbyRequests.corporateId, corpId)).orderBy(desc(corporateStandbyRequests.createdAt))
          : Promise.resolve([]),
        canManageOrg
          ? db.select().from(corporateEmployees).where(eq(corporateEmployees.corporateId, corpId)).orderBy(corporateEmployees.fullName)
          : Promise.resolve([]),
        canManageOrg
          ? db.select().from(emergencyRequests).where(eq(emergencyRequests.corporateId, corpId)).orderBy(desc(emergencyRequests.createdAt)).limit(30)
          : db
              .select()
              .from(emergencyRequests)
              .where(and(eq(emergencyRequests.corporateId, corpId), eq(emergencyRequests.patientUserId, req.dbUser!.id)))
              .orderBy(desc(emergencyRequests.createdAt))
              .limit(20),
      ]);

      res.json({
        accounts,
        standbys,
        employees,
        incidents: allCorpIncidents.map(({ guestTrackingToken: _t, ...e }) => e),
      });
    } catch (error) {
      console.error('Corporate portal error:', error);
      res.status(500).json({ error: 'Failed to load corporate portal' });
    }
  }

  app.get(
    '/api/v1/corporate',
    authenticateUser,
    requireActiveSession,
    requireRole('CORPORATE_ADMIN', 'CORPORATE_HR', 'CORPORATE_EMPLOYEE'),
    requireOrganisationAccess(['CORPORATE']),
    handleCorporateDashboard,
  );

  app.get(
    '/api/v1/corporate/dashboard',
    authenticateUser,
    requireActiveSession,
    requireRole('CORPORATE_ADMIN', 'CORPORATE_HR', 'CORPORATE_EMPLOYEE'),
    requireOrganisationAccess(['CORPORATE']),
    handleCorporateDashboard,
  );

  app.get(
    '/api/v1/corporate/employees',
    authenticateUser,
    requireActiveSession,
    requireRole('CORPORATE_ADMIN', 'CORPORATE_HR'),
    requirePermission('corporate:manage_own'),
    requireOrganisationAccess(['CORPORATE']),
    async (req: AuthRequest, res) => {
      try {
        const corpId = req.activeOrganisationId!;
        const rows = await db
          .select()
          .from(corporateEmployees)
          .where(eq(corporateEmployees.corporateId, corpId))
          .orderBy(corporateEmployees.fullName);
        res.json({ employees: rows });
      } catch (error) {
        console.error('Corporate employees error:', error);
        res.status(500).json({ error: 'Failed to load corporate employees' });
      }
    },
  );

  app.post(
    '/api/v1/corporate/employees',
    authenticateUser,
    requireActiveSession,
    requireVerifiedAccount,
    requireRole('CORPORATE_ADMIN', 'CORPORATE_HR'),
    requirePermission('corporate:manage_own'),
    requireOrganisationAccess(['CORPORATE']),
    async (req: AuthRequest, res) => {
      try {
        const schema = z.object({
          fullName: z.string().min(2).max(120),
          email: z.string().email(),
          phone: z.string().max(30).optional().default(''),
          department: z.string().max(100).optional().default('Operations'),
          employeeCode: z.string().max(40).optional().default(''),
          emergencyContactName: z.string().max(120).optional().default(''),
          emergencyContactPhone: z.string().max(30).optional().default(''),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid employee record' });
          return;
        }
        // Strictly forces corporateId = caller's activeOrganisationId (blocks IDOR!)
        const [created] = await db
          .insert(corporateEmployees)
          .values({
            ...parsed.data,
            corporateId: req.activeOrganisationId!,
          })
          .returning();
        res.status(201).json({ employee: created });
      } catch (error) {
        console.error('Create corporate employee error:', error);
        res.status(500).json({ error: 'Failed to add employee' });
      }
    },
  );

  app.post('/api/v1/corporate', async (req, res) => {
    try {
      const schema = z.object({
        companyName: z.string().min(2).max(160),
        industry: z.string().min(2).max(100),
        contactPerson: z.string().min(2).max(120),
        email: z.string().email(),
        phone: z.string().min(6).max(30),
        locationsSummary: z.string().min(2).max(250),
        planTier: z.enum(['BASIC_CORPORATE', 'BUSINESS_PLUS', 'ENTERPRISE', 'INSTITUTIONAL', 'EVENT_COVERAGE']),
        employeeCount: z.number().int().min(1).max(100000).default(50),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid corporate account details' });
        return;
      }
      // Onboarding creates PENDING organisation until approved by Super Admin
      const [created] = await db
        .insert(corporateAccounts)
        .values({ ...parsed.data, status: 'PENDING' })
        .returning();
      res.status(201).json({ account: created });
    } catch (error) {
      console.error('Corporate create error:', error);
      res.status(500).json({ error: 'Failed to register corporate account' });
    }
  });

  app.post(
    '/api/v1/corporate/:id/standby',
    authenticateUser,
    requireActiveSession,
    requireVerifiedAccount,
    requirePermission('corporate:standby_request'),
    requireOrganisationAccess(['CORPORATE'], (req) => req.params.id),
    async (req: AuthRequest, res) => {
      try {
        const schema = z.object({
          eventTitle: z.string().min(2).max(160),
          location: z.string().min(2).max(200),
          startDate: z.string().min(4).max(30),
          ambulanceCategory: z.enum(['BLS', 'ALS', 'MATERNITY']).default('ALS'),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid standby request' });
          return;
        }
        const [created] = await db
          .insert(corporateStandbyRequests)
          .values({ ...parsed.data, corporateId: req.activeOrganisationId! })
          .returning();
        res.status(201).json({ standby: created });
      } catch (error) {
        console.error('Standby error:', error);
        res.status(500).json({ error: 'Failed to book standby ambulance' });
      }
    },
  );

  // 13. Platform Finance & Monnify Ledger (Strictly Super Admin!)
  app.get(
    '/api/v1/finance/ledger',
    authenticateUser,
    requireActiveSession,
    requireRole('SUPER_ADMIN'),
    requirePermission('finance:manage'),
    async (_req, res) => {
      try {
        const rows = await db.select().from(ledgerTransactions).orderBy(desc(ledgerTransactions.createdAt)).limit(50);
        res.json({ transactions: rows });
      } catch (error) {
        console.error('Ledger error:', error);
        res.status(500).json({ error: 'Failed to load financial ledger' });
      }
    },
  );

  app.post(
    '/api/v1/payments/initialize',
    authenticateUser,
    requireActiveSession,
    requirePermission('finance:manage', 'corporate:manage_own', 'logistics:order'),
    async (req: AuthRequest, res) => {
      try {
        const schema = z.object({
          category: z.enum([
            'COMPANY_AMBULANCE',
            'THIRD_PARTY_TRIP',
            'CORPORATE_SUBSCRIPTION',
            'MEDICAL_LOGISTICS',
            'PROVIDER_SETTLEMENT',
          ]),
          description: z.string().min(3).max(250),
          amountNgn: z.number().positive(),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid payment initialization payload' });
          return;
        }
        const ref = `TXN-MNF-${Math.floor(10000 + Math.random() * 89999)}`;
        const hasMonnifyKeys = Boolean(process.env['MONNIFY_API_KEY'] && process.env['MONNIFY_SECRET_KEY']);
        const [created] = await db
          .insert(ledgerTransactions)
          .values({
            referenceCode: ref,
            category: parsed.data.category,
            description: parsed.data.description,
            debitAccount: '1010-MONNIFY-CLEARING',
            creditAccount: '4000-PLATFORM-REVENUE',
            amountNgn: parsed.data.amountNgn.toFixed(2),
            gateway: 'MONNIFY',
            monnifyReference: hasMonnifyKeys ? `MNFY|LIVE|${ref}` : `MNFY|PENDING_WEBHOOK|${ref}`,
            status: 'PENDING',
          })
          .returning();
        res.status(201).json({
          transaction: created,
          monnifyConfigured: hasMonnifyKeys,
          message: hasMonnifyKeys
            ? 'Payment initialized via Monnify. Awaiting verified server webhook.'
            : 'Payment reference created in PENDING status. Configure Monnify API credentials in server environment to process live gateway transfers.',
        });
      } catch (error) {
        console.error('Payment init error:', error);
        res.status(500).json({ error: 'Failed to initialize payment' });
      }
    },
  );

  app.post('/api/v1/payments/webhooks/monnify', async (req, res) => {
    try {
      const secret = process.env['MONNIFY_SECRET_KEY'];
      const signature = req.headers['monnify-signature'];
      if (secret) {
        const computed = crypto
          .createHmac('sha512', secret)
          .update(JSON.stringify(req.body))
          .digest('hex');
        if (signature !== computed) {
          res.status(401).json({ error: 'Invalid Monnify webhook signature' });
          return;
        }
      } else {
        res.status(403).json({ error: 'Monnify webhook verification requires MONNIFY_SECRET_KEY configured on server.' });
        return;
      }

      const ref = String(req.body?.eventData?.paymentReference ?? '');
      if (!ref) {
        res.status(400).json({ error: 'Missing paymentReference' });
        return;
      }
      const [updated] = await db
        .update(ledgerTransactions)
        .set({ status: 'VERIFIED' })
        .where(eq(ledgerTransactions.referenceCode, ref))
        .returning();
      res.json({ verified: true, transaction: updated ?? null });
    } catch (error) {
      console.error('Webhook error:', error);
      res.status(500).json({ error: 'Webhook processing failed' });
    }
  });

  // 14. Super Admin Portal (Strictly SUPER_ADMIN Role + Granular Permissions!)
  app.get(
    '/api/v1/admin/overview',
    authenticateUser,
    requireActiveSession,
    requireRole('SUPER_ADMIN'),
    requirePermission('users:manage', 'audit:read'),
    async (req: AuthRequest, res) => {
      try {
        const [
          allUsers,
          allProviders,
          allAmbulances,
          allEmergencies,
          allHospitals,
          allCorporate,
          allResponders,
          allLedger,
          allTickets,
          allAudit,
          allSettings,
        ] = await Promise.all([
          db.select().from(users),
          db.select().from(providers),
          db.select().from(ambulances),
          db.select().from(emergencyRequests),
          db.select().from(hospitals),
          db.select().from(corporateAccounts),
          db.select().from(firstResponders),
          db.select().from(ledgerTransactions),
          db.select().from(supportTickets).orderBy(desc(supportTickets.createdAt)),
          db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(60),
          db.select().from(systemSettings),
        ]);

        const activeEmergencies = allEmergencies.filter(
          (e) => !['CLOSED', 'CANCELLED', 'DUPLICATE', 'FALSE_ALARM'].includes(e.status),
        );
        const completedEmergencies = allEmergencies.filter((e) =>
          ['HANDOVER_COMPLETED', 'CLOSED'].includes(e.status),
        );
        const approvedProviders = allProviders.filter((p) => p.verificationStatus === 'APPROVED');
        const availableAmbulances = allAmbulances.filter((a) => a.status === 'AVAILABLE');

        const totalRevenue = allLedger
          .filter((t) => ['COMPANY_AMBULANCE', 'PLATFORM_COMMISSION', 'CORPORATE_SUBSCRIPTION', 'MEDICAL_LOGISTICS'].includes(t.category))
          .reduce((acc, row) => acc + Number(row.amountNgn), 0);

        const providerPayables = allLedger
          .filter((t) => t.category === 'THIRD_PARTY_TRIP' && t.status !== 'SETTLED')
          .reduce((acc, row) => acc + Number(row.amountNgn), 0);

        const settledSum = allLedger
          .filter((t) => t.category === 'THIRD_PARTY_TRIP' && t.status === 'SETTLED')
          .reduce((acc, row) => acc + Number(row.amountNgn), 0);

        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: 'SUPER_ADMIN',
            action: 'ADMIN_OVERVIEW_ACCESSED',
            targetEntity: 'AdminDashboard',
            result: 'SUCCESS',
          },
          req,
        );

        res.json({
          metrics: {
            totalUsers: allUsers.length,
            totalProviders: allProviders.length,
            approvedProviders: approvedProviders.length,
            totalAmbulances: allAmbulances.length,
            availableAmbulances: availableAmbulances.length,
            activeEmergencies: activeEmergencies.length,
            completedEmergencies: completedEmergencies.length,
            hospitalsCount: allHospitals.length,
            corporateClientsCount: allCorporate.length,
            totalRevenueNgn: totalRevenue,
            providerPayablesNgn: providerPayables,
            settledPayablesNgn: settledSum,
            openComplaintsCount: allTickets.filter((t) => t.status !== 'RESOLVED').length,
          },
          users: allUsers.map(sanitizeUser),
          providers: allProviders,
          ambulances: allAmbulances,
          emergencies: allEmergencies.slice(0, 60).map(({ guestTrackingToken: _t, ...em }) => em),
          hospitals: allHospitals,
          corporateAccounts: allCorporate,
          responders: allResponders,
          roleDefinitions: ROLE_DEFINITIONS,
          allPermissions: ALL_PERMISSIONS,
          tickets: allTickets,
          auditLogs: allAudit,
          settings: allSettings,
        });
      } catch (error) {
        console.error('Admin overview error:', error);
        res.status(500).json({ error: 'Failed to load admin overview' });
      }
    },
  );

  app.get(
    '/api/v1/admin/users',
    authenticateUser,
    requireActiveSession,
    requireRole('SUPER_ADMIN'),
    requirePermission('users:manage'),
    async (_req, res) => {
      const rows = await db.select().from(users).orderBy(desc(users.createdAt));
      res.json({ users: rows.map(sanitizeUser) });
    },
  );

  app.post(
    '/api/v1/admin/users',
    authenticateUser,
    requireActiveSession,
    requireRole('SUPER_ADMIN'),
    requirePermission('users:manage', 'roles:manage'),
    async (req: AuthRequest, res) => {
      try {
        const schema = z.object({
          email: z.string().email(),
          password: z.string().min(8),
          fullName: z.string().min(2).max(120),
          phone: z.string().max(30).optional().default(''),
          role: z.enum(ALL_ROLES as [RoleKey, ...RoleKey[]]),
          organisationId: z.string().uuid().optional().nullable(),
          accountStatus: z.enum(['PENDING', 'ACTIVE', 'SUSPENDED', 'REJECTED', 'DEACTIVATED', 'EXPIRED']).optional().default('ACTIVE'),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid user payload', details: parsed.error.flatten() });
          return;
        }
        const emailLower = parsed.data.email.trim().toLowerCase();
        const roleDef = ROLE_DEFINITIONS[parsed.data.role];
        const [created] = await db
          .insert(users)
          .values({
            uid: `admin_prov_${crypto.randomUUID()}`,
            email: emailLower,
            fullName: parsed.data.fullName.trim(),
            phone: parsed.data.phone,
            passwordHash: hashPassword(parsed.data.password),
            role: parsed.data.role,
            organisationId: parsed.data.organisationId ?? null,
            organisationType: roleDef.organisationType,
            accountStatus: parsed.data.accountStatus,
            verificationStatus: parsed.data.accountStatus === 'ACTIVE' ? 'VERIFIED' : 'PENDING',
          })
          .returning();

        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: 'SUPER_ADMIN',
            action: 'ADMIN_USER_CREATED',
            targetEntity: 'User',
            targetId: created.id,
            result: 'SUCCESS',
            details: { email: created.email, role: created.role, organisationId: created.organisationId },
          },
          req,
        );

        res.status(201).json({ user: sanitizeUser(created) });
      } catch (error) {
        console.error('Admin create user error:', error);
        res.status(500).json({ error: 'Failed to provision account' });
      }
    },
  );

  app.patch(
    '/api/v1/admin/users/:id/role',
    authenticateUser,
    requireActiveSession,
    requireRole('SUPER_ADMIN'),
    requirePermission('roles:manage'),
    async (req: AuthRequest, res) => {
      try {
        const requestedRole = String(req.body?.role ?? '');
        if (!isValidRole(requestedRole)) {
          res.status(400).json({ error: 'Invalid role specified' });
          return;
        }

        const existingRows = await db.select().from(users).where(eq(users.id, req.params.id)).limit(1);
        const existing = existingRows[0];
        if (!existing) {
          res.status(404).json({ error: 'User not found' });
          return;
        }

        const roleDef = ROLE_DEFINITIONS[requestedRole];
        const nextOrgId =
          req.body?.organisationId !== undefined ? req.body.organisationId : existing.organisationId;
        const nextOrgType =
          req.body?.organisationType !== undefined ? req.body.organisationType : roleDef.organisationType;

        const [updated] = await db
          .update(users)
          .set({
            role: requestedRole,
            organisationId: nextOrgId,
            organisationType: nextOrgType,
            tokenVersion: (existing.tokenVersion ?? 1) + 1,
            updatedAt: new Date(),
          })
          .where(eq(users.id, req.params.id))
          .returning();

        // Force active session invalidation/refresh promptly when role changes!
        await revokeAllUserSessions(req.params.id);

        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: 'SUPER_ADMIN',
            action: 'ROLE_UPDATED',
            targetEntity: 'User',
            targetId: req.params.id,
            result: 'SUCCESS',
            details: { previousRole: existing.role, newRole: requestedRole, organisationId: nextOrgId },
          },
          req,
        );
        res.json({ user: sanitizeUser(updated) });
      } catch (error) {
        console.error('Role update error:', error);
        res.status(500).json({ error: 'Failed to update user role' });
      }
    },
  );

  app.patch(
    '/api/v1/admin/users/:id/status',
    authenticateUser,
    requireActiveSession,
    requireRole('SUPER_ADMIN'),
    requirePermission('users:manage'),
    async (req: AuthRequest, res) => {
      try {
        const schema = z.object({
          accountStatus: z.enum(['PENDING', 'ACTIVE', 'SUSPENDED', 'REJECTED', 'DEACTIVATED', 'EXPIRED']),
          verificationStatus: z.enum(['PENDING', 'VERIFIED', 'REJECTED']).optional(),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid account status' });
          return;
        }
        const existingRows = await db.select().from(users).where(eq(users.id, req.params.id)).limit(1);
        const existing = existingRows[0];
        if (!existing) {
          res.status(404).json({ error: 'User not found' });
          return;
        }

        const isActive = parsed.data.accountStatus === 'ACTIVE' || parsed.data.accountStatus === 'PENDING';
        const [updated] = await db
          .update(users)
          .set({
            accountStatus: parsed.data.accountStatus,
            ...(parsed.data.verificationStatus ? { verificationStatus: parsed.data.verificationStatus } : {}),
            isActive,
            tokenVersion: (existing.tokenVersion ?? 1) + 1,
            updatedAt: new Date(),
          })
          .where(eq(users.id, req.params.id))
          .returning();

        if (!isActive || parsed.data.accountStatus === 'SUSPENDED') {
          await revokeAllUserSessions(req.params.id);
        }

        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: 'SUPER_ADMIN',
            action: `ACCOUNT_STATUS_${parsed.data.accountStatus}`,
            targetEntity: 'User',
            targetId: req.params.id,
            result: 'SUCCESS',
            details: { previousStatus: existing.accountStatus, newStatus: parsed.data.accountStatus },
          },
          req,
        );

        res.json({ user: sanitizeUser(updated) });
      } catch (error) {
        console.error('Status update error:', error);
        res.status(500).json({ error: 'Failed to update account status' });
      }
    },
  );

  app.patch(
    '/api/v1/admin/users/:id/permissions',
    authenticateUser,
    requireActiveSession,
    requireRole('SUPER_ADMIN'),
    requirePermission('permissions:manage'),
    async (req: AuthRequest, res) => {
      try {
        const schema = z.object({
          extraPermissionsJson: z.array(z.string()).default([]),
          deniedPermissionsJson: z.array(z.string()).default([]),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid permissions payload' });
          return;
        }
        const existingRows = await db.select().from(users).where(eq(users.id, req.params.id)).limit(1);
        const existing = existingRows[0];
        if (!existing) {
          res.status(404).json({ error: 'User not found' });
          return;
        }
        const [updated] = await db
          .update(users)
          .set({
            extraPermissionsJson: parsed.data.extraPermissionsJson,
            deniedPermissionsJson: parsed.data.deniedPermissionsJson,
            tokenVersion: (existing.tokenVersion ?? 1) + 1,
            updatedAt: new Date(),
          })
          .where(eq(users.id, req.params.id))
          .returning();

        await revokeAllUserSessions(req.params.id);

        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: 'SUPER_ADMIN',
            action: 'PERMISSIONS_UPDATED',
            targetEntity: 'User',
            targetId: req.params.id,
            result: 'SUCCESS',
            details: parsed.data,
          },
          req,
        );
        res.json({ user: sanitizeUser(updated) });
      } catch (error) {
        console.error('Permissions update error:', error);
        res.status(500).json({ error: 'Failed to update permissions' });
      }
    },
  );

  app.patch(
    '/api/v1/admin/hospitals/:id/verify',
    authenticateUser,
    requireActiveSession,
    requireRole('SUPER_ADMIN'),
    requirePermission('hospital:approve'),
    async (req: AuthRequest, res) => {
      try {
        const verificationStatus = String(req.body?.verificationStatus ?? 'VERIFIED');
        const [updated] = await db
          .update(hospitals)
          .set({
            verificationStatus,
            receivingStatus: verificationStatus === 'VERIFIED' ? 'RECEIVING' : 'UNKNOWN',
          })
          .where(eq(hospitals.id, req.params.id))
          .returning();
        if (!updated) {
          res.status(404).json({ error: 'Hospital not found' });
          return;
        }
        if (verificationStatus === 'VERIFIED') {
          await db
            .update(users)
            .set({ accountStatus: 'ACTIVE', verificationStatus: 'VERIFIED', updatedAt: new Date() })
            .where(and(eq(users.organisationId, updated.id), eq(users.organisationType, 'HOSPITAL')));
        }
        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: 'SUPER_ADMIN',
            action: `HOSPITAL_${verificationStatus}`,
            targetEntity: 'Hospital',
            targetId: updated.id,
            result: 'SUCCESS',
          },
          req,
        );
        res.json({ hospital: updated });
      } catch (error) {
        console.error('Verify hospital error:', error);
        res.status(500).json({ error: 'Failed to verify hospital' });
      }
    },
  );

  app.patch(
    '/api/v1/admin/settings',
    authenticateUser,
    requireActiveSession,
    requireRole('SUPER_ADMIN'),
    requirePermission('settings:manage'),
    async (req: AuthRequest, res) => {
      try {
        const schema = z.object({
          settingKey: z.string().min(2).max(100),
          settingValueJson: z.record(z.string(), z.unknown()),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid setting payload' });
          return;
        }
        const [upserted] = await db
          .insert(systemSettings)
          .values({
            settingKey: parsed.data.settingKey,
            settingValueJson: parsed.data.settingValueJson,
            updatedBy: req.dbUser!.email,
          })
          .onConflictDoUpdate({
            target: systemSettings.settingKey,
            set: {
              settingValueJson: parsed.data.settingValueJson,
              updatedBy: req.dbUser!.email,
              updatedAt: new Date(),
            },
          })
          .returning();

        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: 'SUPER_ADMIN',
            action: 'SYSTEM_SETTINGS_UPDATED',
            targetEntity: 'SystemSettings',
            targetId: parsed.data.settingKey,
            result: 'SUCCESS',
          },
          req,
        );
        res.json({ setting: upserted });
      } catch (error) {
        console.error('Settings update error:', error);
        res.status(500).json({ error: 'Failed to update system setting' });
      }
    },
  );

  app.get(
    '/api/v1/admin/audit-logs',
    authenticateUser,
    requireActiveSession,
    requireRole('SUPER_ADMIN'),
    requirePermission('audit:read'),
    async (_req, res) => {
      const logs = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100);
      res.json({ auditLogs: logs });
    },
  );

  app.post(
    '/api/v1/admin/support-tickets',
    authenticateUser,
    requireActiveSession,
    async (req: AuthRequest, res) => {
      try {
        const schema = z.object({
          subject: z.string().min(3).max(250),
          priority: z.enum(['HIGH', 'MEDIUM', 'LOW']).default('MEDIUM'),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid ticket payload' });
          return;
        }
        const ticketRef = `SUP-${Math.floor(4200 + Math.random() * 5700)}`;
        const [created] = await db
          .insert(supportTickets)
          .values({
            ticketRef,
            reporterName: req.dbUser!.fullName,
            roleType: req.activeRole ?? 'PATIENT',
            subject: parsed.data.subject,
            priority: parsed.data.priority,
          })
          .returning();
        res.status(201).json({ ticket: created });
      } catch (error) {
        console.error('Ticket create error:', error);
        res.status(500).json({ error: 'Failed to create support ticket' });
      }
    },
  );

  // Register Phase 1-5 Advanced Ecosystem Routes
  registerEcosystemRoutes(app, broadcastEvent);

  // Register Hybrid Vehicle & Driver GPS Tracking Routes
  registerTrackingRoutes(app, broadcastEvent);
}

export function getAllowedPortalForUser(role: string): PortalKey {
  return getPortalForRole(role);
}
