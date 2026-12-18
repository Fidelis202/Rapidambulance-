import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { and, count, desc, eq, gte } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  aiInteractionLogs,
  ambulances,
  corporateAccounts,
  crewMembers,
  emergencyChannelLogs,
  emergencyRequests,
  familyGroups,
  familyMembers,
  familyNotifications,
  fleetExpenses,
  fleetFuelRecords,
  fleetMaintenanceLogs,
  hospitalCapacityHistory,
  hospitals,
  insuranceAuthorisations,
  insuranceClaims,
  insuranceEligibilityChecks,
  insuranceProviders,
  membershipBeneficiaries,
  membershipPlans,
  memberships,
  partnerOrganisations,
  patientHandovers,
  providers,
  rapidIdAccessLogs,
  rapidIds,
  ussdSessions,
  vehicleInspections,
} from '../db/schema.ts';
import {
  authenticateUser,
  optionalAuth,
  requireActiveSession,
  requirePermission,
  requireRole,
  type AuthRequest,
} from '../middleware/auth.ts';
import { recordSecurityAudit } from './audit.ts';
import {
  decryptMedicalPayload,
  encryptMedicalPayload,
  generateOpaqueQrToken,
  generateRapidIdCode,
  hashQrToken,
  verifyHmacSignature,
} from './cryptoUtils.ts';
import type { BroadcastFn } from './routes.ts';

function computeReadinessForAmbulance(
  amb: typeof ambulances.$inferSelect,
  crewForAmb: Array<typeof crewMembers.$inferSelect>,
  latestInspection?: typeof vehicleInspections.$inferSelect,
): {
  readinessScore: number;
  dispatchable: boolean;
  blockers: string[];
  warnings: string[];
  gpsAgeMinutes: number;
} {
  const now = Date.now();
  const blockers: string[] = [];
  const warnings: string[] = [];

  const todayIso = new Date().toISOString().slice(0, 10);
  if (amb.roadworthyUntil < todayIso) {
    blockers.push(`Roadworthiness expired (${amb.roadworthyUntil})`);
  }
  if (amb.insuranceUntil < todayIso) {
    blockers.push(`Insurance expired (${amb.insuranceUntil})`);
  }
  if (amb.status === 'SUSPENDED' || amb.status === 'MAINTENANCE') {
    blockers.push(`Vehicle status is ${amb.status}`);
  }
  if (!amb.equipmentChecklistOk) {
    blockers.push('Mandatory medical equipment checklist incomplete');
  }
  if (amb.connectivityStatus === 'OFFLINE') {
    blockers.push('Telemetry device is OFFLINE');
  }
  if (latestInspection && latestInspection.overallResult === 'FAIL') {
    blockers.push(`Latest inspection FAILED (${latestInspection.deficienciesNote || 'check log'})`);
  }

  const gpsAgeMinutes = Math.max(0, Math.round((now - new Date(amb.gpsUpdatedAt).getTime()) / 60000));
  if (gpsAgeMinutes > 30) {
    blockers.push(`GPS telemetry stale (${gpsAgeMinutes}m old)`);
  } else if (gpsAgeMinutes > 5) {
    warnings.push(`GPS signal lagging (${gpsAgeMinutes}m old)`);
  }

  const readyCrew = crewForAmb.filter(
    (c) => c.dutyStatus === 'ON_DUTY' && c.verificationStatus === 'VERIFIED',
  );
  if (readyCrew.length === 0) {
    warnings.push('No verified on-duty crew assigned');
  }
  const expiringCrew = crewForAmb.filter(
    (c) => c.certificationExpiresAt && c.certificationExpiresAt < new Date(now + 30 * 86400000).toISOString().slice(0, 10),
  );
  if (expiringCrew.length > 0) {
    warnings.push(`${expiringCrew.length} crew certification(s) expiring within 30 days`);
  }

  if (amb.fuelLevelPct < 25) {
    warnings.push(`Low fuel level (${amb.fuelLevelPct}%)`);
  }

  let score = 100;
  score -= blockers.length * 25;
  score -= warnings.length * 8;
  score = Math.max(0, Math.min(100, score));

  // Safety rule: numeric score NEVER overrides mandatory safety blockers
  return {
    readinessScore: score,
    dispatchable: blockers.length === 0,
    blockers,
    warnings,
    gpsAgeMinutes,
  };
}

function parseSmsSosText(rawText: string): {
  valid: boolean;
  location: string;
  category: string;
  callback: string;
} {
  const cleaned = rawText.trim();
  const match = cleaned.match(/^SOS\s+([^|\n]+?)(?:\s*\|\s*|\s{2,})([^|\n]+?)(?:(?:\s*\|\s*|\s{2,})([+\d\s-]{7,20}))?$/i);
  if (match) {
    return {
      valid: Boolean(match[1]?.trim()),
      location: match[1]?.trim() || '',
      category: match[2]?.trim() || 'Other or unknown emergency',
      callback: match[3]?.trim() || '',
    };
  }
  const simple = cleaned.match(/^SOS\s+(.+)$/i);
  if (simple) {
    return {
      valid: false,
      location: simple[1].trim(),
      category: 'Other or unknown emergency',
      callback: '',
    };
  }
  return { valid: false, location: '', category: '', callback: '' };
}

async function ensureDefaultPlansSeeded() {
  const existing = await db.select({ value: count() }).from(membershipPlans);
  if (Number(existing[0]?.value ?? 0) === 0) {
    await db
      .insert(membershipPlans)
      .values([
        {
          planCode: 'RC-IND-ANNUAL',
          name: 'RapidCare Individual',
          membershipType: 'INDIVIDUAL',
          priceNgn: '35000.00',
          billingCycle: 'ANNUAL',
          maxBeneficiaries: 1,
          serviceTerritoriesJson: ['Lagos', 'Abuja'],
          benefitsJson: [
            'RapidID digital medical identity & QR card',
            'Priority care coordination desk access',
            'Up to 2 scheduled inter-hospital transfers/year (plan terms apply)',
          ],
          coverageLimitsText: 'Subject to ambulance availability and clinical triage priority. Does not guarantee dispatch where no unit is available.',
        },
        {
          planCode: 'RC-FAM-ANNUAL',
          name: 'RapidCare Family Circle',
          membershipType: 'FAMILY',
          priceNgn: '110000.00',
          billingCycle: 'ANNUAL',
          maxBeneficiaries: 6,
          serviceTerritoriesJson: ['Lagos', 'Abuja', 'Port Harcourt'],
          benefitsJson: [
            'Up to 6 covered family members & dependants',
            'Family Emergency Circle live SMS/in-app SOS alerts',
            'RapidID cards for every registered dependant',
          ],
          coverageLimitsText: 'Emergency assistance is never prioritised over clinically more urgent cases.',
        },
        {
          planCode: 'RC-CORP-ENT',
          name: 'RapidCare Corporate & Institutional',
          membershipType: 'CORPORATE',
          priceNgn: '850000.00',
          billingCycle: 'ANNUAL',
          maxBeneficiaries: 100,
          serviceTerritoriesJson: ['Lagos', 'Abuja', 'Port Harcourt', 'Kano'],
          benefitsJson: [
            'Workplace safety dashboard & multi-site locations',
            'Employee & authorised dependant emergency coordination',
            'Dedicated standby ambulance scheduling & incident reporting',
          ],
          coverageLimitsText: 'Final pricing and SLA agreed via signed corporate service agreement.',
        },
        {
          planCode: 'RC-EVENT-DAY',
          name: 'RapidCare Event Standby Coverage',
          membershipType: 'EVENT_COVERAGE',
          priceNgn: '220000.00',
          billingCycle: 'EVENT',
          maxBeneficiaries: 500,
          serviceTerritoriesJson: ['Lagos', 'Abuja'],
          benefitsJson: [
            'Dedicated BLS/ALS standby ambulance unit booking',
            'On-site incident command liaison',
            'Post-event readiness & incident log',
          ],
          coverageLimitsText: 'Single event day (up to 12 hours). Additional hours billed per agreement.',
        },
      ])
      .onConflictDoNothing();
  }

  const existingHmos = await db.select({ value: count() }).from(insuranceProviders);
  if (Number(existingHmos[0]?.value ?? 0) === 0) {
    await db.insert(insuranceProviders).values([
      {
        name: 'Reliance Health (Adapter Pending)',
        nhiaCode: 'HMO-NG-001',
        adapterKey: 'MANUAL_VERIFICATION',
        contactEmail: 'claims@example-hmo.ng',
        contactPhone: '+234 1 000 0000',
        status: 'PENDING_INTEGRATION',
        coverageSummary: 'Live API adapter pending partnership credentials. Manual pre-authorisation recorded without delaying emergency dispatch.',
      },
      {
        name: 'Hygeia HMO (Adapter Pending)',
        nhiaCode: 'HMO-NG-002',
        adapterKey: 'MANUAL_VERIFICATION',
        contactEmail: 'emergency-auth@example-hmo.ng',
        contactPhone: '+234 1 000 0001',
        status: 'PENDING_INTEGRATION',
        coverageSummary: 'Manual verification only until live HMO API keys are configured.',
      },
    ]);
  }
}

