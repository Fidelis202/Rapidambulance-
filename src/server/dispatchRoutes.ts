import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import type { Express, Response } from 'express';
import { and, desc, eq, gte, inArray, lt } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  ambulances,
  crewMembers,
  dispatchNotificationLogs,
  dispatcherHandovers,
  dispatcherShifts,
  emergencyAssignments,
  emergencyCommunications,
  emergencyRequests,
  emergencyTriageAssessments,
  firstResponders,
  gpsLocationHistory,
  hospitalReferrals,
  hospitals,
  incidentEvents,
  massCasualtyIncidents,
  massCasualtyPatients,
  providers,
  responderAssignments,
  standbyRecommendations,
  systemSettings,
} from '../db/schema.ts';
import {
  authenticateUser,
  requireActiveSession,
  requirePermission,
  requireRole,
  type AuthRequest,
} from '../middleware/auth.ts';
import { recordSecurityAudit } from './audit.ts';
import {
  DEFAULT_RANKING_WEIGHTS,
  evaluateAmbulanceMatching,
  evaluateTriageAssessment,
  haversineKm,
  type RankingWeights,
} from './dispatchEngine.ts';
import { ensureAdvancedDispatchSeedData } from './pilotSeed.ts';

type BroadcastFn = (eventName: string, payload: unknown, room?: string) => void;

const DISPATCH_ROLES = ['DISPATCHER', 'DISPATCH_SUPERVISOR', 'OPERATIONS_MANAGER', 'SUPER_ADMIN'] as const;
const STALE_GPS_MINUTES = 5;

function parseDurationMs(start: Date | string | null | undefined, end: Date | string | null | undefined): number | null {
  if (!start || !end) return null;
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return null;
  return e - s;
}

function getDateWindow(range: string, startDate?: string, endDate?: string): { from: Date; to: Date } {
  const to = endDate ? new Date(`${endDate}T23:59:59.999Z`) : new Date();
  let from: Date;
  if (range === 'today') {
    const now = new Date();
    from = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
  } else if (range === '24h') {
    from = new Date(Date.now() - 24 * 3600_000);
  } else if (range === '7d') {
    from = new Date(Date.now() - 7 * 24 * 3600_000);
  } else if (range === '30d') {
    from = new Date(Date.now() - 30 * 24 * 3600_000);
  } else if (range === 'custom' && startDate) {
    from = new Date(`${startDate}T00:00:00.000Z`);
  } else {
    from = new Date(Date.now() - 30 * 24 * 3600_000);
  }
  return { from, to };
}

async function getConfiguredWeights(): Promise<{ weights: RankingWeights; timeoutSeconds: number }> {
  try {
    const rows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.settingKey, 'DISPATCH_RANKING_WEIGHTS'))
      .limit(1);
    const val = (rows[0]?.settingValueJson ?? {}) as Record<string, unknown>;
    return {
      weights: {
        etaWeight: Number(val.etaWeight ?? DEFAULT_RANKING_WEIGHTS.etaWeight),
        clinicalSuitabilityWeight: Number(val.clinicalSuitabilityWeight ?? DEFAULT_RANKING_WEIGHTS.clinicalSuitabilityWeight),
        crewReadinessWeight: Number(val.crewReadinessWeight ?? DEFAULT_RANKING_WEIGHTS.crewReadinessWeight),
        equipmentReadinessWeight: Number(val.equipmentReadinessWeight ?? DEFAULT_RANKING_WEIGHTS.equipmentReadinessWeight),
        providerReliabilityWeight: Number(val.providerReliabilityWeight ?? DEFAULT_RANKING_WEIGHTS.providerReliabilityWeight),
      },
      timeoutSeconds: Number(val.assignmentTimeoutSeconds ?? 90),
    };
  } catch {
    return { weights: DEFAULT_RANKING_WEIGHTS, timeoutSeconds: 90 };
  }
}

async function loadEnrichedFleet() {
  const [allAmbulances, allProviders, allCrew] = await Promise.all([
    db.select().from(ambulances),
    db
      .select({
        id: providers.id,
        businessName: providers.businessName,
        verificationStatus: providers.verificationStatus,
        acceptanceRate: providers.acceptanceRate,
      })
      .from(providers),
    db.select().from(crewMembers),
  ]);

  const providerMap = new Map(allProviders.map((p) => [p.id, p]));
  const crewByAmb = new Map<string, Array<typeof crewMembers.$inferSelect>>();
  for (const c of allCrew) {
    if (c.ambulanceId) {
      const list = crewByAmb.get(c.ambulanceId) ?? [];
      list.push(c);
      crewByAmb.set(c.ambulanceId, list);
    }
  }

  const nowMs = Date.now();
  return allAmbulances.map((amb) => {
    const prov = amb.providerId ? providerMap.get(amb.providerId) : null;
    const ambCrew = crewByAmb.get(amb.id) ?? [];
    const activeCrew = ambCrew.filter((c) => c.dutyStatus !== 'OFF_DUTY');
    const gpsAgeMinutes = Math.max(0, Math.round((nowMs - new Date(amb.gpsUpdatedAt).getTime()) / 60_000));
    const expiredCerts = ambCrew.filter((c) => {
      const exp = new Date(c.certificationExpiresAt).getTime();
      return !Number.isNaN(exp) && exp < nowMs;
    });
    const expiringSoonCerts = ambCrew.filter((c) => {
      const exp = new Date(c.certificationExpiresAt).getTime();
      return !Number.isNaN(exp) && exp >= nowMs && exp - nowMs < 30 * 24 * 3600_000;
    });

    return {
      ...amb,
      providerName: prov ? prov.businessName : 'RapidAmbulance Fleet',
      providerVerified: prov ? prov.verificationStatus === 'APPROVED' : true,
      providerAcceptanceRate: prov ? prov.acceptanceRate : 98.5,
      crewReadyCount: activeCrew.length > 0 ? activeCrew.length : 1,
      crewMembers: ambCrew.map((c) => ({
        id: c.id,
        fullName: c.fullName,
        roleType: c.roleType,
        dutyStatus: c.dutyStatus,
        qualificationSummary: c.qualificationSummary,
        certificationExpiresAt: c.certificationExpiresAt,
        phone: c.phone,
        verificationStatus: c.verificationStatus,
      })),
      gpsAgeMinutes,
      isGpsStale: gpsAgeMinutes > STALE_GPS_MINUTES || amb.connectivityStatus === 'OFFLINE',
      readinessAlerts: [
        ...(gpsAgeMinutes > STALE_GPS_MINUTES ? [`GPS stale (${gpsAgeMinutes}m)`] : []),
        ...(amb.connectivityStatus === 'OFFLINE' ? ['Telemetry offline'] : []),
        ...(!amb.equipmentChecklistOk ? ['Equipment checklist incomplete'] : []),
        ...(expiredCerts.length > 0 ? [`${expiredCerts.length} expired crew certification(s)`] : []),
        ...(expiringSoonCerts.length > 0 ? [`${expiringSoonCerts.length} certification(s) expiring <30d`] : []),
      ],
    };
  });
}

export async function sweepTimedOutAssignments(broadcastEvent: BroadcastFn): Promise<number> {
  const now = new Date();
  const overdue = await db
    .select()
    .from(emergencyAssignments)
    .where(and(eq(emergencyAssignments.status, 'PENDING_RESPONSE'), lt(emergencyAssignments.timeoutAt, now)));

  let processed = 0;
  for (const assign of overdue) {
    try {
      const updatedEmergency = await db.transaction(async (tx) => {
        const [lockedAssign] = await tx
          .update(emergencyAssignments)
          .set({ status: 'TIMED_OUT', timedOutAt: now, respondedAt: now })
          .where(and(eq(emergencyAssignments.id, assign.id), eq(emergencyAssignments.status, 'PENDING_RESPONSE')))
          .returning();

        if (!lockedAssign) return null;

        await tx
          .update(ambulances)
          .set({ status: 'AVAILABLE' })
          .where(and(eq(ambulances.id, assign.ambulanceId), eq(ambulances.status, 'ASSIGNED')));

        const emRows = await tx
          .select()
          .from(emergencyRequests)
          .where(eq(emergencyRequests.id, assign.emergencyId))
          .limit(1);
        const em = emRows[0];
        if (!em || em.status !== 'ASSIGNED') return null;

        const nextStatus = assign.attemptNumber >= 2 ? 'ESCALATED' : 'AWAITING_ASSIGNMENT';
        const [emUpd] = await tx
          .update(emergencyRequests)
          .set({
            status: nextStatus,
            assignedAmbulanceId: null,
            escalatedReason:
              nextStatus === 'ESCALATED'
                ? 'Repeated ambulance assignment timeout (>90s without crew confirmation)'
                : em.escalatedReason,
            updatedAt: now,
          })
          .where(eq(emergencyRequests.id, em.id))
          .returning();

        await tx.insert(incidentEvents).values({
          emergencyId: em.id,
          eventType: 'ASSIGNMENT_TIMEOUT',
          fromStatus: 'ASSIGNED',
          toStatus: nextStatus,
          actorName: 'Dispatch Timeout Monitor',
          actorRole: 'SYSTEM',
          notes: `Assignment attempt #${assign.attemptNumber} timed out after 90s without provider acceptance. Unit released back to pool.`,
        });

        await tx
          .insert(dispatchNotificationLogs)
          .values({
            idempotencyKey: `timeout-${assign.id}`,
            eventType: 'dispatch.escalated',
            emergencyId: em.id,
            channel: 'IN_APP',
            recipientRole: 'DISPATCH_SUPERVISOR',
            title: `Assignment Timeout · ${em.referenceCode}`,
            body: `Attempt #${assign.attemptNumber} timed out. Returned to ${nextStatus.replace(/_/g, ' ')}.`,
            status: 'DELIVERED',
          })
          .onConflictDoNothing();

        return emUpd;
      });

      if (updatedEmergency) {
        processed += 1;
        const { guestTrackingToken: _t, ...safeEm } = updatedEmergency;
        broadcastEvent('dispatch.escalated', safeEm, `emergency:${safeEm.referenceCode}`);
        broadcastEvent('emergency:escalated', safeEm, `emergency:${safeEm.referenceCode}`);
      }
    } catch (err) {
      console.warn('Timeout sweep error for assignment', assign.id, err);
    }
  }
  return processed;
}

export function registerDispatchRoutes(app: Express, broadcastEvent: BroadcastFn): void {
  const emitBoth = (canonical: string, legacy: string, payload: unknown, room?: string) => {
    broadcastEvent(canonical, payload, room);
    if (legacy && legacy !== canonical) {
      broadcastEvent(legacy, payload, room);
    }
  };

  // Phase 1: Overview KPIs (12 Real DB Metrics + Filter Options)
  app.get(
    '/api/v1/dispatch/overview',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (req: AuthRequest, res: Response) => {
      try {
        await ensureAdvancedDispatchSeedData();
        await sweepTimedOutAssignments(broadcastEvent);

        const range = String(req.query.range || '30d');
        const startDate = req.query.startDate ? String(req.query.startDate) : undefined;
        const endDate = req.query.endDate ? String(req.query.endDate) : undefined;
        const stateFilter = String(req.query.state || '').trim();
        const lgaFilter = String(req.query.lga || '').trim();
        const territoryFilter = String(req.query.territory || '').trim();
        const categoryFilter = String(req.query.category || '').trim();
        const providerFilter = String(req.query.providerId || '').trim();

        const { from, to } = getDateWindow(range, startDate, endDate);

        const [allEmergencies, fleet, allHospitals, allProviders, allAssignments, allReferrals, activeMci] =
          await Promise.all([
            db.select().from(emergencyRequests).orderBy(desc(emergencyRequests.createdAt)),
            loadEnrichedFleet(),
            db.select().from(hospitals),
            db.select().from(providers),
            db.select().from(emergencyAssignments).orderBy(desc(emergencyAssignments.assignedAt)),
            db.select().from(hospitalReferrals).orderBy(desc(hospitalReferrals.createdAt)),
            db.select().from(massCasualtyIncidents).where(eq(massCasualtyIncidents.status, 'ACTIVE')),
          ]);

        const ambProviderMap = new Map(fleet.map((a) => [a.id, a.providerId]));

        const filteredEmergencies = allEmergencies.filter((em) => {
          const createdMs = new Date(em.createdAt).getTime();
          if (createdMs < from.getTime() || createdMs > to.getTime()) return false;
          if (stateFilter && em.state.toLowerCase() !== stateFilter.toLowerCase()) return false;
          if (lgaFilter && em.lga.toLowerCase() !== lgaFilter.toLowerCase()) return false;
          if (territoryFilter && em.territory.toLowerCase() !== territoryFilter.toLowerCase()) return false;
          if (categoryFilter && em.category.toLowerCase() !== categoryFilter.toLowerCase()) return false;
          if (providerFilter) {
            const pId = em.assignedAmbulanceId ? ambProviderMap.get(em.assignedAmbulanceId) : null;
            if (pId !== providerFilter) return false;
          }
          return true;
        });

        const closedSet = new Set(['CLOSED', 'CANCELLED', 'DUPLICATE', 'FALSE_ALARM']);
        const activeEmergencies = filteredEmergencies.filter((e) => !closedSet.has(e.status));
        const awaitingDispatch = filteredEmergencies.filter((e) =>
          ['NEW_REQUEST', 'TRIAGED', 'AWAITING_ASSIGNMENT', 'FAILED_ASSIGNMENT'].includes(e.status),
        );
        const criticalEmergencies = activeEmergencies.filter((e) => e.priority === 'CRITICAL');
        const escalatedIncidents = activeEmergencies.filter((e) => e.status === 'ESCALATED' || e.escalatedReason);

        const filteredFleet = fleet.filter((a) => {
          if (territoryFilter && a.territory.toLowerCase() !== territoryFilter.toLowerCase()) return false;
          if (providerFilter && a.providerId !== providerFilter) return false;
          return true;
        });

        const availableAmbulances = filteredFleet.filter((a) => a.status === 'AVAILABLE');
        const ambulancesEnRoute = filteredFleet.filter((a) =>
          ['ASSIGNED', 'EN_ROUTE', 'AT_SCENE', 'PATIENT_ONBOARD', 'TRANSPORTING'].includes(a.status),
        );

        const filteredHospitals = allHospitals.filter(
          (h) => !territoryFilter || h.territory.toLowerCase() === territoryFilter.toLowerCase(),
        );
        const receivingHospitals = filteredHospitals.filter((h) => h.receivingStatus === 'RECEIVING');
        const pendingHospitalReferrals = allReferrals.filter((r) => r.status === 'PENDING');

        // Real response-time computations from timestamps & incident events
        const ackMsList: number[] = [];
        const arrivalMsList: number[] = [];
        const acceptedAssignMap = new Map<string, typeof emergencyAssignments.$inferSelect>();
        for (const a of allAssignments) {
          if (a.status === 'ACCEPTED' && !acceptedAssignMap.has(a.emergencyId)) {
            acceptedAssignMap.set(a.emergencyId, a);
          }
        }

        for (const em of filteredEmergencies) {
          const assign = acceptedAssignMap.get(em.id);
          const ackMs =
            parseDurationMs(em.createdAt, em.acknowledgedAt) ??
            parseDurationMs(em.createdAt, assign?.assignedAt);
          if (ackMs !== null) ackMsList.push(ackMs);

          const arrivalMs = parseDurationMs(em.createdAt, em.arrivedAtSceneAt);
          if (arrivalMs !== null) arrivalMsList.push(arrivalMs);
        }

        const avgAckMinutes =
          ackMsList.length > 0
            ? Number((ackMsList.reduce((s, v) => s + v, 0) / ackMsList.length / 60_000).toFixed(1))
            : null;
        const avgArrivalMinutes =
          arrivalMsList.length > 0
            ? Number((arrivalMsList.reduce((s, v) => s + v, 0) / arrivalMsList.length / 60_000).toFixed(1))
            : null;

        const completedToday = filteredEmergencies.filter((e) => {
          if (!['HANDOVER_COMPLETED', 'CLOSED'].includes(e.status)) return false;
          const refDate = e.completedAt || e.updatedAt;
          const now = new Date();
          const d = new Date(refDate);
          return d.getUTCFullYear() === now.getUTCFullYear() && d.getUTCMonth() === now.getUTCMonth() && d.getUTCDate() === now.getUTCDate();
        });

        const failedTimedOutAssignments = allAssignments.filter(
          (a) => a.status === 'TIMED_OUT' || a.status === 'REJECTED',
        );

        res.json({
          kpis: {
            activeEmergencies: activeEmergencies.length,
            awaitingDispatch: awaitingDispatch.length,
            criticalEmergencies: criticalEmergencies.length,
            availableAmbulances: availableAmbulances.length,
            totalAmbulances: filteredFleet.length,
            ambulancesEnRoute: ambulancesEnRoute.length,
            receivingHospitals: receivingHospitals.length,
            totalHospitals: filteredHospitals.length,
            pendingHospitalReferrals: pendingHospitalReferrals.length,
            avgAckMinutes,
            avgArrivalMinutes,
            completedToday: completedToday.length,
            escalatedIncidents: escalatedIncidents.length,
            failedOrTimedOutAssignments: failedTimedOutAssignments.length,
            activeMassCasualtyIncidents: activeMci.length,
          },
          filterOptions: {
            states: Array.from(new Set(allEmergencies.map((e) => e.state).filter(Boolean))),
            lgas: Array.from(new Set(allEmergencies.map((e) => e.lga).filter(Boolean))),
            territories: Array.from(new Set([...allEmergencies.map((e) => e.territory), ...fleet.map((a) => a.territory)].filter(Boolean))),
            categories: Array.from(new Set(allEmergencies.map((e) => e.category).filter(Boolean))),
            providers: allProviders.map((p) => ({ id: p.id, businessName: p.businessName })),
          },
        });
      } catch (error) {
        console.error('Dispatch overview error:', error);
        res.status(500).json({ error: 'Failed to load dispatch overview metrics' });
      }
    },
  );

  // Phase 1 & 2: Full Queue with Filtering, Triage, Top-3 Recommendations & Excluded Reasons
  app.get(
    '/api/v1/dispatch/queue',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (req: AuthRequest, res: Response) => {
      try {
        await ensureAdvancedDispatchSeedData();
        await sweepTimedOutAssignments(broadcastEvent);

        const statusFilter = String(req.query.status || '').trim().toUpperCase();
        const priorityFilter = String(req.query.priority || '').trim().toUpperCase();
        const territoryFilter = String(req.query.territory || '').trim();
        const categoryFilter = String(req.query.category || '').trim();
        const searchQ = String(req.query.q || '').trim().toLowerCase();
        const page = Math.max(1, Number(req.query.page || 1));
        const limit = Math.min(200, Math.max(10, Number(req.query.limit || 100)));

        const [{ weights }, allEmergencies, enrichedAmbulances, allHospitals, allResponders, allTriage, allAssignments, allReferrals] =
          await Promise.all([
            getConfiguredWeights(),
            db.select().from(emergencyRequests).orderBy(desc(emergencyRequests.createdAt)),
            loadEnrichedFleet(),
            db.select().from(hospitals),
            db.select().from(firstResponders),
            db.select().from(emergencyTriageAssessments),
            db.select().from(emergencyAssignments).orderBy(desc(emergencyAssignments.assignedAt)),
            db.select().from(hospitalReferrals).orderBy(desc(hospitalReferrals.createdAt)),
          ]);

        const triageMap = new Map(allTriage.map((t) => [t.emergencyId, t]));
        const pendingAssignmentByEm = new Map<string, typeof emergencyAssignments.$inferSelect>();
        for (const a of allAssignments) {
          if (a.status === 'PENDING_RESPONSE' && !pendingAssignmentByEm.has(a.emergencyId)) {
            pendingAssignmentByEm.set(a.emergencyId, a);
          }
        }
        const referralsByEm = new Map<string, Array<typeof hospitalReferrals.$inferSelect>>();
        for (const r of allReferrals) {
          const list = referralsByEm.get(r.emergencyId) ?? [];
          list.push(r);
          referralsByEm.set(r.emergencyId, list);
        }

        const priorityRank: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, STANDARD: 3 };
        const sortedQueue = [...allEmergencies].sort((a, b) => {
          const aClosed = ['CLOSED', 'CANCELLED', 'DUPLICATE', 'FALSE_ALARM'].includes(a.status);
          const bClosed = ['CLOSED', 'CANCELLED', 'DUPLICATE', 'FALSE_ALARM'].includes(b.status);
          if (aClosed !== bClosed) return aClosed ? 1 : -1;
          const pDiff = (priorityRank[a.priority] ?? 3) - (priorityRank[b.priority] ?? 3);
          if (pDiff !== 0) return pDiff;
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        });

        const filtered = sortedQueue.filter((em) => {
          if (statusFilter && statusFilter !== 'ALL') {
            if (statusFilter === 'ACTIVE') {
              if (['CLOSED', 'CANCELLED', 'DUPLICATE', 'FALSE_ALARM'].includes(em.status)) return false;
            } else if (em.status !== statusFilter) {
              return false;
            }
          }
          if (priorityFilter && priorityFilter !== 'ALL' && em.priority !== priorityFilter) return false;
          if (territoryFilter && em.territory.toLowerCase() !== territoryFilter.toLowerCase()) return false;
          if (categoryFilter && em.category.toLowerCase() !== categoryFilter.toLowerCase()) return false;
          if (searchQ) {
            const hay = `${em.referenceCode} ${em.category} ${em.addressText} ${em.callerName} ${em.callerPhone} ${em.territory}`.toLowerCase();
            if (!hay.includes(searchQ)) return false;
          }
          return true;
        });

        const total = filtered.length;
        const paged = filtered.slice((page - 1) * limit, page * limit);

        const queueWithRecommendations = paged.map(({ guestTrackingToken: _t, ...em }) => {
          const matching = evaluateAmbulanceMatching(em, enrichedAmbulances, weights);
          const activePending = pendingAssignmentByEm.get(em.id) ?? null;
          return {
            ...em,
            triage: triageMap.get(em.id) ?? null,
            pendingAssignment: activePending,
            referrals: referralsByEm.get(em.id) ?? [],
            recommendations: matching.candidates.slice(0, 3),
            excludedUnits: matching.excludedUnits,
          };
        });

        res.json({
          queue: queueWithRecommendations,
          pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
          ambulances: enrichedAmbulances,
          hospitals: allHospitals,
          firstResponders: allResponders,
          weights,
        });
      } catch (error) {
        console.error('Dispatch queue error:', error);
        res.status(500).json({ error: 'Failed to load dispatch command queue' });
      }
    },
  );

  // Dedicated Recommendations Endpoint (Supports Dynamic Weight Overrides)
  app.get(
    '/api/v1/dispatch/recommendations/:emergencyId',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (req: AuthRequest, res: Response) => {
      try {
        const emRows = await db
          .select()
          .from(emergencyRequests)
          .where(eq(emergencyRequests.id, req.params.emergencyId))
          .limit(1);
        if (!emRows[0]) {
          res.status(404).json({ error: 'Emergency not found' });
          return;
        }
        const [{ weights: savedWeights }, fleet] = await Promise.all([getConfiguredWeights(), loadEnrichedFleet()]);
        const weights: RankingWeights = {
          etaWeight: Number(req.query.etaWeight ?? savedWeights.etaWeight),
          clinicalSuitabilityWeight: Number(req.query.clinicalWeight ?? savedWeights.clinicalSuitabilityWeight),
          crewReadinessWeight: Number(req.query.crewWeight ?? savedWeights.crewReadinessWeight),
          equipmentReadinessWeight: Number(req.query.equipmentWeight ?? savedWeights.equipmentReadinessWeight),
          providerReliabilityWeight: Number(req.query.reliabilityWeight ?? savedWeights.providerReliabilityWeight),
        };
        const excludeStaleGps = String(req.query.excludeStaleGps || '') === 'true';
        const result = evaluateAmbulanceMatching(emRows[0], fleet, weights, { excludeStaleGps });
        res.json({
          recommendations: result.candidates.slice(0, 3),
          allEligibleCount: result.candidates.length,
          excludedUnits: result.excludedUnits,
          weightsUsed: result.weightsUsed,
        });
      } catch (error) {
        console.error('Recommendations error:', error);
        res.status(500).json({ error: 'Failed to compute ambulance recommendations' });
      }
    },
  );

  // Transactional, Idempotent Assign & Reassign Handler
  const assignPayloadSchema = z.object({
    ambulanceId: z.string().uuid(),
    hospitalId: z.string().uuid().optional().nullable(),
    overrideReason: z.string().max(300).optional().default(''),
    matchScore: z.number().optional().default(90),
    idempotencyKey: z.string().max(120).optional(),
  });

  async function executeTransactionalAssignment(
    req: AuthRequest,
    res: Response,
    isReassign: boolean,
  ): Promise<void> {
    try {
      const emergencyId = req.params.emergencyId || req.params.id;
      const parsed = assignPayloadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid assignment payload', details: parsed.error.flatten() });
        return;
      }

      const idempotencyKey =
        parsed.data.idempotencyKey ||
        String(req.headers['idempotency-key'] || '').trim() ||
        crypto.randomUUID();

      // Idempotency replay check
      const existingIdem = await db
        .select()
        .from(emergencyAssignments)
        .where(eq(emergencyAssignments.idempotencyKey, idempotencyKey))
        .limit(1);

      if (existingIdem[0]) {
        const emRows = await db
          .select()
          .from(emergencyRequests)
          .where(eq(emergencyRequests.id, existingIdem[0].emergencyId))
          .limit(1);
        if (emRows[0]) {
          const { guestTrackingToken: _t, ...safeEm } = emRows[0];
          res.json({ emergency: safeEm, assignment: existingIdem[0], idempotentReplay: true });
          return;
        }
      }

      const { timeoutSeconds } = await getConfiguredWeights();
      const dispatcherName = req.dbUser!.fullName || req.dbUser!.email;

      const outcome = await db.transaction(async (tx) => {
        const emRows = await tx
          .select()
          .from(emergencyRequests)
          .where(eq(emergencyRequests.id, emergencyId))
          .limit(1);
        const em = emRows[0];
        if (!em) {
          return { status: 404 as const, error: 'Emergency request not found.' };
        }
        if (['CLOSED', 'CANCELLED', 'DUPLICATE', 'FALSE_ALARM'].includes(em.status)) {
          return { status: 400 as const, error: `Cannot assign ambulance to closed/cancelled incident (${em.status}).` };
        }

        const ambTargetRows = await tx
          .select()
          .from(ambulances)
          .where(eq(ambulances.id, parsed.data.ambulanceId))
          .limit(1);
        if (!ambTargetRows[0]) {
          return { status: 404 as const, error: 'Target ambulance unit not found.' };
        }
        if (ambTargetRows[0].connectivityStatus === 'OFFLINE') {
          return { status: 409 as const, error: `Ambulance ${ambTargetRows[0].unitCode} is currently OFFLINE.` };
        }

        // If reassigning (or replacing an existing active unit), release prior ambulance cleanly first
        if (em.assignedAmbulanceId && em.assignedAmbulanceId !== parsed.data.ambulanceId) {
          await tx
            .update(emergencyAssignments)
            .set({ status: 'REASSIGNED', respondedAt: new Date() })
            .where(
              and(
                eq(emergencyAssignments.emergencyId, em.id),
                inArray(emergencyAssignments.status, ['PENDING_RESPONSE', 'ACCEPTED']),
              ),
            );
          await tx
            .update(ambulances)
            .set({ status: 'AVAILABLE' })
            .where(eq(ambulances.id, em.assignedAmbulanceId));
        }

        // Atomic Compare-And-Swap on ambulance status === 'AVAILABLE' to prevent race condition double-dispatch
        const [claimedAmb] = await tx
          .update(ambulances)
          .set({ status: 'ASSIGNED' })
          .where(and(eq(ambulances.id, parsed.data.ambulanceId), eq(ambulances.status, 'AVAILABLE')))
          .returning();

        if (!claimedAmb) {
          return {
            status: 409 as const,
            error: `Ambulance ${ambTargetRows[0].unitCode} is no longer AVAILABLE (concurrent assignment blocked).`,
          };
        }

        const priorAttempts = await tx
          .select()
          .from(emergencyAssignments)
          .where(eq(emergencyAssignments.emergencyId, em.id));
        const attemptNumber = priorAttempts.length + 1;

        const distanceKm = haversineKm(em.lat, em.lng, claimedAmb.lat, claimedAmb.lng);
        const etaMinutes = Math.max(3, Math.round((distanceKm / 26) * 60));

        const [assignment] = await tx
          .insert(emergencyAssignments)
          .values({
            emergencyId: em.id,
            ambulanceId: claimedAmb.id,
            providerId: claimedAmb.providerId,
            dispatcherName,
            matchScore: parsed.data.matchScore,
            overrideReason: parsed.data.overrideReason,
            idempotencyKey,
            attemptNumber,
            status: 'PENDING_RESPONSE',
            timeoutAt: new Date(Date.now() + timeoutSeconds * 1000),
          })
          .returning();

        const now = new Date();
        const [updatedEmergency] = await tx
          .update(emergencyRequests)
          .set({
            status: 'ASSIGNED',
            assignedAmbulanceId: claimedAmb.id,
            assignedDispatcherName: dispatcherName,
            targetHospitalId: parsed.data.hospitalId ?? em.targetHospitalId,
            acknowledgedAt: em.acknowledgedAt ?? now,
            etaMinutes,
            updatedAt: now,
          })
          .where(eq(emergencyRequests.id, em.id))
          .returning();

        await tx.insert(incidentEvents).values({
          emergencyId: em.id,
          eventType: isReassign ? 'AMBULANCE_REASSIGNED' : 'AMBULANCE_ASSIGNED',
          fromStatus: em.status,
          toStatus: 'ASSIGNED',
          actorName: dispatcherName,
          actorRole: req.activeRole ?? 'DISPATCHER',
          notes: parsed.data.overrideReason
            ? `${isReassign ? 'Reassigned' : 'Assigned'} ${claimedAmb.unitCode} (Attempt #${attemptNumber}). Note: ${parsed.data.overrideReason}`
            : `${isReassign ? 'Reassigned' : 'Assigned'} ${claimedAmb.unitCode} (Attempt #${attemptNumber}, Est. ETA ${etaMinutes} min).`,
        });

        let createdReferral: typeof hospitalReferrals.$inferSelect | null = null;
        if (parsed.data.hospitalId) {
          const [ref] = await tx
            .insert(hospitalReferrals)
            .values({
              emergencyId: em.id,
              hospitalId: parsed.data.hospitalId,
              ambulanceId: claimedAmb.id,
              status: 'PENDING',
              clinicalNotes: `${em.category} (${em.patientCount} patient). Pre-arrival notification.`,
              expectedArrivalAt: new Date(Date.now() + (etaMinutes + 15) * 60_000),
            })
            .returning();
          createdReferral = ref;
        }

        await tx
          .insert(dispatchNotificationLogs)
          .values({
            idempotencyKey: `assign-${assignment.id}`,
            eventType: 'dispatch.assigned',
            emergencyId: em.id,
            channel: 'IN_APP',
            recipientRole: claimedAmb.providerId ? 'AMBULANCE_PROVIDER_OWNER' : 'FLEET_MANAGER',
            title: `Dispatch Assignment · ${em.referenceCode}`,
            body: `Unit ${claimedAmb.unitCode} assigned to ${em.category} (${em.addressText}). Confirm within ${timeoutSeconds}s.`,
            status: 'DELIVERED',
          })
          .onConflictDoNothing();

        return {
          status: 200 as const,
          emergency: updatedEmergency,
          assignment,
          ambulance: claimedAmb,
          referral: createdReferral,
        };
      });

      if (outcome.status !== 200) {
        res.status(outcome.status).json({ error: outcome.error });
        return;
      }

      await recordSecurityAudit(
        {
          userId: req.dbUser!.id,
          actorEmail: req.dbUser!.email,
          actorRole: req.activeRole,
          action: isReassign ? 'EMERGENCY_AMBULANCE_REASSIGNED' : 'EMERGENCY_AMBULANCE_ASSIGNED',
          targetEntity: 'EmergencyRequest',
          targetId: outcome.emergency.id,
          result: 'SUCCESS',
          details: {
            unitCode: outcome.ambulance.unitCode,
            hospitalId: parsed.data.hospitalId,
            attemptNumber: outcome.assignment.attemptNumber,
          },
        },
        req,
      );

      const { guestTrackingToken: _t, ...safeEm } = outcome.emergency;
      emitBoth('dispatch.assigned', 'emergency:assigned', { emergency: safeEm, assignment: outcome.assignment }, `emergency:${safeEm.referenceCode}`);
      emitBoth('ambulance.status_updated', 'gps:updated', outcome.ambulance);
      if (outcome.referral) {
        emitBoth('hospital.referral_created', 'hospital:referral', outcome.referral, `emergency:${safeEm.referenceCode}`);
      }

      res.json({ emergency: safeEm, assignment: outcome.assignment, referral: outcome.referral });
    } catch (error) {
      console.error('Transactional assign error:', error);
      res.status(500).json({ error: 'Failed to assign ambulance' });
    }
  }

  app.post(
    '/api/v1/dispatch/:emergencyId/assign',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:assign'),
    (req, res) => executeTransactionalAssignment(req as AuthRequest, res, false),
  );

  app.post(
    '/api/v1/dispatch/:emergencyId/reassign',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:assign'),
    (req, res) => executeTransactionalAssignment(req as AuthRequest, res, true),
  );

  // Acknowledge Emergency Receipt
  app.post(
    '/api/v1/dispatch/:emergencyId/acknowledge',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:assign'),
    async (req: AuthRequest, res: Response) => {
      try {
        const emRows = await db
          .select()
          .from(emergencyRequests)
          .where(eq(emergencyRequests.id, req.params.emergencyId))
          .limit(1);
        const em = emRows[0];
        if (!em) {
          res.status(404).json({ error: 'Emergency not found' });
          return;
        }
        const now = new Date();
        const nextStatus = em.status === 'NEW_REQUEST' ? 'TRIAGED' : em.status;
        const [updated] = await db
          .update(emergencyRequests)
          .set({
            acknowledgedAt: em.acknowledgedAt ?? now,
            assignedDispatcherName: req.dbUser!.fullName || req.dbUser!.email,
            status: nextStatus,
            updatedAt: now,
          })
          .where(eq(emergencyRequests.id, em.id))
          .returning();

        await db.insert(incidentEvents).values({
          emergencyId: em.id,
          eventType: 'DISPATCH_ACKNOWLEDGED',
          fromStatus: em.status,
          toStatus: nextStatus,
          actorName: req.dbUser!.fullName || req.dbUser!.email,
          actorRole: req.activeRole ?? 'DISPATCHER',
          notes: 'Dispatcher acknowledged SOS request and assumed incident ownership.',
        });

        const { guestTrackingToken: _t, ...safeEm } = updated;
        emitBoth('dispatch.acknowledged', 'emergency:status', safeEm, `emergency:${safeEm.referenceCode}`);
        res.json({ emergency: safeEm });
      } catch (error) {
        console.error('Acknowledge error:', error);
        res.status(500).json({ error: 'Failed to acknowledge emergency' });
      }
    },
  );

  // Force / Explicit Assignment Timeout Trigger (Supervisor / Ops / Sweep)
  app.post(
    '/api/v1/dispatch/assignments/:assignmentId/timeout',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:assign'),
    async (req: AuthRequest, res: Response) => {
      try {
        const assignRows = await db
          .select()
          .from(emergencyAssignments)
          .where(eq(emergencyAssignments.id, req.params.assignmentId))
          .limit(1);
        const assign = assignRows[0];
        if (!assign) {
          res.status(404).json({ error: 'Assignment not found' });
          return;
        }
        if (assign.status !== 'PENDING_RESPONSE') {
          res.status(400).json({ error: `Assignment is already ${assign.status}.` });
          return;
        }
        await db
          .update(emergencyAssignments)
          .set({ timeoutAt: new Date(Date.now() - 1000) })
          .where(eq(emergencyAssignments.id, assign.id));
        const processed = await sweepTimedOutAssignments(broadcastEvent);
        const [em] = await db
          .select()
          .from(emergencyRequests)
          .where(eq(emergencyRequests.id, assign.emergencyId))
          .limit(1);
        res.json({ timedOutProcessed: processed, emergency: em ? (({ guestTrackingToken: _t, ...safe }) => safe)(em) : null });
      } catch (error) {
        console.error('Assignment timeout trigger error:', error);
        res.status(500).json({ error: 'Failed to process assignment timeout' });
      }
    },
  );

  // Escalate Emergency (Strictly DISPATCH_SUPERVISOR / OPERATIONS_MANAGER / SUPER_ADMIN via emergency:escalate)
  app.post(
    '/api/v1/dispatch/:id/escalate',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:escalate'),
    async (req: AuthRequest, res: Response) => {
      try {
        const id = req.params.id;
        const reason =
          typeof req.body?.reason === 'string' && req.body.reason.trim()
            ? req.body.reason.trim()
            : 'Escalated by Dispatch Supervisor';
        const found = await db.select().from(emergencyRequests).where(eq(emergencyRequests.id, id)).limit(1);
        if (!found[0]) {
          res.status(404).json({ error: 'Emergency not found' });
          return;
        }

        const [updated] = await db
          .update(emergencyRequests)
          .set({ status: 'ESCALATED', priority: 'CRITICAL', escalatedReason: reason, updatedAt: new Date() })
          .where(eq(emergencyRequests.id, id))
          .returning();

        await db.insert(incidentEvents).values({
          emergencyId: id,
          eventType: 'ESCALATED',
          fromStatus: found[0].status,
          toStatus: 'ESCALATED',
          actorName: req.dbUser!.fullName,
          actorRole: req.activeRole ?? 'DISPATCH_SUPERVISOR',
          notes: reason,
        });

        await db
          .insert(dispatchNotificationLogs)
          .values({
            idempotencyKey: `escalate-${id}-${Date.now()}`,
            eventType: 'dispatch.escalated',
            emergencyId: id,
            channel: 'IN_APP',
            recipientRole: 'OPERATIONS_MANAGER',
            title: `Incident Escalated · ${found[0].referenceCode}`,
            body: reason,
            status: 'DELIVERED',
          })
          .onConflictDoNothing();

        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: req.activeRole,
            action: 'EMERGENCY_ESCALATED',
            targetEntity: 'EmergencyRequest',
            targetId: id,
            result: 'SUCCESS',
            details: { reason },
          },
          req,
        );

        const { guestTrackingToken: _t, ...safeEm } = updated;
        emitBoth('dispatch.escalated', 'emergency:escalated', safeEm, `emergency:${safeEm.referenceCode}`);
        res.json({ emergency: safeEm });
      } catch (error) {
        console.error('Escalate error:', error);
        res.status(500).json({ error: 'Failed to escalate emergency' });
      }
    },
  );

  // Triage & Severity Assessment
  app.get(
    '/api/v1/dispatch/:emergencyId/triage',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (req: AuthRequest, res: Response) => {
      try {
        const [em] = await db
          .select()
          .from(emergencyRequests)
          .where(eq(emergencyRequests.id, req.params.emergencyId))
          .limit(1);
        if (!em) {
          res.status(404).json({ error: 'Emergency not found' });
          return;
        }
        const rows = await db
          .select()
          .from(emergencyTriageAssessments)
          .where(eq(emergencyTriageAssessments.emergencyId, em.id))
          .limit(1);
        res.json({ triage: rows[0] ?? null });
      } catch (error) {
        console.error('Get triage error:', error);
        res.status(500).json({ error: 'Failed to fetch triage record' });
      }
    },
  );

  app.put(
    '/api/v1/dispatch/:emergencyId/triage',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:assign'),
    async (req: AuthRequest, res: Response) => {
      try {
        const schema = z.object({
          reportedSymptoms: z.string().max(600).default(''),
          consciousness: z.enum(['ALERT', 'VERBAL', 'PAIN', 'UNRESPONSIVE', 'UNCONSCIOUS']).default('ALERT'),
          breathingStatus: z.enum(['NORMAL', 'DIFFICULT', 'SEVERE_DISTRESS', 'ABSENT']).default('NORMAL'),
          severeBleeding: z.boolean().default(false),
          seriousInjury: z.boolean().default(false),
          maternityStatus: z.boolean().default(false),
          ageGroup: z.enum(['INFANT', 'CHILD', 'ADULT', 'ELDERLY']).default('ADULT'),
          knownMedicalInfo: z.string().max(500).default(''),
          specialTransportReq: z.string().max(300).default(''),
          confirmedPriority: z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'STANDARD']).optional(),
          priorityChangeReason: z.string().max(300).default(''),
          clinicalAssistanceRequested: z.boolean().default(false),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid triage payload', details: parsed.error.flatten() });
          return;
        }

        const emRows = await db
          .select()
          .from(emergencyRequests)
          .where(eq(emergencyRequests.id, req.params.emergencyId))
          .limit(1);
        const em = emRows[0];
        if (!em) {
          res.status(404).json({ error: 'Emergency not found' });
          return;
        }

        const evaluation = evaluateTriageAssessment({
          category: em.category,
          consciousness: parsed.data.consciousness,
          breathingStatus: parsed.data.breathingStatus,
          severeBleeding: parsed.data.severeBleeding,
          seriousInjury: parsed.data.seriousInjury,
          maternityStatus: parsed.data.maternityStatus,
          ageGroup: parsed.data.ageGroup,
          reportedSymptoms: parsed.data.reportedSymptoms,
        });

        const finalPriority = parsed.data.confirmedPriority ?? evaluation.recommendedPriority;
        if (finalPriority !== em.priority && !parsed.data.priorityChangeReason.trim()) {
          res.status(400).json({ error: 'A brief reason is required when changing emergency priority.' });
          return;
        }

        const assessor = req.dbUser!.fullName || req.dbUser!.email;
        const [savedTriage] = await db
          .insert(emergencyTriageAssessments)
          .values({
            emergencyId: em.id,
            reportedSymptoms: parsed.data.reportedSymptoms,
            consciousness: parsed.data.consciousness,
            breathingStatus: parsed.data.breathingStatus,
            severeBleeding: parsed.data.severeBleeding,
            seriousInjury: parsed.data.seriousInjury,
            maternityStatus: parsed.data.maternityStatus,
            ageGroup: parsed.data.ageGroup,
            knownMedicalInfo: parsed.data.knownMedicalInfo,
            specialTransportReq: parsed.data.specialTransportReq,
            highRiskFlagsJson: evaluation.highRiskFlags,
            recommendedPriority: evaluation.recommendedPriority,
            confirmedPriority: finalPriority,
            priorityChangeReason: parsed.data.priorityChangeReason,
            clinicalAssistanceRequested:
              parsed.data.clinicalAssistanceRequested || evaluation.clinicalAssistanceRecommended,
            assessedBy: assessor,
          })
          .onConflictDoUpdate({
            target: emergencyTriageAssessments.emergencyId,
            set: {
              reportedSymptoms: parsed.data.reportedSymptoms,
              consciousness: parsed.data.consciousness,
              breathingStatus: parsed.data.breathingStatus,
              severeBleeding: parsed.data.severeBleeding,
              seriousInjury: parsed.data.seriousInjury,
              maternityStatus: parsed.data.maternityStatus,
              ageGroup: parsed.data.ageGroup,
              knownMedicalInfo: parsed.data.knownMedicalInfo,
              specialTransportReq: parsed.data.specialTransportReq,
              highRiskFlagsJson: evaluation.highRiskFlags,
              recommendedPriority: evaluation.recommendedPriority,
              confirmedPriority: finalPriority,
              priorityChangeReason: parsed.data.priorityChangeReason,
              clinicalAssistanceRequested:
                parsed.data.clinicalAssistanceRequested || evaluation.clinicalAssistanceRecommended,
              assessedBy: assessor,
              updatedAt: new Date(),
            },
          })
          .returning();

        let updatedEmergency = em;
        const nextStatus = em.status === 'NEW_REQUEST' ? 'TRIAGED' : em.status;
        const [emUpd] = await db
          .update(emergencyRequests)
          .set({
            priority: finalPriority,
            status: nextStatus,
            acknowledgedAt: em.acknowledgedAt ?? new Date(),
            updatedAt: new Date(),
          })
          .where(eq(emergencyRequests.id, em.id))
          .returning();
        updatedEmergency = emUpd;

        await db.insert(incidentEvents).values({
          emergencyId: em.id,
          eventType: finalPriority !== em.priority ? 'PRIORITY_CHANGED' : 'TRIAGE_UPDATED',
          fromStatus: em.status,
          toStatus: nextStatus,
          actorName: assessor,
          actorRole: req.activeRole ?? 'DISPATCHER',
          notes: `Triage saved. Priority: ${finalPriority}${parsed.data.priorityChangeReason ? ` · Reason: ${parsed.data.priorityChangeReason}` : ''}${evaluation.highRiskFlags.length ? ` · Flags: ${evaluation.highRiskFlags.join(', ')}` : ''}`,
        });

        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: req.activeRole,
            action: 'EMERGENCY_TRIAGED',
            targetEntity: 'EmergencyRequest',
            targetId: em.id,
            result: 'SUCCESS',
            details: { priority: finalPriority, flags: evaluation.highRiskFlags },
          },
          req,
        );

        const { guestTrackingToken: _t, ...safeEm } = updatedEmergency;
        emitBoth('emergency.priority_changed', 'emergency:status', safeEm, `emergency:${safeEm.referenceCode}`);
        res.json({ triage: savedTriage, emergency: safeEm });
      } catch (error) {
        console.error('Update triage error:', error);
        res.status(500).json({ error: 'Failed to save triage assessment' });
      }
    },
  );

  // Immutable Chronological Incident Timeline
  app.get(
    '/api/v1/dispatch/:emergencyId/timeline',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (req: AuthRequest, res: Response) => {
      try {
        const emergencyId = req.params.emergencyId;
        const [events, assignments, referrals, responders] = await Promise.all([
          db.select().from(incidentEvents).where(eq(incidentEvents.emergencyId, emergencyId)).orderBy(incidentEvents.createdAt),
          db.select().from(emergencyAssignments).where(eq(emergencyAssignments.emergencyId, emergencyId)).orderBy(desc(emergencyAssignments.assignedAt)),
          db.select().from(hospitalReferrals).where(eq(hospitalReferrals.emergencyId, emergencyId)).orderBy(desc(hospitalReferrals.createdAt)),
          db.select().from(responderAssignments).where(eq(responderAssignments.emergencyId, emergencyId)).orderBy(desc(responderAssignments.createdAt)),
        ]);
        res.json({ events, assignments, referrals, responderAssignments: responders });
      } catch (error) {
        console.error('Timeline error:', error);
        res.status(500).json({ error: 'Failed to load incident timeline' });
      }
    },
  );

  // Available Ambulances + Readiness Alerts
  app.get(
    '/api/v1/dispatch/ambulances/available',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (_req: AuthRequest, res: Response) => {
      try {
        const fleet = await loadEnrichedFleet();
        res.json({
          available: fleet.filter((a) => a.status === 'AVAILABLE'),
          all: fleet,
        });
      } catch (error) {
        console.error('Available ambulances error:', error);
        res.status(500).json({ error: 'Failed to load fleet availability' });
      }
    },
  );

  // Live Location & GPS Trail History for Selected Ambulance
  app.get(
    '/api/v1/dispatch/ambulances/:id/location',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (req: AuthRequest, res: Response) => {
      try {
        const fleet = await loadEnrichedFleet();
        const amb = fleet.find((a) => a.id === req.params.id);
        if (!amb) {
          res.status(404).json({ error: 'Ambulance not found' });
          return;
        }
        const trail = await db
          .select()
          .from(gpsLocationHistory)
          .where(eq(gpsLocationHistory.ambulanceId, amb.id))
          .orderBy(desc(gpsLocationHistory.recordedAt))
          .limit(30);

        res.json({
          ambulance: amb,
          isStale: amb.isGpsStale,
          gpsAgeMinutes: amb.gpsAgeMinutes,
          trail,
        });
      } catch (error) {
        console.error('Ambulance GPS history error:', error);
        res.status(500).json({ error: 'Failed to fetch ambulance GPS trail' });
      }
    },
  );

  // Nearby Hospitals Ranked by Distance & Receiving Capacity
  app.get(
    '/api/v1/dispatch/hospitals/nearby',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (req: AuthRequest, res: Response) => {
      try {
        const lat = Number(req.query.lat ?? 6.458);
        const lng = Number(req.query.lng ?? 3.435);
        const allHospitals = await db.select().from(hospitals);
        const ranked = allHospitals
          .map((h) => {
            const distanceKm = Number(haversineKm(lat, lng, h.lat, h.lng).toFixed(2));
            return {
              ...h,
              distanceKm,
              etaMinutes: Math.max(3, Math.round((distanceKm / 26) * 60)),
            };
          })
          .sort((a, b) => a.distanceKm - b.distanceKm);
        res.json({ hospitals: ranked });
      } catch (error) {
        console.error('Nearby hospitals error:', error);
        res.status(500).json({ error: 'Failed to rank nearby hospitals' });
      }
    },
  );

  // Hospital Referrals for an Incident
  app.get(
    '/api/v1/dispatch/:emergencyId/referrals',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (req: AuthRequest, res: Response) => {
      try {
        const rows = await db
          .select()
          .from(hospitalReferrals)
          .where(eq(hospitalReferrals.emergencyId, req.params.emergencyId))
          .orderBy(desc(hospitalReferrals.createdAt));
        res.json({ referrals: rows });
      } catch (error) {
        console.error('Get referrals error:', error);
        res.status(500).json({ error: 'Failed to load referrals' });
      }
    },
  );

  app.post(
    '/api/v1/dispatch/:emergencyId/referrals',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:assign'),
    async (req: AuthRequest, res: Response) => {
      try {
        const schema = z.object({
          hospitalId: z.string().uuid(),
          clinicalNotes: z.string().max(600).default('Pre-arrival clinical alert from Dispatch Centre'),
          expectedEtaMinutes: z.number().int().min(1).max(240).default(20),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid referral request' });
          return;
        }

        const [emRows, hospRows] = await Promise.all([
          db.select().from(emergencyRequests).where(eq(emergencyRequests.id, req.params.emergencyId)).limit(1),
          db.select().from(hospitals).where(eq(hospitals.id, parsed.data.hospitalId)).limit(1),
        ]);
        const em = emRows[0];
        const hosp = hospRows[0];
        if (!em || !hosp) {
          res.status(404).json({ error: 'Emergency or Hospital not found' });
          return;
        }

        const ambulanceId = em.assignedAmbulanceId;
        if (!ambulanceId) {
          res.status(400).json({ error: 'Assign an ambulance unit before creating a hospital pre-arrival referral.' });
          return;
        }

        const [referral] = await db
          .insert(hospitalReferrals)
          .values({
            emergencyId: em.id,
            hospitalId: hosp.id,
            ambulanceId,
            status: 'PENDING',
            clinicalNotes: parsed.data.clinicalNotes,
            expectedArrivalAt: new Date(Date.now() + parsed.data.expectedEtaMinutes * 60_000),
          })
          .returning();

        await db
          .update(emergencyRequests)
          .set({ targetHospitalId: hosp.id, updatedAt: new Date() })
          .where(eq(emergencyRequests.id, em.id));

        await db.insert(incidentEvents).values({
          emergencyId: em.id,
          eventType: 'HOSPITAL_REFERRAL_CREATED',
          fromStatus: em.status,
          toStatus: em.status,
          actorName: req.dbUser!.fullName || req.dbUser!.email,
          actorRole: req.activeRole ?? 'DISPATCHER',
          notes: `Pre-arrival referral dispatched to ${hosp.name} (${hosp.receivingStatus}).`,
        });

        await db
          .insert(dispatchNotificationLogs)
          .values({
            idempotencyKey: `ref-${referral.id}`,
            eventType: 'hospital.referral_created',
            emergencyId: em.id,
            channel: 'IN_APP',
            recipientRole: 'HOSPITAL_ADMIN',
            title: `Incoming Referral · ${em.referenceCode}`,
            body: `${em.category} (${em.patientCount} pt) arriving at ${hosp.name} in ~${parsed.data.expectedEtaMinutes} min.`,
            status: 'DELIVERED',
          })
          .onConflictDoNothing();

        emitBoth('hospital.referral_created', 'hospital:referral', referral, `emergency:${em.referenceCode}`);
        res.status(201).json({ referral, hospital: hosp });
      } catch (error) {
        console.error('Create referral error:', error);
        res.status(500).json({ error: 'Failed to create hospital referral' });
      }
    },
  );

  // Dispatch Nearby First Responder (Parallel Support Before Ambulance Arrival)
  app.post(
    '/api/v1/dispatch/:emergencyId/responders',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:assign'),
    async (req: AuthRequest, res: Response) => {
      try {
        const schema = z.object({ responderId: z.string().uuid() });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Valid responderId required' });
          return;
        }
        const [emRows, respRows] = await Promise.all([
          db.select().from(emergencyRequests).where(eq(emergencyRequests.id, req.params.emergencyId)).limit(1),
          db.select().from(firstResponders).where(eq(firstResponders.id, parsed.data.responderId)).limit(1),
        ]);
        if (!emRows[0] || !respRows[0]) {
          res.status(404).json({ error: 'Emergency or First Responder not found' });
          return;
        }
        if (respRows[0].verificationStatus !== 'VERIFIED') {
          res.status(403).json({ error: 'Cannot dispatch unverified first responder.' });
          return;
        }

        const [assignment] = await db
          .insert(responderAssignments)
          .values({
            responderId: respRows[0].id,
            emergencyId: emRows[0].id,
            status: 'NOTIFIED',
          })
          .returning();

        await db.insert(incidentEvents).values({
          emergencyId: emRows[0].id,
          eventType: 'FIRST_RESPONDER_DISPATCHED',
          fromStatus: emRows[0].status,
          toStatus: emRows[0].status,
          actorName: req.dbUser!.fullName || req.dbUser!.email,
          actorRole: req.activeRole ?? 'DISPATCHER',
          notes: `Alerted verified first responder ${respRows[0].fullName} (${respRows[0].qualification}).`,
        });

        emitBoth('emergency.updated', 'emergency:status', { emergencyId: emRows[0].id, responderAssignment: assignment }, `emergency:${emRows[0].referenceCode}`);
        res.status(201).json({ responderAssignment: assignment, responder: respRows[0] });
      } catch (error) {
        console.error('Responder dispatch error:', error);
        res.status(500).json({ error: 'Failed to dispatch first responder' });
      }
    },
  );

  // Unified Dispatch Communications Centre
  app.get(
    '/api/v1/dispatch/:emergencyId/messages',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (req: AuthRequest, res: Response) => {
      try {
        const messages = await db
          .select()
          .from(emergencyCommunications)
          .where(eq(emergencyCommunications.emergencyId, req.params.emergencyId))
          .orderBy(desc(emergencyCommunications.createdAt));
        res.json({
          messages,
          gatewayCapabilities: {
            inAppRealtime: true,
            clickToCall: true,
            termiiSmsConfigured: Boolean(process.env.TERMII_API_KEY && process.env.TERMII_API_KEY.trim()),
            fcmPushConfigured: Boolean(process.env.FCM_SERVER_KEY && process.env.FCM_SERVER_KEY.trim()),
            whatsappConfigured: Boolean(process.env.WHATSAPP_API_TOKEN && process.env.WHATSAPP_API_TOKEN.trim()),
          },
        });
      } catch (error) {
        console.error('Get messages error:', error);
        res.status(500).json({ error: 'Failed to load communications log' });
      }
    },
  );

  const commsSchema = z.object({
    channel: z.enum(['IN_APP', 'SMS', 'PUSH', 'WHATSAPP', 'CALL']).default('IN_APP'),
    recipientType: z.enum(['CALLER', 'AMBULANCE_CREW', 'HOSPITAL', 'FIRST_RESPONDER', 'SUPERVISOR']),
    recipientName: z.string().min(1).max(160),
    recipientContact: z.string().max(80).default(''),
    messageBody: z.string().min(1).max(1000),
  });

  async function recordCommunication(req: AuthRequest, res: Response) {
    try {
      const parsed = commsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid communication payload', details: parsed.error.flatten() });
        return;
      }

      const [em] = await db
        .select()
        .from(emergencyRequests)
        .where(eq(emergencyRequests.id, req.params.emergencyId))
        .limit(1);
      if (!em) {
        res.status(404).json({ error: 'Emergency not found' });
        return;
      }

      const { channel, recipientType, recipientName, recipientContact, messageBody } = parsed.data;
      let deliveryStatus = 'IN_APP_DELIVERED';
      let externalProviderRef = '';

      if (channel === 'CALL') {
        deliveryStatus = 'CALL_INITIATED';
      } else if (channel === 'SMS') {
        const termiiKey = process.env.TERMII_API_KEY?.trim();
        if (!termiiKey) {
          deliveryStatus = 'EXTERNAL_NOT_CONFIGURED';
          externalProviderRef = 'TERMII_API_KEY missing';
        } else {
          deliveryStatus = 'QUEUED_TERMII';
          externalProviderRef = `termii-${crypto.randomBytes(6).toString('hex')}`;
        }
      } else if (channel === 'PUSH') {
        deliveryStatus = process.env.FCM_SERVER_KEY?.trim() ? 'QUEUED_FCM' : 'EXTERNAL_NOT_CONFIGURED';
      } else if (channel === 'WHATSAPP') {
        deliveryStatus = process.env.WHATSAPP_API_TOKEN?.trim() ? 'QUEUED_WHATSAPP' : 'EXTERNAL_NOT_CONFIGURED';
      }

      const senderName = req.dbUser!.fullName || req.dbUser!.email;
      const [created] = await db
        .insert(emergencyCommunications)
        .values({
          emergencyId: em.id,
          channel,
          recipientType,
          recipientName,
          recipientContact,
          messageBody,
          deliveryStatus,
          externalProviderRef,
          senderName,
          senderRole: req.activeRole ?? 'DISPATCHER',
        })
        .returning();

      await db.insert(incidentEvents).values({
        emergencyId: em.id,
        eventType: 'COMMUNICATION_LOGGED',
        fromStatus: em.status,
        toStatus: em.status,
        actorName: senderName,
        actorRole: req.activeRole ?? 'DISPATCHER',
        notes: `[${channel}] to ${recipientType} (${recipientName}): ${deliveryStatus}`,
      });

      await db
        .insert(dispatchNotificationLogs)
        .values({
          idempotencyKey: `comm-${created.id}`,
          eventType: `comms.${channel.toLowerCase()}`,
          emergencyId: em.id,
          channel,
          recipientRole: recipientType,
          title: `${channel} to ${recipientName}`,
          body: messageBody.slice(0, 140),
          status: deliveryStatus,
        })
        .onConflictDoNothing();

      emitBoth('emergency.updated', 'emergency:status', { emergencyId: em.id, message: created }, `emergency:${em.referenceCode}`);
      res.status(201).json({ message: created });
    } catch (error) {
      console.error('Send dispatch message error:', error);
      res.status(500).json({ error: 'Failed to log communication' });
    }
  }

  app.post(
    '/api/v1/dispatch/:emergencyId/messages',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:assign'),
    (req, res) => recordCommunication(req as AuthRequest, res),
  );

  app.post(
    '/api/v1/dispatch/:emergencyId/notify',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:assign'),
    (req, res) => recordCommunication(req as AuthRequest, res),
  );

  // Phase 4: Real Database-Backed Performance Analytics & Response Performance
  async function computeAnalytics(req: AuthRequest) {
    const range = String(req.query.range || '30d');
    const { from, to } = getDateWindow(
      range,
      req.query.startDate ? String(req.query.startDate) : undefined,
      req.query.endDate ? String(req.query.endDate) : undefined,
    );

    const [allEmergencies, allAssignments, fleet, allProviders] = await Promise.all([
      db.select().from(emergencyRequests).orderBy(desc(emergencyRequests.createdAt)),
      db.select().from(emergencyAssignments),
      loadEnrichedFleet(),
      db.select().from(providers),
    ]);

    const scoped = allEmergencies.filter((em) => {
      const t = new Date(em.createdAt).getTime();
      return t >= from.getTime() && t <= to.getTime();
    });

    const catCounts = new Map<string, number>();
    const priorityCounts = new Map<string, number>();
    const statusCounts = new Map<string, number>();
    const dailyMap = new Map<string, { date: string; total: number; critical: number; completed: number }>();

    for (const em of scoped) {
      catCounts.set(em.category, (catCounts.get(em.category) ?? 0) + 1);
      priorityCounts.set(em.priority, (priorityCounts.get(em.priority) ?? 0) + 1);
      statusCounts.set(em.status, (statusCounts.get(em.status) ?? 0) + 1);
      const dayKey = new Date(em.createdAt).toISOString().slice(0, 10);
      const cur = dailyMap.get(dayKey) ?? { date: dayKey, total: 0, critical: 0, completed: 0 };
      cur.total += 1;
      if (em.priority === 'CRITICAL') cur.critical += 1;
      if (['HANDOVER_COMPLETED', 'CLOSED'].includes(em.status)) cur.completed += 1;
      dailyMap.set(dayKey, cur);
    }

    const ackDurations: number[] = [];
    const arrivalDurations: number[] = [];
    const totalDurations: number[] = [];

    for (const em of scoped) {
      const assign = allAssignments.find((a) => a.emergencyId === em.id && a.status === 'ACCEPTED');
      const ack = parseDurationMs(em.createdAt, em.acknowledgedAt) ?? parseDurationMs(em.createdAt, assign?.assignedAt);
      if (ack !== null) ackDurations.push(Number((ack / 60_000).toFixed(1)));
      const arr = parseDurationMs(em.createdAt, em.arrivedAtSceneAt);
      if (arr !== null) arrivalDurations.push(Number((arr / 60_000).toFixed(1)));
      const tot = parseDurationMs(em.createdAt, em.completedAt);
      if (tot !== null) totalDurations.push(Number((tot / 60_000).toFixed(1)));
    }

    const avg = (arr: number[]) => (arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)) : null);

    const providerStats = allProviders.map((p) => {
      const pAssigns = allAssignments.filter((a) => a.providerId === p.id);
      const accepted = pAssigns.filter((a) => a.status === 'ACCEPTED').length;
      const rejected = pAssigns.filter((a) => a.status === 'REJECTED').length;
      const timedOut = pAssigns.filter((a) => a.status === 'TIMED_OUT').length;
      return {
        providerId: p.id,
        businessName: p.businessName,
        territory: p.territory,
        verificationStatus: p.verificationStatus,
        totalAssignments: pAssigns.length,
        accepted,
        rejected,
        timedOut,
        acceptanceRate: pAssigns.length ? Number(((accepted / pAssigns.length) * 100).toFixed(1)) : p.acceptanceRate,
        rating: p.rating,
      };
    });

    const fleetBreakdown = {
      total: fleet.length,
      available: fleet.filter((a) => a.status === 'AVAILABLE').length,
      activeMission: fleet.filter((a) => ['ASSIGNED', 'EN_ROUTE', 'AT_SCENE', 'PATIENT_ONBOARD', 'TRANSPORTING', 'AT_HOSPITAL'].includes(a.status)).length,
      maintenance: fleet.filter((a) => a.status === 'MAINTENANCE').length,
      offlineOrStale: fleet.filter((a) => a.isGpsStale).length,
      utilisationRatePct: fleet.length
        ? Number(
            (
              (fleet.filter((a) =>
                ['ASSIGNED', 'EN_ROUTE', 'AT_SCENE', 'PATIENT_ONBOARD', 'TRANSPORTING', 'AT_HOSPITAL'].includes(a.status),
              ).length /
                fleet.length) *
              100
            ).toFixed(1),
          )
        : 0,
    };

    return {
      totalIncidents: scoped.length,
      responseBenchmarks: {
        avgAcknowledgementMinutes: avg(ackDurations),
        avgArrivalMinutes: avg(arrivalDurations),
        avgTotalIncidentMinutes: avg(totalDurations),
        acknowledgedSampleSize: ackDurations.length,
        arrivalSampleSize: arrivalDurations.length,
      },
      volumeSeries: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
      categoryDistribution: Array.from(catCounts.entries()).map(([category, countVal]) => ({ category, count: countVal })),
      priorityDistribution: Array.from(priorityCounts.entries()).map(([priority, countVal]) => ({ priority, count: countVal })),
      statusDistribution: Array.from(statusCounts.entries()).map(([status, countVal]) => ({ status, count: countVal })),
      providerPerformance: providerStats,
      fleetBreakdown,
    };
  }

  app.get(
    '/api/v1/dispatch/analytics',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (req: AuthRequest, res: Response) => {
      try {
        const analytics = await computeAnalytics(req);
        res.json(analytics);
      } catch (error) {
        console.error('Analytics error:', error);
        res.status(500).json({ error: 'Failed to compute dispatch analytics' });
      }
    },
  );

  app.get(
    '/api/v1/dispatch/response-performance',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (req: AuthRequest, res: Response) => {
      try {
        const analytics = await computeAnalytics(req);
        res.json({
          responseBenchmarks: analytics.responseBenchmarks,
          providerPerformance: analytics.providerPerformance,
          fleetBreakdown: analytics.fleetBreakdown,
        });
      } catch (error) {
        console.error('Response performance error:', error);
        res.status(500).json({ error: 'Failed to load response performance' });
      }
    },
  );

  // Geographic Coverage Heatmap & Anonymised Coverage Gaps
  app.get(
    '/api/v1/dispatch/coverage-heatmap',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (_req: AuthRequest, res: Response) => {
      try {
        const [allEmergencies, fleet] = await Promise.all([db.select().from(emergencyRequests), loadEnrichedFleet()]);
        const availableUnits = fleet.filter((a) => a.status === 'AVAILABLE');

        const zones = new Map<
          string,
          {
            zoneKey: string;
            territory: string;
            lga: string;
            incidentCount: number;
            criticalCount: number;
            centroidLat: number;
            centroidLng: number;
            nearestAvailableKm: number | null;
            coverageStatus: 'COVERED' | 'THIN' | 'UNDERSERVED';
          }
        >();

        for (const em of allEmergencies) {
          const zoneKey = `${em.territory} · ${em.lga}`;
          const existing = zones.get(zoneKey);
          if (!existing) {
            zones.set(zoneKey, {
              zoneKey,
              territory: em.territory,
              lga: em.lga,
              incidentCount: 1,
              criticalCount: em.priority === 'CRITICAL' ? 1 : 0,
              centroidLat: Number(em.lat.toFixed(3)),
              centroidLng: Number(em.lng.toFixed(3)),
              nearestAvailableKm: null,
              coverageStatus: 'COVERED',
            });
          } else {
            const n = existing.incidentCount + 1;
            existing.centroidLat = Number(((existing.centroidLat * existing.incidentCount + em.lat) / n).toFixed(3));
            existing.centroidLng = Number(((existing.centroidLng * existing.incidentCount + em.lng) / n).toFixed(3));
            existing.incidentCount = n;
            if (em.priority === 'CRITICAL') existing.criticalCount += 1;
          }
        }

        const clusters = Array.from(zones.values()).map((z) => {
          let minKm: number | null = null;
          for (const amb of availableUnits) {
            const d = Number(haversineKm(z.centroidLat, z.centroidLng, amb.lat, amb.lng).toFixed(2));
            if (minKm === null || d < minKm) minKm = d;
          }
          const coverageStatus: 'COVERED' | 'THIN' | 'UNDERSERVED' =
            minKm === null || minKm > 10 ? 'UNDERSERVED' : minKm > 5 ? 'THIN' : 'COVERED';
          return { ...z, nearestAvailableKm: minKm, coverageStatus };
        });

        res.json({ clusters });
      } catch (error) {
        console.error('Coverage heatmap error:', error);
        res.status(500).json({ error: 'Failed to compute geographic coverage heatmap' });
      }
    },
  );

  // Standby Positioning Recommendations (Advisory — Human Operations Approval Required)
  app.get(
    '/api/v1/dispatch/standby-recommendations',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (_req: AuthRequest, res: Response) => {
      try {
        await ensureAdvancedDispatchSeedData();
        const rows = await db.select().from(standbyRecommendations).orderBy(desc(standbyRecommendations.demandScore));
        res.json({ recommendations: rows });
      } catch (error) {
        console.error('Standby recommendations error:', error);
        res.status(500).json({ error: 'Failed to load standby positioning recommendations' });
      }
    },
  );

  app.post(
    '/api/v1/dispatch/standby-recommendations/:id/decision',
    authenticateUser,
    requireActiveSession,
    requireRole('DISPATCH_SUPERVISOR', 'OPERATIONS_MANAGER', 'SUPER_ADMIN'),
    requirePermission('emergency:escalate'),
    async (req: AuthRequest, res: Response) => {
      try {
        const schema = z.object({ decision: z.enum(['APPROVED', 'DISMISSED']) });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Decision must be APPROVED or DISMISSED' });
          return;
        }
        const [updated] = await db
          .update(standbyRecommendations)
          .set({
            status: parsed.data.decision,
            reviewedBy: req.dbUser!.fullName || req.dbUser!.email,
            reviewedAt: new Date(),
          })
          .where(eq(standbyRecommendations.id, req.params.id))
          .returning();

        if (!updated) {
          res.status(404).json({ error: 'Recommendation not found' });
          return;
        }

        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: req.activeRole,
            action: `STANDBY_POSITION_${parsed.data.decision}`,
            targetEntity: 'StandbyRecommendation',
            targetId: updated.id,
            result: 'SUCCESS',
            details: { zoneName: updated.zoneName },
          },
          req,
        );
        res.json({ recommendation: updated });
      } catch (error) {
        console.error('Standby decision error:', error);
        res.status(500).json({ error: 'Failed to save standby decision' });
      }
    },
  );

  // Dispatcher Shifts & Shift Handovers
  app.get(
    '/api/v1/dispatch/shifts',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (_req: AuthRequest, res: Response) => {
      try {
        await ensureAdvancedDispatchSeedData();
        const shifts = await db.select().from(dispatcherShifts).orderBy(desc(dispatcherShifts.shiftStart));
        res.json({ shifts });
      } catch (error) {
        console.error('Get shifts error:', error);
        res.status(500).json({ error: 'Failed to load dispatcher shifts' });
      }
    },
  );

  app.post(
    '/api/v1/dispatch/shifts',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:assign'),
    async (req: AuthRequest, res: Response) => {
      try {
        const schema = z.object({
          dispatcherName: z.string().min(2).max(120).optional(),
          territory: z.string().min(2).max(100).default('Lagos'),
          shiftName: z.string().min(2).max(120),
          durationHours: z.number().int().min(1).max(24).default(8),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid shift payload' });
          return;
        }
        const now = new Date();
        const [created] = await db
          .insert(dispatcherShifts)
          .values({
            dispatcherUserId: req.dbUser!.id,
            dispatcherName: parsed.data.dispatcherName || req.dbUser!.fullName,
            role: req.activeRole ?? 'DISPATCHER',
            territory: parsed.data.territory,
            shiftName: parsed.data.shiftName,
            shiftStart: now,
            shiftEnd: new Date(now.getTime() + parsed.data.durationHours * 3600_000),
            attendanceStatus: 'ACTIVE',
          })
          .returning();
        res.status(201).json({ shift: created });
      } catch (error) {
        console.error('Create shift error:', error);
        res.status(500).json({ error: 'Failed to log dispatcher shift' });
      }
    },
  );

  app.get(
    '/api/v1/dispatch/handover',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (_req: AuthRequest, res: Response) => {
      try {
        const [handovers, allEmergencies, allAssignments, allReferrals] = await Promise.all([
          db.select().from(dispatcherHandovers).orderBy(desc(dispatcherHandovers.createdAt)).limit(20),
          db.select().from(emergencyRequests),
          db.select().from(emergencyAssignments),
          db.select().from(hospitalReferrals),
        ]);
        const closedSet = new Set(['CLOSED', 'CANCELLED', 'DUPLICATE', 'FALSE_ALARM', 'HANDOVER_COMPLETED']);
        const unresolved = allEmergencies.filter((e) => !closedSet.has(e.status));
        const liveSnapshot = {
          unresolvedCount: unresolved.length,
          pendingAssignmentsCount: allAssignments.filter((a) => a.status === 'PENDING_RESPONSE').length,
          escalatedCount: unresolved.filter((e) => e.status === 'ESCALATED' || e.priority === 'CRITICAL').length,
          pendingReferralsCount: allReferrals.filter((r) => r.status === 'PENDING').length,
        };
        res.json({ handovers, liveSnapshot });
      } catch (error) {
        console.error('Get handover error:', error);
        res.status(500).json({ error: 'Failed to load shift handovers' });
      }
    },
  );

  app.post(
    '/api/v1/dispatch/handover',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:assign'),
    async (req: AuthRequest, res: Response) => {
      try {
        const schema = z.object({
          incomingDispatcherName: z.string().min(2).max(120),
          territory: z.string().min(2).max(100).default('Lagos'),
          handoverNotes: z.string().min(3).max(2000),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Incoming dispatcher name and handover notes are required.' });
          return;
        }

        const [allEmergencies, allAssignments, allReferrals] = await Promise.all([
          db.select().from(emergencyRequests),
          db.select().from(emergencyAssignments),
          db.select().from(hospitalReferrals),
        ]);

        const closedSet = new Set(['CLOSED', 'CANCELLED', 'DUPLICATE', 'FALSE_ALARM', 'HANDOVER_COMPLETED']);
        const unresolved = allEmergencies.filter((e) => !closedSet.has(e.status));
        const pendingAssigns = allAssignments.filter((a) => a.status === 'PENDING_RESPONSE');
        const escalated = unresolved.filter((e) => e.status === 'ESCALATED' || e.priority === 'CRITICAL');
        const pendingRefs = allReferrals.filter((r) => r.status === 'PENDING');

        const [created] = await db
          .insert(dispatcherHandovers)
          .values({
            outgoingDispatcherName: req.dbUser!.fullName || req.dbUser!.email,
            incomingDispatcherName: parsed.data.incomingDispatcherName,
            territory: parsed.data.territory,
            unresolvedCount: unresolved.length,
            pendingAssignmentsCount: pendingAssigns.length,
            escalatedCount: escalated.length,
            pendingReferralsCount: pendingRefs.length,
            handoverNotes: parsed.data.handoverNotes,
            snapshotJson: {
              unresolvedRefs: unresolved.slice(0, 10).map((e) => ({
                referenceCode: e.referenceCode,
                priority: e.priority,
                status: e.status,
              })),
            },
            status: 'PENDING_ACKNOWLEDGEMENT',
          })
          .returning();

        emitBoth('dispatch.shift_handover', 'dispatch.shift_handover', created);
        res.status(201).json({ handover: created });
      } catch (error) {
        console.error('Create handover error:', error);
        res.status(500).json({ error: 'Failed to submit shift handover report' });
      }
    },
  );

  app.post(
    '/api/v1/dispatch/handover/:id/acknowledge',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:assign'),
    async (req: AuthRequest, res: Response) => {
      try {
        const [updated] = await db
          .update(dispatcherHandovers)
          .set({
            status: 'ACKNOWLEDGED',
            acknowledgedBy: req.dbUser!.fullName || req.dbUser!.email,
            acknowledgedAt: new Date(),
          })
          .where(eq(dispatcherHandovers.id, req.params.id))
          .returning();
        if (!updated) {
          res.status(404).json({ error: 'Handover report not found' });
          return;
        }
        emitBoth('dispatch.shift_handover', 'dispatch.shift_handover', updated);
        res.json({ handover: updated });
      } catch (error) {
        console.error('Acknowledge handover error:', error);
        res.status(500).json({ error: 'Failed to acknowledge shift handover' });
      }
    },
  );

  // Phase 5: Mass Casualty Incident (MCI) Command Mode
  app.get(
    '/api/v1/dispatch/mass-casualty',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (_req: AuthRequest, res: Response) => {
      try {
        const [incidents, patients] = await Promise.all([
          db.select().from(massCasualtyIncidents).orderBy(desc(massCasualtyIncidents.createdAt)),
          db.select().from(massCasualtyPatients).orderBy(desc(massCasualtyPatients.createdAt)),
        ]);
        const patientsByIncident = new Map<string, Array<typeof massCasualtyPatients.$inferSelect>>();
        for (const p of patients) {
          const list = patientsByIncident.get(p.incidentId) ?? [];
          list.push(p);
          patientsByIncident.set(p.incidentId, list);
        }
        res.json({
          incidents: incidents.map((inc) => ({
            ...inc,
            patients: patientsByIncident.get(inc.id) ?? [],
          })),
        });
      } catch (error) {
        console.error('Get MCI error:', error);
        res.status(500).json({ error: 'Failed to load mass casualty incidents' });
      }
    },
  );

  app.post(
    '/api/v1/dispatch/mass-casualty',
    authenticateUser,
    requireActiveSession,
    requireRole('DISPATCH_SUPERVISOR', 'OPERATIONS_MANAGER', 'SUPER_ADMIN'),
    requirePermission('emergency:escalate'),
    async (req: AuthRequest, res: Response) => {
      try {
        const schema = z.object({
          title: z.string().min(3).max(160),
          location: z.string().min(3).max(240),
          territory: z.string().min(2).max(80).default('Lagos'),
          lat: z.number().default(6.4541),
          lng: z.number().default(3.4284),
          estimatedPatients: z.number().int().min(2).max(500).default(6),
          stagingArea: z.string().min(2).max(160).default('Primary Triage Perimeter'),
          notes: z.string().max(1000).default(''),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid MCI declaration payload', details: parsed.error.flatten() });
          return;
        }
        const incidentCode = `MCI-${Math.floor(1000 + Math.random() * 8999)}`;
        const [created] = await db
          .insert(massCasualtyIncidents)
          .values({
            incidentCode,
            ...parsed.data,
            commanderName: req.dbUser!.fullName || req.dbUser!.email,
            status: 'ACTIVE',
          })
          .returning();

        await recordSecurityAudit(
          {
            userId: req.dbUser!.id,
            actorEmail: req.dbUser!.email,
            actorRole: req.activeRole,
            action: 'MASS_CASUALTY_DECLARED',
            targetEntity: 'MassCasualtyIncident',
            targetId: created.id,
            result: 'SUCCESS',
            details: { incidentCode, estimatedPatients: parsed.data.estimatedPatients },
          },
          req,
        );
        emitBoth('dispatch.escalated', 'emergency:escalated', { mci: created });
        res.status(201).json({ incident: { ...created, patients: [] } });
      } catch (error) {
        console.error('Create MCI error:', error);
        res.status(500).json({ error: 'Failed to declare Mass Casualty Incident' });
      }
    },
  );

  app.post(
    '/api/v1/dispatch/mass-casualty/:id/patients',
    authenticateUser,
    requireActiveSession,
    requireRole('DISPATCH_SUPERVISOR', 'OPERATIONS_MANAGER', 'SUPER_ADMIN'),
    requirePermission('emergency:escalate'),
    async (req: AuthRequest, res: Response) => {
      try {
        const schema = z.object({
          tagCode: z.string().min(1).max(30),
          triageColor: z.enum(['RED', 'YELLOW', 'GREEN', 'BLACK']),
          ageGroup: z.enum(['INFANT', 'CHILD', 'ADULT', 'ELDERLY']).default('ADULT'),
          conditionSummary: z.string().max(300).default(''),
          assignedAmbulanceId: z.string().uuid().optional().nullable(),
          destinationHospitalId: z.string().uuid().optional().nullable(),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid MCI patient triage tag payload' });
          return;
        }
        const [inc] = await db
          .select()
          .from(massCasualtyIncidents)
          .where(eq(massCasualtyIncidents.id, req.params.id))
          .limit(1);
        if (!inc) {
          res.status(404).json({ error: 'Mass casualty incident not found' });
          return;
        }
        const [patient] = await db
          .insert(massCasualtyPatients)
          .values({
            incidentId: inc.id,
            tagCode: parsed.data.tagCode,
            triageColor: parsed.data.triageColor,
            ageGroup: parsed.data.ageGroup,
            conditionSummary: parsed.data.conditionSummary,
            assignedAmbulanceId: parsed.data.assignedAmbulanceId ?? null,
            destinationHospitalId: parsed.data.destinationHospitalId ?? null,
            status: parsed.data.assignedAmbulanceId ? 'EVACUATING' : 'AWAITING_EVACUATION',
          })
          .returning();
        res.status(201).json({ patient });
      } catch (error) {
        console.error('Add MCI patient error:', error);
        res.status(500).json({ error: 'Failed to log MCI triage patient' });
      }
    },
  );

  app.post(
    '/api/v1/dispatch/mass-casualty/:id/assign-resources',
    authenticateUser,
    requireActiveSession,
    requireRole('DISPATCH_SUPERVISOR', 'OPERATIONS_MANAGER', 'SUPER_ADMIN'),
    requirePermission('emergency:escalate'),
    async (req: AuthRequest, res: Response) => {
      try {
        const schema = z.object({
          ambulanceIds: z.array(z.string().uuid()).optional(),
          hospitalIds: z.array(z.string().uuid()).optional(),
          responderIds: z.array(z.string().uuid()).optional(),
          stagingArea: z.string().max(160).optional(),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid resource assignment payload' });
          return;
        }
        const [inc] = await db
          .select()
          .from(massCasualtyIncidents)
          .where(eq(massCasualtyIncidents.id, req.params.id))
          .limit(1);
        if (!inc) {
          res.status(404).json({ error: 'Mass casualty incident not found' });
          return;
        }

        const nextAmbs = Array.from(
          new Set([...(Array.isArray(inc.assignedAmbulanceIdsJson) ? (inc.assignedAmbulanceIdsJson as string[]) : []), ...(parsed.data.ambulanceIds ?? [])]),
        );
        const nextHosps = Array.from(
          new Set([...(Array.isArray(inc.participatingHospitalIdsJson) ? (inc.participatingHospitalIdsJson as string[]) : []), ...(parsed.data.hospitalIds ?? [])]),
        );
        const nextResps = Array.from(
          new Set([...(Array.isArray(inc.assignedResponderIdsJson) ? (inc.assignedResponderIdsJson as string[]) : []), ...(parsed.data.responderIds ?? [])]),
        );

        const [updated] = await db
          .update(massCasualtyIncidents)
          .set({
            assignedAmbulanceIdsJson: nextAmbs,
            participatingHospitalIdsJson: nextHosps,
            assignedResponderIdsJson: nextResps,
            ...(parsed.data.stagingArea ? { stagingArea: parsed.data.stagingArea } : {}),
            updatedAt: new Date(),
          })
          .where(eq(massCasualtyIncidents.id, inc.id))
          .returning();

        res.json({ incident: updated });
      } catch (error) {
        console.error('Assign MCI resources error:', error);
        res.status(500).json({ error: 'Failed to assign MCI resources' });
      }
    },
  );

  app.patch(
    '/api/v1/dispatch/mass-casualty/:id/status',
    authenticateUser,
    requireActiveSession,
    requireRole('DISPATCH_SUPERVISOR', 'OPERATIONS_MANAGER', 'SUPER_ADMIN'),
    requirePermission('emergency:escalate'),
    async (req: AuthRequest, res: Response) => {
      try {
        const schema = z.object({ status: z.enum(['ACTIVE', 'CONTAINED', 'CLOSED']) });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid MCI status' });
          return;
        }
        const [updated] = await db
          .update(massCasualtyIncidents)
          .set({ status: parsed.data.status, updatedAt: new Date() })
          .where(eq(massCasualtyIncidents.id, req.params.id))
          .returning();
        if (!updated) {
          res.status(404).json({ error: 'MCI not found' });
          return;
        }
        res.json({ incident: updated });
      } catch (error) {
        console.error('MCI status error:', error);
        res.status(500).json({ error: 'Failed to update MCI status' });
      }
    },
  );

  // Notification Logs & Automated Alerts Feed
  app.get(
    '/api/v1/dispatch/notifications',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (_req: AuthRequest, res: Response) => {
      try {
        await ensureAdvancedDispatchSeedData();
        const [logs, fleet, allAssignments] = await Promise.all([
          db.select().from(dispatchNotificationLogs).orderBy(desc(dispatchNotificationLogs.createdAt)).limit(60),
          loadEnrichedFleet(),
          db.select().from(emergencyAssignments).where(eq(emergencyAssignments.status, 'PENDING_RESPONSE')),
        ]);

        const alerts: Array<{ id: string; severity: 'CRITICAL' | 'WARNING' | 'INFO'; title: string; detail: string }> = [];
        for (const a of allAssignments) {
          const secsLeft = Math.round((new Date(a.timeoutAt).getTime() - Date.now()) / 1000);
          if (secsLeft <= 45) {
            alerts.push({
              id: `pending-${a.id}`,
              severity: 'CRITICAL',
              title: 'Pending Ambulance Confirmation Expiring',
              detail: `Attempt #${a.attemptNumber} has ${Math.max(0, secsLeft)}s left before timeout.`,
            });
          }
        }
        for (const amb of fleet) {
          if (amb.readinessAlerts.length > 0) {
            alerts.push({
              id: `fleet-${amb.id}`,
              severity: amb.connectivityStatus === 'OFFLINE' ? 'CRITICAL' : 'WARNING',
              title: `Fleet Readiness Alert · ${amb.unitCode}`,
              detail: amb.readinessAlerts.join(' · '),
            });
          }
        }

        res.json({ logs, liveAlerts: alerts });
      } catch (error) {
        console.error('Dispatch notifications error:', error);
        res.status(500).json({ error: 'Failed to load dispatch notifications' });
      }
    },
  );

  // Global Dispatch Command Search
  app.get(
    '/api/v1/dispatch/search',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (req: AuthRequest, res: Response) => {
      try {
        const q = String(req.query.q || '').trim().toLowerCase();
        if (!q) {
          res.json({ emergencies: [], ambulances: [], hospitals: [], responders: [], assignments: [] });
          return;
        }

        const [allEmergencies, fleet, allHospitals, allResponders, allAssignments] = await Promise.all([
          db.select().from(emergencyRequests).orderBy(desc(emergencyRequests.createdAt)).limit(100),
          loadEnrichedFleet(),
          db.select().from(hospitals),
          db.select().from(firstResponders),
          db.select().from(emergencyAssignments).orderBy(desc(emergencyAssignments.assignedAt)).limit(100),
        ]);

        res.json({
          emergencies: allEmergencies
            .filter((e) =>
              `${e.referenceCode} ${e.callerName} ${e.callerPhone} ${e.addressText} ${e.category}`
                .toLowerCase()
                .includes(q),
            )
            .slice(0, 12)
            .map(({ guestTrackingToken: _t, ...safe }) => safe),
          ambulances: fleet
            .filter((a) =>
              `${a.unitCode} ${a.registrationNumber} ${a.baseLocation} ${a.providerName}`.toLowerCase().includes(q),
            )
            .slice(0, 12),
          hospitals: allHospitals
            .filter((h) => `${h.name} ${h.address} ${h.territory}`.toLowerCase().includes(q))
            .slice(0, 12),
          responders: allResponders
            .filter((r) => `${r.fullName} ${r.territory} ${r.qualification}`.toLowerCase().includes(q))
            .slice(0, 8),
          assignments: allAssignments.filter((a) => `${a.dispatcherName} ${a.status}`.toLowerCase().includes(q)).slice(0, 8),
        });
      } catch (error) {
        console.error('Dispatch search error:', error);
        res.status(500).json({ error: 'Failed to execute dispatch search' });
      }
    },
  );

  // Phase 5: Non-Diagnostic AI Dispatch Copilot (Gemini Interactions API, Server-Side Only, PII-Minimised)
  app.post(
    '/api/v1/dispatch/copilot',
    authenticateUser,
    requireActiveSession,
    requireRole(...DISPATCH_ROLES),
    requirePermission('emergency:read_all'),
    async (req: AuthRequest, res: Response) => {
      try {
        const apiKey = process.env.GEMINI_API_KEY?.trim();
        if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
          res.status(503).json({
            error: 'AI Dispatch Copilot is unavailable because GEMINI_API_KEY is not configured on the server.',
          });
          return;
        }

        const schema = z.object({
          emergencyId: z.string().uuid(),
          dispatcherQuestion: z.string().max(400).optional().default(''),
        });
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Valid emergencyId is required for AI Copilot briefing.' });
          return;
        }

        const [emRows, triageRows, fleet, allHospitals] = await Promise.all([
          db.select().from(emergencyRequests).where(eq(emergencyRequests.id, parsed.data.emergencyId)).limit(1),
          db.select().from(emergencyTriageAssessments).where(eq(emergencyTriageAssessments.emergencyId, parsed.data.emergencyId)).limit(1),
          loadEnrichedFleet(),
          db.select().from(hospitals),
        ]);

        const em = emRows[0];
        if (!em) {
          res.status(404).json({ error: 'Emergency not found' });
          return;
        }

        const matching = evaluateAmbulanceMatching(em, fleet);
        const nearbyHospitals = allHospitals
          .map((h) => ({
            name: h.name,
            receivingStatus: h.receivingStatus,
            icuBedsAvailable: h.icuBedsAvailable,
            maternityBedsAvailable: h.maternityBedsAvailable,
            neonatalBedsAvailable: h.neonatalBedsAvailable,
            distanceKm: Number(haversineKm(em.lat, em.lng, h.lat, h.lng).toFixed(1)),
          }))
          .sort((a, b) => a.distanceKm - b.distanceKm)
          .slice(0, 4);

        // Strict PII minimisation: exclude caller name, caller phone, exact house address
        const anonymizedBrief = {
          referenceCode: em.referenceCode,
          category: em.category,
          priority: em.priority,
          patientCount: em.patientCount,
          corridorZone: `${em.territory} (${em.lga})`,
          currentStatus: em.status,
          triageSummary: triageRows[0]
            ? {
                consciousness: triageRows[0].consciousness,
                breathingStatus: triageRows[0].breathingStatus,
                severeBleeding: triageRows[0].severeBleeding,
                maternityStatus: triageRows[0].maternityStatus,
                ageGroup: triageRows[0].ageGroup,
                highRiskFlags: triageRows[0].highRiskFlagsJson,
              }
            : null,
          topAmbulanceCandidates: matching.candidates.slice(0, 3).map((c) => ({
            unitCode: c.unitCode,
            category: c.category,
            etaMinutes: c.etaMinutes,
            distanceKm: c.distanceKm,
            totalScore: c.totalScore,
          })),
          nearbyHospitals,
          dispatcherQuestion: parsed.data.dispatcherQuestion || 'Provide operational dispatch & hospital coordination brief.',
        };

        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });

        const responseJsonSchema = {
          type: 'object',
          properties: {
            operationalSummary: { type: 'string' },
            suggestedQuestionsForCaller: { type: 'array', items: { type: 'string' } },
            ambulanceSuitabilityNote: { type: 'string' },
            hospitalSuitabilityNote: { type: 'string' },
            escalationConsideration: { type: 'string' },
            handoverBriefDraft: { type: 'string' },
          },
          required: [
            'operationalSummary',
            'suggestedQuestionsForCaller',
            'ambulanceSuitabilityNote',
            'hospitalSuitabilityNote',
            'escalationConsideration',
            'handoverBriefDraft',
          ],
        };

        const interaction = await ai.interactions.create({
          model: 'gemini-4-hydrogen',
          system_instruction:
            'You are a non-diagnostic emergency logistics dispatch copilot for RapidAmbulance Nigeria. Summarise operational dispatch readiness, caller verification questions, ambulance capability fit, and receiving hospital capacity objectively. NEVER make a clinical diagnosis, NEVER override human dispatch judgement, and NEVER fabricate hospital beds or ETAs outside the provided JSON.',
          input: JSON.stringify(anonymizedBrief),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: responseJsonSchema,
          },
          store: false,
        });

        const textBlock = interaction.output_text?.trim() || '{}';
        const parsedAdvice = JSON.parse(textBlock);

        res.json({
          aiAssisted: true,
          nonDiagnostic: true,
          humanReviewRequired: true,
          disclaimer: 'AI-assisted operational decision support only — not medical diagnosis. Dispatcher review required.',
          briefing: parsedAdvice,
        });
      } catch (error) {
        console.error('AI Dispatch Copilot error:', error);
        res.status(502).json({
          error: 'AI Dispatch Copilot could not complete request. Continue using deterministic matching rules.',
        });
      }
    },
  );
}