export function registerEcosystemRoutes(app: Express, broadcastEvent: BroadcastFn): void {
  ensureDefaultPlansSeeded().catch((err) => console.warn('Ecosystem reference seed skipped:', err));

  // ==================== 1. RAPIDID — DIGITAL MEDICAL IDENTITY ====================
  const medicalProfileSchema = z.object({
    fullName: z.string().min(2).max(160),
    dateOfBirth: z.string().max(40).optional().default(''),
    photoUrl: z
      .string()
      .max(500)
      .optional()
      .default('')
      .refine((v) => !v || v.startsWith('https://') || v.startsWith('http://'), 'Photo URL must use http(s)'),
    bloodGroup: z.string().max(10).optional().default(''),
    allergies: z.string().max(1000).optional().default(''),
    existingConditions: z.string().max(1000).optional().default(''),
    medications: z.string().max(1000).optional().default(''),
    emergencyContacts: z
      .array(z.object({ name: z.string().min(1), phone: z.string().min(6), relationship: z.string().default('Family') }))
      .max(6)
      .optional()
      .default([]),
    importantMedicalHistory: z.string().max(1500).optional().default(''),
    additionalNotes: z.string().max(1000).optional().default(''),
    preferredHospitalId: z.string().uuid().nullable().optional(),
    allowNonEmergencyView: z.boolean().optional().default(false),
    allowEmergencyBreakGlass: z.boolean().optional().default(true),
    shareWithFamily: z.boolean().optional().default(false),
  });

  app.get('/api/v1/rapidid/me', authenticateUser, requireActiveSession, async (req: AuthRequest, res: Response) => {
    try {
      const [record] = await db.select().from(rapidIds).where(eq(rapidIds.userId, req.dbUser!.id)).limit(1);
      if (!record) {
        res.json({ rapidId: null, medicalProfile: null, accessLogs: [] });
        return;
      }
      const logs = await db
        .select()
        .from(rapidIdAccessLogs)
        .where(eq(rapidIdAccessLogs.rapidId, record.id))
        .orderBy(desc(rapidIdAccessLogs.createdAt))
        .limit(30);

      res.json({
        rapidId: {
          id: record.id,
          rapidIdCode: record.rapidIdCode,
          qrTokenLast4: record.qrTokenLast4,
          bloodGroup: record.bloodGroup,
          bloodGroupVerified: record.bloodGroupVerified,
          preferredHospitalId: record.preferredHospitalId,
          allowNonEmergencyView: record.allowNonEmergencyView,
          allowEmergencyBreakGlass: record.allowEmergencyBreakGlass,
          shareWithFamily: record.shareWithFamily,
          ndpaConsentVersion: record.ndpaConsentVersion,
          ndpaConsentAt: record.ndpaConsentAt,
          consentWithdrawnAt: record.consentWithdrawnAt,
          isActive: record.isActive,
          updatedAt: record.updatedAt,
        },
        medicalProfile: decryptMedicalPayload(record.encryptedMedicalJson),
        accessLogs: logs,
      });
    } catch (error) {
      console.error('Get RapidID error:', error);
      res.status(500).json({ error: 'Failed to load RapidID' });
    }
  });

  app.post('/api/v1/rapidid', authenticateUser, requireActiveSession, async (req: AuthRequest, res: Response) => {
    try {
      const parsed = medicalProfileSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid RapidID details', details: parsed.error.flatten() });
        return;
      }
      const existing = await db.select().from(rapidIds).where(eq(rapidIds.userId, req.dbUser!.id)).limit(1);
      if (existing.length > 0) {
        res.status(409).json({ error: 'RapidID already exists. Use PATCH /api/v1/rapidid/me to update.' });
        return;
      }

      const { rawToken, tokenHash, last4 } = generateOpaqueQrToken();
      const rapidIdCode = generateRapidIdCode();
      const encrypted = encryptMedicalPayload({
        fullName: parsed.data.fullName,
        dateOfBirth: parsed.data.dateOfBirth,
        photoUrl: parsed.data.photoUrl,
        bloodGroup: parsed.data.bloodGroup,
        allergies: parsed.data.allergies,
        existingConditions: parsed.data.existingConditions,
        medications: parsed.data.medications,
        emergencyContacts: parsed.data.emergencyContacts,
        importantMedicalHistory: parsed.data.importantMedicalHistory,
        additionalNotes: parsed.data.additionalNotes,
      });

      const [created] = await db
        .insert(rapidIds)
        .values({
          userId: req.dbUser!.id,
          rapidIdCode,
          qrTokenHash: tokenHash,
          qrTokenLast4: last4,
          bloodGroup: parsed.data.bloodGroup,
          bloodGroupVerified: false, // Must be verified clinically, never self-certified
          encryptedMedicalJson: encrypted,
          preferredHospitalId: parsed.data.preferredHospitalId ?? null,
          allowNonEmergencyView: parsed.data.allowNonEmergencyView,
          allowEmergencyBreakGlass: parsed.data.allowEmergencyBreakGlass,
          shareWithFamily: parsed.data.shareWithFamily,
        })
        .returning();

      await recordSecurityAudit(
        {
          userId: req.dbUser!.id,
          actorEmail: req.dbUser!.email,
          actorRole: req.activeRole ?? 'PATIENT',
          action: 'RAPIDID_CREATED',
          targetEntity: 'RapidID',
          targetId: created.id,
          result: 'SUCCESS',
        },
        req,
      );

      res.status(201).json({
        rapidId: {
          id: created.id,
          rapidIdCode: created.rapidIdCode,
          qrTokenLast4: created.qrTokenLast4,
          bloodGroup: created.bloodGroup,
          bloodGroupVerified: created.bloodGroupVerified,
          allowNonEmergencyView: created.allowNonEmergencyView,
          allowEmergencyBreakGlass: created.allowEmergencyBreakGlass,
          shareWithFamily: created.shareWithFamily,
        },
        // Returned once on creation or rotation so patient can print/download QR card
        qrToken: rawToken,
      });
    } catch (error) {
      console.error('Create RapidID error:', error);
      res.status(500).json({ error: 'Failed to create RapidID' });
    }
  });

  app.patch('/api/v1/rapidid/me', authenticateUser, requireActiveSession, async (req: AuthRequest, res: Response) => {
    try {
      const parsed = medicalProfileSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid RapidID update', details: parsed.error.flatten() });
        return;
      }
      const [existing] = await db.select().from(rapidIds).where(eq(rapidIds.userId, req.dbUser!.id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'RapidID not found. Create one first.' });
        return;
      }
      const currentPayload = decryptMedicalPayload(existing.encryptedMedicalJson);
      const nextPayload = {
        ...currentPayload,
        ...(parsed.data.fullName !== undefined ? { fullName: parsed.data.fullName } : {}),
        ...(parsed.data.dateOfBirth !== undefined ? { dateOfBirth: parsed.data.dateOfBirth } : {}),
        ...(parsed.data.photoUrl !== undefined ? { photoUrl: parsed.data.photoUrl } : {}),
        ...(parsed.data.bloodGroup !== undefined ? { bloodGroup: parsed.data.bloodGroup } : {}),
        ...(parsed.data.allergies !== undefined ? { allergies: parsed.data.allergies } : {}),
        ...(parsed.data.existingConditions !== undefined ? { existingConditions: parsed.data.existingConditions } : {}),
        ...(parsed.data.medications !== undefined ? { medications: parsed.data.medications } : {}),
        ...(parsed.data.emergencyContacts !== undefined ? { emergencyContacts: parsed.data.emergencyContacts } : {}),
        ...(parsed.data.importantMedicalHistory !== undefined ? { importantMedicalHistory: parsed.data.importantMedicalHistory } : {}),
        ...(parsed.data.additionalNotes !== undefined ? { additionalNotes: parsed.data.additionalNotes } : {}),
      };

      const bloodChanged = parsed.data.bloodGroup !== undefined && parsed.data.bloodGroup !== existing.bloodGroup;

      const [updated] = await db
        .update(rapidIds)
        .set({
          bloodGroup: parsed.data.bloodGroup ?? existing.bloodGroup,
          bloodGroupVerified: bloodChanged ? false : existing.bloodGroupVerified,
          encryptedMedicalJson: encryptMedicalPayload(nextPayload),
          preferredHospitalId:
            parsed.data.preferredHospitalId !== undefined ? parsed.data.preferredHospitalId : existing.preferredHospitalId,
          allowNonEmergencyView: parsed.data.allowNonEmergencyView ?? existing.allowNonEmergencyView,
          allowEmergencyBreakGlass: parsed.data.allowEmergencyBreakGlass ?? existing.allowEmergencyBreakGlass,
          shareWithFamily: parsed.data.shareWithFamily ?? existing.shareWithFamily,
          consentWithdrawnAt: null,
          isActive: true,
          updatedAt: new Date(),
        })
        .where(eq(rapidIds.id, existing.id))
        .returning();

      res.json({
        rapidId: {
          id: updated.id,
          rapidIdCode: updated.rapidIdCode,
          qrTokenLast4: updated.qrTokenLast4,
          bloodGroup: updated.bloodGroup,
          bloodGroupVerified: updated.bloodGroupVerified,
          allowNonEmergencyView: updated.allowNonEmergencyView,
          allowEmergencyBreakGlass: updated.allowEmergencyBreakGlass,
          shareWithFamily: updated.shareWithFamily,
          isActive: updated.isActive,
          updatedAt: updated.updatedAt,
        },
        medicalProfile: nextPayload,
      });
    } catch (error) {
      console.error('Update RapidID error:', error);
      res.status(500).json({ error: 'Failed to update RapidID' });
    }
  });

  app.post('/api/v1/rapidid/rotate-qr', authenticateUser, requireActiveSession, async (req: AuthRequest, res: Response) => {
    const [existing] = await db.select().from(rapidIds).where(eq(rapidIds.userId, req.dbUser!.id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'RapidID not found' });
      return;
    }
    const { rawToken, tokenHash, last4 } = generateOpaqueQrToken();
    await db
      .update(rapidIds)
      .set({ qrTokenHash: tokenHash, qrTokenLast4: last4, updatedAt: new Date() })
      .where(eq(rapidIds.id, existing.id));

    await recordSecurityAudit(
      {
        userId: req.dbUser!.id,
        actorEmail: req.dbUser!.email,
        actorRole: req.activeRole ?? 'PATIENT',
        action: 'RAPIDID_QR_ROTATED',
        targetEntity: 'RapidID',
        targetId: existing.id,
        result: 'SUCCESS',
      },
      req,
    );

    res.json({ qrToken: rawToken, qrTokenLast4: last4, rapidIdCode: existing.rapidIdCode });
  });

  app.delete('/api/v1/rapidid/consent', authenticateUser, requireActiveSession, async (req: AuthRequest, res: Response) => {
    const [existing] = await db.select().from(rapidIds).where(eq(rapidIds.userId, req.dbUser!.id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'RapidID not found' });
      return;
    }
    await db
      .update(rapidIds)
      .set({
        allowNonEmergencyView: false,
        shareWithFamily: false,
        consentWithdrawnAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(rapidIds.id, existing.id));
    await recordSecurityAudit(
      {
        userId: req.dbUser!.id,
        actorEmail: req.dbUser!.email,
        actorRole: req.activeRole ?? 'PATIENT',
        action: 'RAPIDID_CONSENT_WITHDRAWN',
        targetEntity: 'RapidID',
        targetId: existing.id,
        result: 'SUCCESS',
      },
      req,
    );
    res.json({ withdrawn: true });
  });

  app.get('/api/v1/rapidid/access-logs', authenticateUser, requireActiveSession, async (req: AuthRequest, res: Response) => {
    const [existing] = await db.select().from(rapidIds).where(eq(rapidIds.userId, req.dbUser!.id)).limit(1);
    if (!existing) {
      res.json({ accessLogs: [] });
      return;
    }
    const logs = await db
      .select()
      .from(rapidIdAccessLogs)
      .where(eq(rapidIdAccessLogs.rapidId, existing.id))
      .orderBy(desc(rapidIdAccessLogs.createdAt))
      .limit(50);
    res.json({ accessLogs: logs });
  });

  app.post(
    '/api/v1/rapidid/verify-qr',
    authenticateUser,
    requireActiveSession,
    requireRole(
      'AMBULANCE_PROVIDER_OWNER',
      'PROVIDER_MANAGER',
      'PROVIDER_STAFF',
      'FLEET_DRIVER',
      'AMBULANCE_CREW',
      'HOSPITAL_ADMIN',
      'HOSPITAL_STAFF',
      'DISPATCHER',
      'DISPATCH_SUPERVISOR',
      'OPERATIONS_MANAGER',
      'FIRST_RESPONDER',
      'RESPONDER_ADMIN',
      'SUPER_ADMIN',
    ),
    async (req: AuthRequest, res: Response) => {
      try {
        const schema = z.object({
          qrToken: z.string().min(8).max(160),
          accessMode: z.enum(['STANDARD', 'BREAK_GLASS']).default('STANDARD'),
          reason: z.string().min(5, 'Clinical/emergency access reason is required').max(300),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Valid QR token and access reason required.' });
          return;
        }
        const tokenHash = hashQrToken(parsed.data.qrToken);
        const [record] = await db.select().from(rapidIds).where(eq(rapidIds.qrTokenHash, tokenHash)).limit(1);
        if (!record || !record.isActive) {
          res.status(404).json({ error: 'RapidID QR token invalid, rotated, or inactive.' });
          return;
        }

        if (parsed.data.accessMode === 'BREAK_GLASS' && !record.allowEmergencyBreakGlass) {
          res.status(403).json({ error: 'Patient has disabled break-glass RapidID override.' });
          return;
        }

        if (parsed.data.accessMode === 'STANDARD' && !record.allowNonEmergencyView) {
          res.status(403).json({
            error: 'Patient restricts non-emergency access. Switch to Emergency Break-Glass with explicit justification if legally required.',
            breakGlassPermitted: record.allowEmergencyBreakGlass,
          });
          return;
        }

        const fullData = decryptMedicalPayload(record.encryptedMedicalJson);
        const permittedEmergencyData = {
          rapidIdCode: record.rapidIdCode,
          fullName: fullData.fullName,
          dateOfBirth: fullData.dateOfBirth,
          bloodGroup: record.bloodGroup,
          bloodGroupVerified: record.bloodGroupVerified,
          allergies: fullData.allergies,
          existingConditions: fullData.existingConditions,
          medications: fullData.medications,
          emergencyContacts: fullData.emergencyContacts,
          additionalNotes: fullData.additionalNotes,
          ...(parsed.data.accessMode === 'STANDARD' ? { importantMedicalHistory: fullData.importantMedicalHistory } : {}),
        };

        await db.insert(rapidIdAccessLogs).values({
          rapidId: record.id,
          accessorUserId: req.dbUser!.id,
          accessorName: req.dbUser!.fullName,
          accessorRole: req.activeRole ?? req.dbUser!.role,
          accessorOrgId: req.activeOrganisationId ?? '',
          accessMode: parsed.data.accessMode,
          reason: parsed.data.reason,
          fieldsAccessedJson: Object.keys(permittedEmergencyData),
          ipAddress: String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').slice(0, 64),
        });

        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: req.activeRole ?? req.dbUser!.role,
            action: parsed.data.accessMode === 'BREAK_GLASS' ? 'RAPIDID_BREAK_GLASS_ACCESS' : 'RAPIDID_QR_SCANNED',
            targetEntity: 'RapidID',
            targetId: record.id,
            result: 'SUCCESS',
            details: { reason: parsed.data.reason },
          },
          req,
        );

        res.json({
          accessMode: parsed.data.accessMode,
          ndpaNotice: 'Access permanently logged for patient audit under NDPA 2023.',
          patient: permittedEmergencyData,
        });
      } catch (error) {
        console.error('RapidID verify QR error:', error);
        res.status(500).json({ error: 'QR verification failed' });
      }
    },
  );

  // ==================== 2. FAMILY EMERGENCY CIRCLE ====================
  app.get('/api/v1/family', authenticateUser, requireActiveSession, async (req: AuthRequest, res: Response) => {
    const [group] = await db.select().from(familyGroups).where(eq(familyGroups.ownerUserId, req.dbUser!.id)).limit(1);
    if (!group) {
      res.json({ group: null, members: [], notifications: [] });
      return;
    }
    const members = await db.select().from(familyMembers).where(eq(familyMembers.familyGroupId, group.id));
    const notifications = await db
      .select()
      .from(familyNotifications)
      .where(eq(familyNotifications.familyGroupId, group.id))
      .orderBy(desc(familyNotifications.createdAt))
      .limit(20);
    res.json({ group, members, notifications });
  });

  app.post('/api/v1/family', authenticateUser, requireActiveSession, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      groupName: z.string().min(2).max(120),
      defaultNotifySms: z.boolean().optional().default(true),
      defaultNotifyInApp: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid family circle details' });
      return;
    }
    const existing = await db.select().from(familyGroups).where(eq(familyGroups.ownerUserId, req.dbUser!.id)).limit(1);
    if (existing.length > 0) {
      const [updated] = await db
        .update(familyGroups)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(familyGroups.id, existing[0].id))
        .returning();
      res.json({ group: updated });
      return;
    }
    const [created] = await db
      .insert(familyGroups)
      .values({ ownerUserId: req.dbUser!.id, ...parsed.data })
      .returning();
    res.status(201).json({ group: created });
  });

  app.post('/api/v1/family/members', authenticateUser, requireActiveSession, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      fullName: z.string().min(2).max(120),
      relationship: z.enum(['SPOUSE', 'CHILD', 'PARENT', 'SIBLING', 'DEPENDANT', 'CAREGIVER', 'OTHER']),
      phone: z.string().min(6).max(30),
      email: z.string().email().optional().or(z.literal('')),
      dateOfBirth: z.string().max(40).optional().default(''),
      bloodGroup: z.string().max(10).optional().default(''),
      allergiesNote: z.string().max(300).optional().default(''),
      isDependant: z.boolean().optional().default(false),
      canTrackEmergencies: z.boolean().optional().default(true),
      canViewMedicalSummary: z.boolean().optional().default(false), // Explicitly opt-in only!
      notifyOnSos: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid family member details', details: parsed.error.flatten() });
      return;
    }
    let [group] = await db.select().from(familyGroups).where(eq(familyGroups.ownerUserId, req.dbUser!.id)).limit(1);
    if (!group) {
      [group] = await db
        .insert(familyGroups)
        .values({ ownerUserId: req.dbUser!.id, groupName: `${req.dbUser!.fullName}'s Family Circle` })
        .returning();
    }
    const [created] = await db
      .insert(familyMembers)
      .values({
        familyGroupId: group.id,
        fullName: parsed.data.fullName,
        relationship: parsed.data.relationship,
        phone: parsed.data.phone,
        email: parsed.data.email ?? '',
        dateOfBirth: parsed.data.dateOfBirth,
        bloodGroup: parsed.data.bloodGroup,
        allergiesNote: parsed.data.allergiesNote,
        isDependant: parsed.data.isDependant,
        canTrackEmergencies: parsed.data.canTrackEmergencies,
        canViewMedicalSummary: parsed.data.canViewMedicalSummary,
        notifyOnSos: parsed.data.notifyOnSos,
      })
      .returning();
    res.status(201).json({ member: created });
  });

  app.patch('/api/v1/family/members/:id', authenticateUser, requireActiveSession, async (req: AuthRequest, res: Response) => {
    const [group] = await db.select().from(familyGroups).where(eq(familyGroups.ownerUserId, req.dbUser!.id)).limit(1);
    if (!group) {
      res.status(404).json({ error: 'Family group not found' });
      return;
    }
    const schema = z.object({
      canTrackEmergencies: z.boolean().optional(),
      canViewMedicalSummary: z.boolean().optional(),
      notifyOnSos: z.boolean().optional(),
      consentStatus: z.enum(['ACTIVE', 'PAUSED', 'WITHDRAWN']).optional(),
      allergiesNote: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid update' });
      return;
    }
    const [updated] = await db
      .update(familyMembers)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(familyMembers.id, req.params.id), eq(familyMembers.familyGroupId, group.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Family member not found' });
      return;
    }
    res.json({ member: updated });
  });

  app.delete('/api/v1/family/members/:id', authenticateUser, requireActiveSession, async (req: AuthRequest, res: Response) => {
    const [group] = await db.select().from(familyGroups).where(eq(familyGroups.ownerUserId, req.dbUser!.id)).limit(1);
    if (!group) {
      res.status(404).json({ error: 'Family group not found' });
      return;
    }
    await db
      .delete(familyMembers)
      .where(and(eq(familyMembers.id, req.params.id), eq(familyMembers.familyGroupId, group.id)));
    res.json({ deleted: true });
  });

  app.post('/api/v1/family/sos-notify', authenticateUser, requireActiveSession, async (req: AuthRequest, res: Response) => {
    const schema = z.object({ emergencyId: z.string().uuid() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'emergencyId required' });
      return;
    }
    const [em] = await db
      .select()
      .from(emergencyRequests)
      .where(and(eq(emergencyRequests.id, parsed.data.emergencyId), eq(emergencyRequests.patientUserId, req.dbUser!.id)))
      .limit(1);
    if (!em) {
      res.status(404).json({ error: 'Emergency not found or not owned by you' });
      return;
    }
    const [group] = await db.select().from(familyGroups).where(eq(familyGroups.ownerUserId, req.dbUser!.id)).limit(1);
    if (!group) {
      res.json({ notified: 0, note: 'No family circle configured.' });
      return;
    }
    const members = await db
      .select()
      .from(familyMembers)
      .where(and(eq(familyMembers.familyGroupId, group.id), eq(familyMembers.notifyOnSos, true)));

    const termiiConfigured = Boolean(process.env['TERMII_API_KEY']?.trim());
    const expiresAt = new Date(Date.now() + 6 * 3600 * 1000);
    const createdNotifs = [];

    for (const m of members) {
      const shareToken = m.canTrackEmergencies ? crypto.randomBytes(12).toString('hex') : '';
      const [notif] = await db
        .insert(familyNotifications)
        .values({
          familyGroupId: group.id,
          emergencyId: em.id,
          recipientName: m.fullName,
          recipientPhone: m.phone,
          channel: termiiConfigured ? 'SMS_AND_IN_APP' : 'IN_APP',
          trackingShareToken: shareToken,
          trackingExpiresAt: m.canTrackEmergencies ? expiresAt : null,
          messageBody: `RapidAmbulance alert: ${req.dbUser!.fullName} submitted emergency ${em.referenceCode} (${em.category}). Status: ${em.status}.`,
          deliveryStatus: termiiConfigured ? 'QUEUED_TERMII' : 'IN_APP_RECORDED_SMS_NOT_CONFIGURED',
        })
        .returning();
      createdNotifs.push(notif);
    }

    broadcastEvent('family:emergency_notified', { emergencyRef: em.referenceCode, count: createdNotifs.length }, `emergency:${em.referenceCode}`);
    res.json({ notified: createdNotifs.length, termiiConfigured, notifications: createdNotifs });
  });

  // ==================== 3. LOW-NETWORK EMERGENCY CHANNELS ====================
  app.get('/api/v1/emergency-channels/status', (_req: Request, res: Response) => {
    res.json({
      channels: {
        mobileWebSos: { status: 'ACTIVE', description: 'Lightweight web SOS with GPS or manual landmark entry.' },
        smsIntake: {
          status: process.env['TERMII_API_KEY']?.trim() ? 'CONFIGURED' : 'EXTERNAL_NOT_CONFIGURED',
          formatExample: 'SOS Lekki Phase 1 Gate | Road accident | 08030001234',
          note: 'SMS text locations are always flagged as APPROXIMATE_TEXT until verified with caller.',
        },
        ussdIntake: {
          status: process.env['USSD_WEBHOOK_SECRET']?.trim() ? 'READY_FOR_AGGREGATOR' : 'PENDING_TELECOM_PARTNERSHIP',
          sampleCode: '*347*112# (Placeholder — pending NCC/aggregator activation)',
        },
        whatsappIntake: {
          status: process.env['WHATSAPP_API_TOKEN']?.trim() ? 'CONFIGURED' : 'EXTERNAL_NOT_CONFIGURED',
          note: 'Structured intake with immediate human dispatcher handover.',
        },
        voiceFallback: {
          status: 'ACTIVE',
          nationalEmergencyLine: '112',
          note: 'RapidAmbulance complements Nigeria’s 112 national emergency number.',
        },
      },
    });
  });

  app.post('/api/v1/emergency-channels/sms/webhook', async (req: Request, res: Response) => {
    try {
      const secret = process.env['TERMII_WEBHOOK_SECRET']?.trim();
      const rawBody = JSON.stringify(req.body ?? {});
      const sigHeader = String(req.headers['x-termii-signature'] ?? req.headers['x-webhook-signature'] ?? '');
      const sigVerified = secret ? verifyHmacSignature(rawBody, sigHeader, secret) : false;

      if (secret && !sigVerified) {
        res.status(401).json({ error: 'Invalid SMS webhook signature' });
        return;
      }

      const schema = z.object({
        messageId: z.string().min(1).max(120).optional(),
        from: z.string().min(6).max(30),
        text: z.string().min(3).max(500),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid SMS webhook payload' });
        return;
      }

      const idempotencyKey = `sms:${parsed.data.messageId || crypto.createHash('sha256').update(`${parsed.data.from}:${parsed.data.text}`).digest('hex').slice(0, 24)}`;
      const existing = await db
        .select()
        .from(emergencyChannelLogs)
        .where(eq(emergencyChannelLogs.idempotencyKey, idempotencyKey))
        .limit(1);
      if (existing.length > 0) {
        res.json({ deduplicated: true, log: existing[0] });
        return;
      }

      const parsedSms = parseSmsSosText(parsed.data.text);
      const refCode = `RA-SMS-${Math.floor(10000 + Math.random() * 89999)}`;
      const [createdEm] = await db
        .insert(emergencyRequests)
        .values({
          referenceCode: refCode,
          callerName: 'SMS Caller (Verify Identity)',
          callerPhone: parsedSms.callback || parsed.data.from,
          category: parsedSms.category || 'Other or unknown emergency',
          priority: 'HIGH',
          addressText: parsedSms.location || parsed.data.text.slice(0, 180),
          landmark: 'SMS Intake — approximate text location',
          description: `Raw SMS intake: ${parsed.data.text}`,
          lat: 6.4541,
          lng: 3.4284,
          status: parsedSms.valid ? 'NEW_REQUEST' : 'ESCALATED',
          escalatedReason: parsedSms.valid ? '' : 'Incomplete SMS SOS format — requires dispatcher callback',
          guestTrackingToken: crypto.randomBytes(16).toString('hex'),
        })
        .returning();

      const [log] = await db
        .insert(emergencyChannelLogs)
        .values({
          idempotencyKey,
          channel: 'SMS',
          senderContact: parsed.data.from,
          rawPayload: parsed.data.text,
          parsedLocation: parsedSms.location,
          parsedCategory: parsedSms.category,
          parsedCallback: parsedSms.callback || parsed.data.from,
          locationPrecision: 'APPROXIMATE_TEXT',
          signatureVerified: sigVerified,
          gatewayStatus: secret ? 'VERIFIED_RECEIVED' : 'RECEIVED_UNCONFIGURED_SECRET',
          linkedEmergencyId: createdEm.id,
          notes: parsedSms.valid
            ? 'Queued for dispatcher acknowledgement. Location NOT verified GPS.'
            : 'Incomplete format escalated for immediate dispatcher callback.',
        })
        .returning();

      broadcastEvent('emergency.created', { emergency: createdEm, channel: 'SMS' });
      res.status(201).json({
        acknowledged: true,
        referenceCode: createdEm.referenceCode,
        locationPrecision: 'APPROXIMATE_TEXT',
        log,
      });
    } catch (error) {
      console.error('SMS intake error:', error);
      res.status(500).json({ error: 'SMS intake processing failed' });
    }
  });

  app.post('/api/v1/emergency-channels/ussd', async (req: Request, res: Response) => {
    try {
      const secret = process.env['USSD_WEBHOOK_SECRET']?.trim();
      const rawBody = JSON.stringify(req.body ?? {});
      const sigHeader = String(req.headers['x-ussd-signature'] ?? '');
      if (secret && !verifyHmacSignature(rawBody, sigHeader, secret)) {
        res.status(401).json({ error: 'Invalid USSD webhook signature' });
        return;
      }

      const schema = z.object({
        sessionId: z.string().min(2).max(120),
        phoneNumber: z.string().min(6).max(30),
        serviceCode: z.string().max(40).optional().default('*347*112#'),
        text: z.string().max(300).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid USSD payload' });
        return;
      }

      const parts = parsed.data.text ? parsed.data.text.split('*') : [];
      let responseText = '';
      let endSession = false;

      if (parts.length === 0) {
        responseText = 'CON RapidAmbulance Emergency (Also dial 112)\n1. Request Ambulance\n2. Check Status';
      } else if (parts[0] === '1' && parts.length === 1) {
        responseText = 'CON Emergency type:\n1. Road Accident\n2. Medical/Cardiac\n3. Maternity\n4. Other';
      } else if (parts[0] === '1' && parts.length === 2) {
        responseText = 'CON Reply with your nearest area/landmark:';
      } else if (parts[0] === '1' && parts.length >= 3) {
        const categoryMap: Record<string, string> = {
          '1': 'Road accident',
          '2': 'Cardiac emergency',
          '3': 'Maternity emergency',
          '4': 'Other or unknown emergency',
        };
        const cat = categoryMap[parts[1]] || 'Other or unknown emergency';
        const loc = parts.slice(2).join(' ').slice(0, 140);
        const refCode = `RA-USSD-${Math.floor(10000 + Math.random() * 89999)}`;
        const [em] = await db
          .insert(emergencyRequests)
          .values({
            referenceCode: refCode,
            callerName: 'USSD Caller',
            callerPhone: parsed.data.phoneNumber,
            category: cat,
            priority: 'HIGH',
            addressText: loc,
            landmark: 'USSD approximate text location',
            lat: 6.4541,
            lng: 3.4284,
            status: 'NEW_REQUEST',
            guestTrackingToken: crypto.randomBytes(16).toString('hex'),
          })
          .returning();

        await db
          .insert(ussdSessions)
          .values({
            sessionId: parsed.data.sessionId,
            phoneNumber: parsed.data.phoneNumber,
            serviceCode: parsed.data.serviceCode,
            currentStep: 'SUBMITTED',
            dataJson: { category: cat, location: loc },
            status: 'COMPLETED',
            linkedEmergencyId: em.id,
          })
          .onConflictDoNothing();

        broadcastEvent('emergency.created', { emergency: em, channel: 'USSD' });
        responseText = `END Request ${refCode} received by RapidAmbulance server. A dispatcher will call ${parsed.data.phoneNumber}. If urgent, also call 112.`;
        endSession = true;
      } else {
        responseText = 'END Pending telecom aggregator activation. Call 112 for immediate emergency assistance.';
        endSession = true;
      }

      res.json({
        activationStatus: secret ? 'ACTIVE' : 'PENDING_TELECOM_PARTNERSHIP',
        endSession,
        message: responseText,
      });
    } catch (error) {
      console.error('USSD intake error:', error);
      res.status(500).json({ error: 'USSD session failed' });
    }
  });

  app.post('/api/v1/emergency-channels/whatsapp/webhook', async (req: Request, res: Response) => {
    const tokenConfigured = Boolean(process.env['WHATSAPP_API_TOKEN']?.trim());
    const schema = z.object({
      from: z.string().min(6).max(30),
      body: z.string().min(2).max(600),
      messageId: z.string().max(120).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid WhatsApp webhook payload' });
      return;
    }
    const idempotencyKey = `wa:${parsed.data.messageId || crypto.createHash('sha256').update(`${parsed.data.from}:${parsed.data.body}`).digest('hex').slice(0, 24)}`;
    const [log] = await db
      .insert(emergencyChannelLogs)
      .values({
        idempotencyKey,
        channel: 'WHATSAPP',
        senderContact: parsed.data.from,
        rawPayload: parsed.data.body,
        gatewayStatus: tokenConfigured ? 'RECEIVED_FOR_HANDOVER' : 'EXTERNAL_NOT_CONFIGURED',
        notes: 'Logged for human dispatcher review.',
      })
      .onConflictDoNothing()
      .returning();

    res.status(tokenConfigured ? 200 : 202).json({
      accepted: true,
      gatewayConfigured: tokenConfigured,
      status: tokenConfigured ? 'HANDED_TO_DISPATCH' : 'EXTERNAL_NOT_CONFIGURED',
      log: log ?? null,
    });
  });

  app.get(
    '/api/v1/emergency-channels/logs',
    authenticateUser,
    requireActiveSession,
    requireRole('DISPATCHER', 'DISPATCH_SUPERVISOR', 'OPERATIONS_MANAGER', 'SUPER_ADMIN'),
    async (_req: AuthRequest, res: Response) => {
      const logs = await db
        .select()
        .from(emergencyChannelLogs)
        .orderBy(desc(emergencyChannelLogs.createdAt))
        .limit(50);
      res.json({ logs });
    },
  );

  // ==================== 4. RAPIDCARE MEMBERSHIP ====================
  app.get('/api/v1/memberships/plans', async (_req: Request, res: Response) => {
    await ensureDefaultPlansSeeded();
    const plans = await db.select().from(membershipPlans).where(eq(membershipPlans.isActive, true));
    res.json({
      plans,
      policyNotice:
        'Emergency assistance is never withheld for non-members. Membership never overrides clinical urgency priority.',
    });
  });

  app.get('/api/v1/memberships/me', authenticateUser, requireActiveSession, async (req: AuthRequest, res: Response) => {
    const userMemberships = await db
      .select()
      .from(memberships)
      .where(eq(memberships.userId, req.dbUser!.id))
      .orderBy(desc(memberships.createdAt));

    const plans = await db.select().from(membershipPlans);
    const planMap = new Map(plans.map((p) => [p.id, p]));

    const enriched = await Promise.all(
      userMemberships.map(async (m) => {
        const bens = await db
          .select()
          .from(membershipBeneficiaries)
          .where(eq(membershipBeneficiaries.membershipId, m.id));
        return { ...m, plan: planMap.get(m.planId) ?? null, beneficiaries: bens };
      }),
    );

    res.json({ memberships: enriched });
  });

  app.post('/api/v1/memberships/enroll', authenticateUser, requireActiveSession, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      planId: z.string().uuid(),
      sponsorName: z.string().max(120).optional().default('Self-funded'),
      autoDebitAuthorized: z.boolean().optional().default(false),
      beneficiaries: z
        .array(z.object({ fullName: z.string().min(2), relationship: z.string().default('SELF') }))
        .max(10)
        .optional()
        .default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid enrollment payload' });
      return;
    }
    const [plan] = await db.select().from(membershipPlans).where(eq(membershipPlans.id, parsed.data.planId)).limit(1);
    if (!plan || !plan.isActive) {
      res.status(404).json({ error: 'Membership plan not found' });
      return;
    }
    const expiresAt = new Date(
      Date.now() + (plan.billingCycle === 'MONTHLY' ? 30 : plan.billingCycle === 'EVENT' ? 7 : 365) * 86400000,
    );
    const paymentRef = `RC-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const [created] = await db
      .insert(memberships)
      .values({
        planId: plan.id,
        userId: req.dbUser!.id,
        sponsorName: parsed.data.sponsorName,
        status: 'PENDING_PAYMENT', // Never auto-mark PAID without verified Monnify webhook
        autoDebitAuthorized: parsed.data.autoDebitAuthorized,
        expiresAt,
        paymentReference: paymentRef,
      })
      .returning();

    for (const b of parsed.data.beneficiaries.slice(0, plan.maxBeneficiaries)) {
      await db.insert(membershipBeneficiaries).values({
        membershipId: created.id,
        fullName: b.fullName,
        relationship: b.relationship,
      });
    }

    res.status(201).json({
      membership: created,
      monnifyConfigured: Boolean(process.env['MONNIFY_API_KEY']?.trim()),
      paymentNotice: process.env['MONNIFY_API_KEY']?.trim()
        ? 'Complete payment via Monnify to activate membership.'
        : 'Enrollment recorded as PENDING_PAYMENT (Monnify live payment credentials not yet configured).',
    });
  });

  // ==================== 6 & 7. HOSPITAL READINESS HISTORY & DIGITAL HANDOVER ====================
  app.get('/api/v1/hospitals/readiness', async (_req: Request, res: Response) => {
    const all = await db.select().from(hospitals).orderBy(hospitals.name);
    const now = Date.now();
    const mapped = all.map((h) => {
      const ageMinutes = Math.round((now - new Date(h.capacityUpdatedAt).getTime()) / 60000);
      const isStale = ageMinutes > 240; // >4 hours without refresh
      return {
        ...h,
        capacityAgeMinutes: ageMinutes,
        isCapacityStale: isStale,
        effectiveIcuStatus: isStale ? 'STALE' : h.icuStatus,
        effectiveGeneralStatus: isStale ? 'STALE' : h.generalStatus,
        effectiveMaternityStatus: isStale ? 'STALE' : h.maternityStatus,
        effectiveNeonatalStatus: isStale ? 'STALE' : h.neonatalStatus,
      };
    });
    res.json({ hospitals: mapped });
  });

  app.get(
    '/api/v1/hospitals/:id/capacity-history',
    authenticateUser,
    requireActiveSession,
    async (req: AuthRequest, res: Response) => {
      const role = req.activeRole ?? '';
      const allowedGlobal = ['SUPER_ADMIN', 'DISPATCHER', 'DISPATCH_SUPERVISOR', 'OPERATIONS_MANAGER'].includes(role);
      if (!allowedGlobal && !(req.activeOrganisationType === 'HOSPITAL' && req.activeOrganisationId === req.params.id)) {
        res.status(403).json({ error: 'Forbidden: Cannot inspect another hospital’s capacity history.' });
        return;
      }
      const history = await db
        .select()
        .from(hospitalCapacityHistory)
        .where(eq(hospitalCapacityHistory.hospitalId, req.params.id))
        .orderBy(desc(hospitalCapacityHistory.createdAt))
        .limit(40);
      res.json({ history });
    },
  );

  app.get(
    '/api/v1/handovers',
    authenticateUser,
    requireActiveSession,
    async (req: AuthRequest, res: Response) => {
      const role = req.activeRole ?? '';
      if (['SUPER_ADMIN', 'DISPATCHER', 'DISPATCH_SUPERVISOR', 'OPERATIONS_MANAGER'].includes(role)) {
        const list = await db.select().from(patientHandovers).orderBy(desc(patientHandovers.createdAt)).limit(50);
        res.json({ handovers: list });
        return;
      }
      if (req.activeOrganisationType === 'HOSPITAL' && req.activeOrganisationId) {
        const list = await db
          .select()
          .from(patientHandovers)
          .where(eq(patientHandovers.hospitalId, req.activeOrganisationId))
          .orderBy(desc(patientHandovers.createdAt))
          .limit(50);
        res.json({ handovers: list });
        return;
      }
      const list = await db
        .select()
        .from(patientHandovers)
        .where(eq(patientHandovers.preparedByUserId, req.dbUser!.id))
        .orderBy(desc(patientHandovers.createdAt))
        .limit(30);
      res.json({ handovers: list });
    },
  );

  app.post(
    '/api/v1/handovers',
    authenticateUser,
    requireActiveSession,
    requireRole(
      'AMBULANCE_PROVIDER_OWNER',
      'PROVIDER_MANAGER',
      'PROVIDER_STAFF',
      'FLEET_DRIVER',
      'AMBULANCE_CREW',
      'DISPATCHER',
      'DISPATCH_SUPERVISOR',
      'OPERATIONS_MANAGER',
      'SUPER_ADMIN',
    ),
    async (req: AuthRequest, res: Response) => {
      const schema = z.object({
        emergencyId: z.string().uuid(),
        hospitalId: z.string().uuid(),
        ambulanceId: z.string().uuid().optional().nullable(),
        rapidIdCode: z.string().max(40).optional().default(''),
        patientLabel: z.string().min(2).max(120).default('Unidentified Patient'),
        emergencyCategory: z.string().min(2).max(120),
        presentingConcerns: z.string().min(3).max(1200),
        observationsJson: z.record(z.string(), z.unknown()).optional().default({}),
        careProvided: z.string().max(1200).optional().default(''),
        allergiesAndHistory: z.string().max(800).optional().default(''),
        specialReceivingNeeds: z.string().max(600).optional().default(''),
        etaMinutes: z.number().int().min(1).max(300).optional().nullable(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid pre-arrival handover payload', details: parsed.error.flatten() });
        return;
      }
      const [created] = await db
        .insert(patientHandovers)
        .values({
          emergencyId: parsed.data.emergencyId,
          hospitalId: parsed.data.hospitalId,
          ambulanceId: parsed.data.ambulanceId ?? null,
          rapidIdCode: parsed.data.rapidIdCode,
          patientLabel: parsed.data.patientLabel,
          emergencyCategory: parsed.data.emergencyCategory,
          presentingConcerns: parsed.data.presentingConcerns,
          observationsJson: parsed.data.observationsJson,
          careProvided: parsed.data.careProvided,
          allergiesAndHistory: parsed.data.allergiesAndHistory,
          specialReceivingNeeds: parsed.data.specialReceivingNeeds,
          etaMinutes: parsed.data.etaMinutes ?? null,
          preparedByUserId: req.dbUser!.id,
          preparedByName: req.dbUser!.fullName,
        })
        .returning();

      broadcastEvent('hospital.handover_created', { handover: created });
      await recordSecurityAudit(
        {
          userId: req.dbUser!.id,
          actorEmail: req.dbUser!.email,
          actorRole: req.activeRole ?? req.dbUser!.role,
          action: 'PATIENT_HANDOVER_CREATED',
          targetEntity: 'PatientHandover',
          targetId: created.id,
          result: 'SUCCESS',
        },
        req,
      );
      res.status(201).json({ handover: created });
    },
  );

  app.patch(
    '/api/v1/handovers/:id/status',
    authenticateUser,
    requireActiveSession,
    requireRole('HOSPITAL_ADMIN', 'HOSPITAL_STAFF', 'SUPER_ADMIN'),
    async (req: AuthRequest, res: Response) => {
      const schema = z.object({
        status: z.enum(['ACKNOWLEDGED', 'INFO_REQUESTED', 'COMPLETED']),
        hospitalResponseNote: z.string().max(600).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid handover status update' });
        return;
      }
      const [existing] = await db
        .select()
        .from(patientHandovers)
        .where(eq(patientHandovers.id, req.params.id))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Handover not found' });
        return;
      }
      if (req.activeRole !== 'SUPER_ADMIN' && existing.hospitalId !== req.activeOrganisationId) {
        res.status(403).json({ error: 'Forbidden: Handover belongs to another hospital.' });
        return;
      }
      const [updated] = await db
        .update(patientHandovers)
        .set({
          status: parsed.data.status,
          hospitalResponseNote: parsed.data.hospitalResponseNote,
          acknowledgedByName: req.dbUser!.fullName,
          acknowledgedAt: existing.acknowledgedAt ?? new Date(),
          completedAt: parsed.data.status === 'COMPLETED' ? new Date() : existing.completedAt,
          updatedAt: new Date(),
        })
        .where(eq(patientHandovers.id, existing.id))
        .returning();
      broadcastEvent('hospital.handover_updated', { handover: updated });
      res.json({ handover: updated });
    },
  );

  // ==================== 13 & 14. RAPIDFLEET OS READINESS, INSPECTIONS, FUEL, EXPENSES ====================
  app.get(
    '/api/v1/fleet/readiness',
    authenticateUser,
    requireActiveSession,
    requireRole('FLEET_MANAGER', 'OPERATIONS_MANAGER', 'DISPATCHER', 'DISPATCH_SUPERVISOR', 'AMBULANCE_PROVIDER_OWNER', 'PROVIDER_MANAGER', 'SUPER_ADMIN'),
    async (req: AuthRequest, res: Response) => {
      const role = req.activeRole ?? '';
      let fleetUnits = await db.select().from(ambulances);
      if (['AMBULANCE_PROVIDER_OWNER', 'PROVIDER_MANAGER'].includes(role) && req.activeOrganisationId) {
        fleetUnits = fleetUnits.filter((a) => a.providerId === req.activeOrganisationId);
      } else if (role === 'FLEET_MANAGER') {
        fleetUnits = fleetUnits.filter((a) => a.ownershipType === 'COMPANY_OWNED');
      }

      const allCrew = await db.select().from(crewMembers);
      const inspections = await db.select().from(vehicleInspections).orderBy(desc(vehicleInspections.createdAt));

      const results = fleetUnits.map((amb) => {
        const crewForAmb = allCrew.filter((c) => c.ambulanceId === amb.id);
        const latestInsp = inspections.find((i) => i.ambulanceId === amb.id);
        const evalRes = computeReadinessForAmbulance(amb, crewForAmb, latestInsp);
        return {
          ambulanceId: amb.id,
          unitCode: amb.unitCode,
          category: amb.category,
          ownershipType: amb.ownershipType,
          status: amb.status,
          roadworthyUntil: amb.roadworthyUntil,
          insuranceUntil: amb.insuranceUntil,
          fuelLevelPct: amb.fuelLevelPct,
          equipmentChecklistOk: amb.equipmentChecklistOk,
          connectivityStatus: amb.connectivityStatus,
          latestInspection: latestInsp ?? null,
          ...evalRes,
        };
      });

      res.json({
        vehicles: results,
        summary: {
          total: results.length,
          dispatchable: results.filter((r) => r.dispatchable).length,
          blocked: results.filter((r) => !r.dispatchable).length,
          avgScore: results.length ? Math.round(results.reduce((a, b) => a + b.readinessScore, 0) / results.length) : 0,
        },
      });
    },
  );

  app.post(
    '/api/v1/fleet/inspections',
    authenticateUser,
    requireActiveSession,
    requireRole('FLEET_MANAGER', 'AMBULANCE_PROVIDER_OWNER', 'PROVIDER_MANAGER', 'OPERATIONS_MANAGER', 'SUPER_ADMIN'),
    async (req: AuthRequest, res: Response) => {
      const schema = z.object({
        ambulanceId: z.string().uuid(),
        roadworthyOk: z.boolean(),
        insuranceOk: z.boolean(),
        medicalEquipmentOk: z.boolean(),
        oxygenLevelOk: z.boolean(),
        commsOk: z.boolean(),
        deficienciesNote: z.string().max(500).optional().default(''),
        nextInspectionDue: z.string().max(40).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid inspection payload' });
        return;
      }
      const [amb] = await db.select().from(ambulances).where(eq(ambulances.id, parsed.data.ambulanceId)).limit(1);
      if (!amb) {
        res.status(404).json({ error: 'Ambulance not found' });
        return;
      }
      if (['AMBULANCE_PROVIDER_OWNER', 'PROVIDER_MANAGER'].includes(req.activeRole ?? '') && amb.providerId !== req.activeOrganisationId) {
        res.status(403).json({ error: 'Forbidden: Vehicle belongs to another provider.' });
        return;
      }
      const mandatoryPass = parsed.data.roadworthyOk && parsed.data.insuranceOk && parsed.data.medicalEquipmentOk;
      const allPass = mandatoryPass && parsed.data.oxygenLevelOk && parsed.data.commsOk;
      const overallResult = allPass ? 'PASS' : mandatoryPass ? 'CONDITIONAL' : 'FAIL';

      const [created] = await db
        .insert(vehicleInspections)
        .values({
          ambulanceId: amb.id,
          inspectorName: req.dbUser!.fullName,
          inspectorRole: req.activeRole ?? req.dbUser!.role,
          overallResult,
          roadworthyOk: parsed.data.roadworthyOk,
          insuranceOk: parsed.data.insuranceOk,
          medicalEquipmentOk: parsed.data.medicalEquipmentOk,
          oxygenLevelOk: parsed.data.oxygenLevelOk,
          commsOk: parsed.data.commsOk,
          deficienciesNote: parsed.data.deficienciesNote,
          nextInspectionDue: parsed.data.nextInspectionDue,
        })
        .returning();

      await db
        .update(ambulances)
        .set({
          equipmentChecklistOk: parsed.data.medicalEquipmentOk,
          ...(overallResult === 'FAIL' ? { status: 'MAINTENANCE' } : {}),
        })
        .where(eq(ambulances.id, amb.id));

      if (overallResult === 'FAIL') {
        broadcastEvent('fleet.compliance_alert', { unitCode: amb.unitCode, result: 'FAIL', reason: parsed.data.deficienciesNote });
      }
      res.status(201).json({ inspection: created });
    },
  );

  app.post(
    '/api/v1/fleet/fuel',
    authenticateUser,
    requireActiveSession,
    requireRole('FLEET_MANAGER', 'FLEET_DRIVER', 'AMBULANCE_PROVIDER_OWNER', 'PROVIDER_MANAGER', 'SUPER_ADMIN'),
    async (req: AuthRequest, res: Response) => {
      const schema = z.object({
        ambulanceId: z.string().uuid(),
        litres: z.number().positive().max(500),
        costNgn: z.number().positive().max(5000000),
        odometerKm: z.number().int().min(0).default(0),
        stationName: z.string().max(120).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid fuel record' });
        return;
      }
      const [created] = await db
        .insert(fleetFuelRecords)
        .values({
          ambulanceId: parsed.data.ambulanceId,
          litres: parsed.data.litres,
          costNgn: parsed.data.costNgn.toFixed(2),
          odometerKm: parsed.data.odometerKm,
          stationName: parsed.data.stationName,
          recordedBy: req.dbUser!.fullName,
        })
        .returning();
      res.status(201).json({ record: created });
    },
  );

  app.post(
    '/api/v1/fleet/expenses',
    authenticateUser,
    requireActiveSession,
    requireRole('FLEET_MANAGER', 'AMBULANCE_PROVIDER_OWNER', 'PROVIDER_MANAGER', 'SUPER_ADMIN'),
    async (req: AuthRequest, res: Response) => {
      const schema = z.object({
        ambulanceId: z.string().uuid(),
        category: z.enum(['REPAIR', 'SERVICE', 'INSURANCE', 'TYRES', 'EQUIPMENT', 'LICENCE', 'OTHER']),
        description: z.string().min(3).max(300),
        amountNgn: z.number().positive().max(50000000),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid expense record' });
        return;
      }
      const [created] = await db
        .insert(fleetExpenses)
        .values({
          ambulanceId: parsed.data.ambulanceId,
          category: parsed.data.category,
          description: parsed.data.description,
          amountNgn: parsed.data.amountNgn.toFixed(2),
          recordedBy: req.dbUser!.fullName,
        })
        .returning();
      res.status(201).json({ expense: created });
    },
  );

  app.get(
    '/api/v1/fleet/analytics',
    authenticateUser,
    requireActiveSession,
    requireRole('FLEET_MANAGER', 'OPERATIONS_MANAGER', 'SUPER_ADMIN'),
    async (_req: AuthRequest, res: Response) => {
      const ownedUnits = await db.select().from(ambulances).where(eq(ambulances.ownershipType, 'COMPANY_OWNED'));
      const fuel = await db.select().from(fleetFuelRecords).orderBy(desc(fleetFuelRecords.recordedAt)).limit(50);
      const expenses = await db.select().from(fleetExpenses).orderBy(desc(fleetExpenses.recordedAt)).limit(50);
      const maintenance = await db.select().from(fleetMaintenanceLogs).orderBy(desc(fleetMaintenanceLogs.performedAt)).limit(50);
      const totalFuelNgn = fuel.reduce((acc, f) => acc + Number(f.costNgn || 0), 0);
      const totalExpenseNgn = expenses.reduce((acc, e) => acc + Number(e.amountNgn || 0), 0);
      const totalMaintNgn = maintenance.reduce((acc, m) => acc + Number(m.costNgn || 0), 0);
      res.json({
        summary: {
          totalOwned: ownedUnits.length,
          available: ownedUnits.filter((a) => a.status === 'AVAILABLE').length,
          inService: ownedUnits.filter((a) => ['EN_ROUTE', 'ON_SCENE', 'ASSIGNED', 'TRANSPORTING'].includes(a.status)).length,
          maintenance: ownedUnits.filter((a) => a.status === 'MAINTENANCE').length,
          totalFuelNgn,
          totalExpenseNgn,
          totalMaintNgn,
        },
        fuelRecords: fuel,
        expenses,
      });
    },
  );

  app.post(
    '/api/v1/fleet/vehicles/:id/compliance-action',
    authenticateUser,
    requireActiveSession,
    requireRole('FLEET_MANAGER', 'OPERATIONS_MANAGER', 'SUPER_ADMIN'),
    async (req: AuthRequest, res: Response) => {
      const schema = z.object({
        action: z.enum(['SUSPEND', 'REINSTATE']),
        reason: z.string().min(5).max(300),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Action and reason required' });
        return;
      }
      const nextStatus = parsed.data.action === 'SUSPEND' ? 'SUSPENDED' : 'AVAILABLE';
      const [updated] = await db
        .update(ambulances)
        .set({ status: nextStatus })
        .where(eq(ambulances.id, req.params.id))
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Ambulance not found' });
        return;
      }
      await recordSecurityAudit(
        {
          userId: req.dbUser!.id,
          actorEmail: req.dbUser!.email,
          actorRole: req.activeRole ?? req.dbUser!.role,
          action: parsed.data.action === 'SUSPEND' ? 'VEHICLE_SUSPENDED' : 'VEHICLE_REINSTATED',
          targetEntity: 'Ambulance',
          targetId: updated.id,
          result: 'SUCCESS',
          details: { reason: parsed.data.reason },
        },
        req,
      );
      res.json({ ambulance: updated });
    },
  );

  // ==================== 15. HEALTH INSURANCE & HMO INTEGRATION ====================
  app.get('/api/v1/insurance/providers', authenticateUser, requireActiveSession, async (_req: AuthRequest, res: Response) => {
    await ensureDefaultPlansSeeded();
    const list = await db.select().from(insuranceProviders).orderBy(insuranceProviders.name);
    res.json({ providers: list });
  });

  app.post(
    '/api/v1/insurance/providers',
    authenticateUser,
    requireActiveSession,
    requireRole('SUPER_ADMIN'),
    async (req: AuthRequest, res: Response) => {
      const schema = z.object({
        name: z.string().min(2).max(160),
        nhiaCode: z.string().max(40).optional().default(''),
        adapterKey: z.string().max(60).optional().default('MANUAL_VERIFICATION'),
        contactEmail: z.string().email().optional().or(z.literal('')),
        contactPhone: z.string().max(30).optional().default(''),
        coverageSummary: z.string().max(400).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid HMO details' });
        return;
      }
      const [created] = await db
        .insert(insuranceProviders)
        .values({ ...parsed.data, contactEmail: parsed.data.contactEmail ?? '' })
        .returning();
      res.status(201).json({ provider: created });
    },
  );

  app.post('/api/v1/insurance/eligibility', authenticateUser, requireActiveSession, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      providerId: z.string().uuid(),
      memberNumber: z.string().min(3).max(60),
      patientName: z.string().min(2).max(120),
      requestedCategory: z.string().min(2).max(80),
      notes: z.string().max(300).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid eligibility request' });
      return;
    }
    const [hmo] = await db
      .select()
      .from(insuranceProviders)
      .where(eq(insuranceProviders.id, parsed.data.providerId))
      .limit(1);
    if (!hmo) {
      res.status(404).json({ error: 'Insurance provider not found' });
      return;
    }
    const [check] = await db
      .insert(insuranceEligibilityChecks)
      .values({
        providerId: hmo.id,
        memberNumber: parsed.data.memberNumber,
        patientName: parsed.data.patientName,
        requestedCategory: parsed.data.requestedCategory,
        status: hmo.status === 'ACTIVE' ? 'PENDING_HMO_API' : 'MANUAL_VERIFICATION_REQUIRED',
        corporateId: req.activeOrganisationType === 'CORPORATE' ? req.activeOrganisationId ?? null : null,
        notes: parsed.data.notes || 'Recorded without delaying emergency dispatch.',
        checkedBy: req.dbUser!.fullName,
      })
      .returning();
    res.status(201).json({
      check,
      dispatchWarning: 'Never delay urgent emergency ambulance dispatch pending HMO verification.',
    });
  });

  app.get('/api/v1/insurance/claims', authenticateUser, requireActiveSession, async (req: AuthRequest, res: Response) => {
    const role = req.activeRole ?? '';
    if (['SUPER_ADMIN', 'OPERATIONS_MANAGER', 'DISPATCH_SUPERVISOR'].includes(role)) {
      const claims = await db.select().from(insuranceClaims).orderBy(desc(insuranceClaims.createdAt)).limit(50);
      const auths = await db.select().from(insuranceAuthorisations).orderBy(desc(insuranceAuthorisations.createdAt)).limit(50);
      res.json({ claims, authorisations: auths });
      return;
    }
    if (req.activeOrganisationType === 'CORPORATE' && req.activeOrganisationId) {
      const claims = await db
        .select()
        .from(insuranceClaims)
        .where(eq(insuranceClaims.corporateId, req.activeOrganisationId))
        .orderBy(desc(insuranceClaims.createdAt));
      res.json({ claims, authorisations: [] });
      return;
    }
    res.json({ claims: [], authorisations: [] });
  });

  app.post(
    '/api/v1/insurance/authorisations',
    authenticateUser,
    requireActiveSession,
    requireRole('SUPER_ADMIN', 'CORPORATE_ADMIN', 'DISPATCHER', 'DISPATCH_SUPERVISOR', 'HOSPITAL_ADMIN'),
    async (req: AuthRequest, res: Response) => {
      const schema = z.object({
        providerId: z.string().uuid(),
        emergencyId: z.string().uuid().optional().nullable(),
        memberNumber: z.string().min(3).max(60),
        authorisationCode: z.string().min(2).max(60),
        approvedLimitNgn: z.number().min(0).default(0),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid authorisation payload' });
        return;
      }
      const [created] = await db
        .insert(insuranceAuthorisations)
        .values({
          providerId: parsed.data.providerId,
          emergencyId: parsed.data.emergencyId ?? null,
          memberNumber: parsed.data.memberNumber,
          authorisationCode: parsed.data.authorisationCode,
          approvedLimitNgn: parsed.data.approvedLimitNgn.toFixed(2),
          status: 'PENDING',
        })
        .returning();
      res.status(201).json({ authorisation: created });
    },
  );

  // ==================== 18 & 20. AIR/WATER RESCUE & PARTNER NETWORK ====================
  app.get('/api/v1/partners', authenticateUser, requireActiveSession, async (req: AuthRequest, res: Response) => {
    const typeFilter = typeof req.query.type === 'string' ? req.query.type.toUpperCase() : '';
    const rows = await db.select().from(partnerOrganisations).orderBy(desc(partnerOrganisations.createdAt));
    const filtered = typeFilter ? rows.filter((r) => r.partnerType === typeFilter) : rows;
    res.json({ partners: filtered });
  });

  app.post('/api/v1/partners', optionalAuth, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      name: z.string().min(2).max(160),
      partnerType: z.enum([
        'AIR_AMBULANCE',
        'BOAT_AMBULANCE',
        'WATER_RESCUE',
        'HOSPITAL',
        'PROVIDER',
        'BLOOD_BANK',
        'OXYGEN_SUPPLIER',
        'MEDICAL_VENDOR',
        'HMO',
        'CORPORATE',
        'EVENT_ORGANISER',
      ]),
      territory: z.string().min(2).max(100).default('Lagos'),
      contactPerson: z.string().min(2).max(120),
      phone: z.string().min(6).max(30),
      email: z.string().email(),
      licenceRef: z.string().max(100).optional().default(''),
      fleetOrAssetSummary: z.string().max(400).optional().default(''),
      serviceLimitations: z.string().max(400).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid partner onboarding details', details: parsed.error.flatten() });
      return;
    }
    // Always enters PENDING_REVIEW & operationalActive=false until regulatory & admin approval
    const [created] = await db
      .insert(partnerOrganisations)
      .values({ ...parsed.data, approvalStatus: 'PENDING_REVIEW', operationalActive: false })
      .returning();
    res.status(201).json({ partner: created });
  });

  app.patch(
    '/api/v1/partners/:id/status',
    authenticateUser,
    requireActiveSession,
    requireRole('SUPER_ADMIN'),
    async (req: AuthRequest, res: Response) => {
      const schema = z.object({
        approvalStatus: z.enum(['PENDING_REVIEW', 'APPROVED', 'SUSPENDED', 'REJECTED']),
        operationalActive: z.boolean().optional(),
        agreementValidUntil: z.string().max(40).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid status update' });
        return;
      }
      const [updated] = await db
        .update(partnerOrganisations)
        .set({
          approvalStatus: parsed.data.approvalStatus,
          operationalActive:
            parsed.data.approvalStatus === 'APPROVED' ? Boolean(parsed.data.operationalActive ?? true) : false,
          ...(parsed.data.agreementValidUntil !== undefined ? { agreementValidUntil: parsed.data.agreementValidUntil } : {}),
          updatedAt: new Date(),
        })
        .where(eq(partnerOrganisations.id, req.params.id))
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Partner not found' });
        return;
      }
      await recordSecurityAudit(
        {
          userId: req.dbUser!.id,
          actorEmail: req.dbUser!.email,
          actorRole: 'SUPER_ADMIN',
          action: 'PARTNER_STATUS_UPDATED',
          targetEntity: 'PartnerOrganisation',
          targetId: updated.id,
          result: 'SUCCESS',
          details: { approvalStatus: updated.approvalStatus },
        },
        req,
      );
      res.json({ partner: updated });
    },
  );

  // ==================== 16. PUBLIC EMERGENCY RESPONSE TRANSPARENCY DASHBOARD ====================
  app.get('/api/v1/public/transparency', async (_req: Request, res: Response) => {
    try {
      const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000);
      const allEm = await db.select().from(emergencyRequests).where(gte(emergencyRequests.createdAt, thirtyDaysAgo));
      const allAmbs = await db.select().from(ambulances);
      const allProvs = await db.select().from(providers).where(eq(providers.verificationStatus, 'APPROVED'));
      const allHosps = await db.select().from(hospitals).where(eq(hospitals.verificationStatus, 'VERIFIED'));

      const assignedCount = allEm.filter((e) => Boolean(e.assignedAmbulanceId)).length;
      const completedCount = allEm.filter((e) => ['COMPLETED', 'HANDED_OVER', 'CLOSED'].includes(e.status)).length;

      const byTerritory = new Map<string, number>();
      const byCategory = new Map<string, number>();
      const arrivalMinutes: number[] = [];

      for (const e of allEm) {
        byTerritory.set(e.territory || 'Lagos', (byTerritory.get(e.territory || 'Lagos') ?? 0) + 1);
        byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + 1);
        if (e.arrivedAtSceneAt) {
          const mins = Math.round((new Date(e.arrivedAtSceneAt).getTime() - new Date(e.createdAt).getTime()) / 60000);
          if (mins >= 0 && mins <= 360) arrivalMinutes.push(mins);
        }
      }

      const avgResponseMinutes = arrivalMinutes.length
        ? Math.round(arrivalMinutes.reduce((a, b) => a + b, 0) / arrivalMinutes.length)
        : null;

      res.json({
        reportingPeriod: 'Last 30 days (live PostgreSQL aggregate)',
        generatedAt: new Date().toISOString(),
        privacyGuarantee: 'No personally identifiable patient details or live patient GPS positions are published.',
        metrics: {
          totalRequests: allEm.length,
          assignedRequests: assignedCount,
          completedIncidents: completedCount,
          availableAmbulances: allAmbs.filter((a) => a.status === 'AVAILABLE').length,
          totalFleetUnits: allAmbs.length,
          verifiedProviders: allProvs.length,
          participatingHospitals: allHosps.length,
          confirmedAvgResponseMinutes: avgResponseMinutes,
          confirmedArrivalSamples: arrivalMinutes.length,
        },
        demandByTerritory: Array.from(byTerritory.entries()).map(([name, value]) => ({ name, value })),
        demandByCategory: Array.from(byCategory.entries()).map(([name, value]) => ({ name, value })),
        definitions: {
          confirmedAvgResponseMinutes: 'Mean elapsed minutes from server receipt to recorded crew arrival on scene (null when no arrival timestamps exist).',
          availableAmbulances: 'Units currently marked AVAILABLE in fleet records.',
        },
      });
    } catch (error) {
      console.error('Transparency aggregate error:', error);
      res.status(500).json({ error: 'Unable to compute transparency metrics' });
    }
  });

  // ==================== 12. RAPIDASSIST — MULTILINGUAL EMERGENCY ASSISTANT ====================
  app.post('/api/v1/rapidassist/chat', optionalAuth, async (req: AuthRequest, res: Response) => {
    try {
      const schema = z.object({
        message: z.string().min(2).max(800),
        language: z.enum(['en', 'pcm']).default('en'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Message required' });
        return;
      }

      const apiKey = process.env['GEMINI_API_KEY']?.trim();
      if (!apiKey) {
        res.status(503).json({
          error: 'RapidAssist AI is unavailable (GEMINI_API_KEY not configured). Please use SOS immediately or dial 112.',
          escalateToHuman: true,
        });
        return;
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const langLabel = parsed.data.language === 'pcm' ? 'Nigerian Pidgin' : 'English';
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction: `You are RapidAssist, a non-diagnostic emergency intake helper for RapidAmbulance Nigeria. Reply clearly in ${langLabel}. Help clarify location/landmark, emergency category, and whether human dispatcher/112 should be called immediately. NEVER diagnose patients, NEVER prescribe drugs or risky treatments, NEVER delay an emergency SOS submission.`,
        input: parsed.data.message,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: { type: 'string' },
              detectedCategory: { type: 'string' },
              urgencySignal: { type: 'string', enum: ['CRITICAL', 'HIGH', 'STANDARD'] },
              englishSummaryForResponder: { type: 'string' },
              escalateToHuman: { type: 'boolean' },
            },
            required: ['reply', 'detectedCategory', 'urgencySignal', 'englishSummaryForResponder', 'escalateToHuman'],
          },
        },
        store: false,
      });

      const rawJson = interaction.output_text?.trim() || '{}';
      const result = JSON.parse(rawJson) as {
        reply: string;
        detectedCategory: string;
        urgencySignal: string;
        englishSummaryForResponder: string;
        escalateToHuman: boolean;
      };

      await db.insert(aiInteractionLogs).values({
        userId: req.dbUser?.id ?? 'guest',
        language: parsed.data.language,
        channel: 'RAPIDASSIST_WEB',
        summary: String(result.englishSummaryForResponder ?? '').slice(0, 400),
        detectedCategory: String(result.detectedCategory ?? '').slice(0, 100),
        urgencySignal: String(result.urgencySignal ?? 'STANDARD'),
        escalatedToHuman: Boolean(result.escalateToHuman),
        modelUsed: 'gemini-4-hydrogen',
      });

      res.json({
        nonDiagnostic: true,
        language: parsed.data.language,
        ...result,
        emergencyFallbackNote: 'For life-threatening emergencies, submit SOS immediately or dial 112.',
      });
    } catch (error) {
      console.error('RapidAssist error:', error);
      res.status(502).json({
        error: 'RapidAssist could not respond right now. Please proceed directly to SOS or call 112.',
        escalateToHuman: true,
      });
    }
  });
}

export { corporateAccounts };
