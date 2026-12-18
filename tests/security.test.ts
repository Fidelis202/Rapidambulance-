import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import { io as ioClient } from 'socket.io-client';
import { createRapidApp } from '../server.ts';
import { db } from '../src/db/index.ts';
import {
  ambulanceLocations,
  ambulances,
  auditLogs,
  corporateAccounts,
  corporateEmployees,
  driverTrackingSessions,
  emergencyChannelLogs,
  emergencyRequests,
  familyGroups,
  gpsDevices,
  gpsLocationHistory,
  hospitalReferrals,
  hospitals,
  locationDiscrepancies,
  massCasualtyIncidents,
  providers,
  rapidIdAccessLogs,
  rapidIds,
  trackingDeviceHealth,
  trackingWebhookEvents,
  userSessions,
  users,
  vehicleInspections,
} from '../src/db/schema.ts';
import {
  buildBreadcrumbs,
  findMatchingNavItem,
  getAuthorizedNavItems,
  groupNavItems,
  isValidPortalPathname,
  PORTAL_NAVIGATION_CONFIG,
} from '../src/lib/navigation.ts';
import {
  canRoleAccessPortal,
  getPortalFromPathname,
  ROLE_DEFINITIONS,
  type PortalKey,
  type RoleKey,
} from '../src/lib/rbac.ts';
import { evaluateAmbulanceMatching } from '../src/server/dispatchEngine.ts';
import { hashPassword } from '../src/server/session.ts';

describe('RapidAmbulance Security, RBAC & Multi-Tenant Portal Isolation', () => {
  const { server } = createRapidApp();
  let baseUrl = '';

  const runSuffix = crypto.randomBytes(4).toString('hex');
  const testUserIds: string[] = [];
  const testProviderIds: string[] = [];
  const testAmbulanceIds: string[] = [];
  const testHospitalIds: string[] = [];
  const testReferralIds: string[] = [];
  const testCorporateIds: string[] = [];
  const testEmployeeIds: string[] = [];
  const testEmergencyIds: string[] = [];
  const testMciIds: string[] = [];
  const testChannelLogIds: string[] = [];
  const testInspectionIds: string[] = [];
  const testGpsDeviceRefs: string[] = [];

  const testPassword = 'TestSecure#Password2026!';
  const pwHash = hashPassword(testPassword);

  const emails = {
    superAdmin: `sec-admin-${runSuffix}@rapid.test`,
    dispatcher: `sec-disp-${runSuffix}@rapid.test`,
    supervisor: `sec-sup-${runSuffix}@rapid.test`,
    patientA: `sec-pata-${runSuffix}@rapid.test`,
    patientB: `sec-patb-${runSuffix}@rapid.test`,
    providerA: `sec-prova-${runSuffix}@rapid.test`,
    providerB: `sec-provb-${runSuffix}@rapid.test`,
    hospitalA: `sec-hospa-${runSuffix}@rapid.test`,
    hospitalB: `sec-hospb-${runSuffix}@rapid.test`,
    corpAAdmin: `sec-corpa-${runSuffix}@rapid.test`,
    corpBAdmin: `sec-corpb-${runSuffix}@rapid.test`,
    corpAEmp: `sec-corpaemp-${runSuffix}@rapid.test`,
  };

  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  async function api(
    method: string,
    path: string,
    token?: string,
    body?: unknown,
  ): Promise<{ status: number; data: Record<string, any> }> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'RapidAmbulance',
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data: Record<string, any> = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    return { status: res.status, data };
  }

  async function loginAs(email: string): Promise<string> {
    const res = await api('POST', '/api/v1/auth/login', undefined, {
      email,
      password: testPassword,
    });
    assert.equal(res.status, 200, `Login failed for ${email}: ${JSON.stringify(res.data)}`);
    assert.ok(res.data.sessionToken, 'Expected signed sessionToken on login');
    return res.data.sessionToken as string;
  }

  before(async () => {
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    // Seed isolated test organisations (Provider A/B, Hospital A/B, Corp A/B)
    const [provA] = await db
      .insert(providers)
      .values({
        businessName: `Test Provider Alpha ${runSuffix}`,
        contactPerson: 'Alpha Lead',
        phone: '+2348000000101',
        email: emails.providerA,
        officeAddress: 'Ikoyi Test Road',
        territory: 'Lagos',
        verificationStatus: 'APPROVED',
      })
      .returning();
    const [provB] = await db
      .insert(providers)
      .values({
        businessName: `Test Provider Beta ${runSuffix}`,
        contactPerson: 'Beta Lead',
        phone: '+2348000000102',
        email: emails.providerB,
        officeAddress: 'Lekki Test Road',
        territory: 'Lagos',
        verificationStatus: 'APPROVED',
      })
      .returning();
    testProviderIds.push(provA.id, provB.id);
    ids.provA = provA.id;
    ids.provB = provB.id;

    const [ambA] = await db
      .insert(ambulances)
      .values({
        unitCode: `TA-${runSuffix.slice(0, 4)}`,
        registrationNumber: `TA-REG-${runSuffix}`,
        makeModel: 'Test Sprinter ALS',
        ownershipType: 'THIRD_PARTY',
        providerId: provA.id,
        category: 'ALS',
        baseLocation: 'Ikoyi',
        lat: 6.454,
        lng: 3.434,
        status: 'AVAILABLE',
      })
      .returning();
    const [ambB] = await db
      .insert(ambulances)
      .values({
        unitCode: `TB-${runSuffix.slice(0, 4)}`,
        registrationNumber: `TB-REG-${runSuffix}`,
        makeModel: 'Test Hiace BLS',
        ownershipType: 'THIRD_PARTY',
        providerId: provB.id,
        category: 'BLS',
        baseLocation: 'Lekki',
        lat: 6.447,
        lng: 3.472,
        status: 'AVAILABLE',
      })
      .returning();
    testAmbulanceIds.push(ambA.id, ambB.id);
    ids.ambA = ambA.id;
    ids.ambB = ambB.id;

    const [hospA] = await db
      .insert(hospitals)
      .values({
        name: `Test Hospital Alpha ${runSuffix}`,
        territory: 'Lagos',
        address: '10 Alpha Ave',
        phone: '+2348000000201',
        emergencyContact: '+2348000000201',
        lat: 6.45,
        lng: 3.42,
        verificationStatus: 'VERIFIED',
        receivingStatus: 'RECEIVING',
      })
      .returning();
    const [hospB] = await db
      .insert(hospitals)
      .values({
        name: `Test Hospital Beta ${runSuffix}`,
        territory: 'Lagos',
        address: '20 Beta Ave',
        phone: '+2348000000202',
        emergencyContact: '+2348000000202',
        lat: 6.44,
        lng: 3.48,
        verificationStatus: 'VERIFIED',
        receivingStatus: 'RECEIVING',
      })
      .returning();
    testHospitalIds.push(hospA.id, hospB.id);
    ids.hospA = hospA.id;
    ids.hospB = hospB.id;

    const [corpA] = await db
      .insert(corporateAccounts)
      .values({
        companyName: `Test Corp Alpha ${runSuffix}`,
        industry: 'Finance',
        contactPerson: 'HR Alpha',
        email: emails.corpAAdmin,
        phone: '+2348000000301',
        locationsSummary: 'Victoria Island',
        planTier: 'ENTERPRISE',
        status: 'ACTIVE',
      })
      .returning();
    const [corpB] = await db
      .insert(corporateAccounts)
      .values({
        companyName: `Test Corp Beta ${runSuffix}`,
        industry: 'Telecom',
        contactPerson: 'HR Beta',
        email: emails.corpBAdmin,
        phone: '+2348000000302',
        locationsSummary: 'Ikeja',
        planTier: 'ENTERPRISE',
        status: 'ACTIVE',
      })
      .returning();
    testCorporateIds.push(corpA.id, corpB.id);
    ids.corpA = corpA.id;
    ids.corpB = corpB.id;

    const [empB] = await db
      .insert(corporateEmployees)
      .values({
        corporateId: corpB.id,
        fullName: `Beta Confidential Staff ${runSuffix}`,
        email: `secret-beta-${runSuffix}@corp-b.test`,
        department: 'Executive',
        employeeCode: 'BETA-001',
      })
      .returning();
    testEmployeeIds.push(empB.id);

    // Seed isolated test users
    const userSpecs = [
      { key: 'superAdmin', email: emails.superAdmin, role: 'SUPER_ADMIN', orgId: null, orgType: '' },
      { key: 'dispatcher', email: emails.dispatcher, role: 'DISPATCHER', orgId: null, orgType: '' },
      { key: 'supervisor', email: emails.supervisor, role: 'DISPATCH_SUPERVISOR', orgId: null, orgType: '' },
      { key: 'patientA', email: emails.patientA, role: 'PATIENT', orgId: null, orgType: '' },
      { key: 'patientB', email: emails.patientB, role: 'PATIENT', orgId: null, orgType: '' },
      { key: 'providerA', email: emails.providerA, role: 'AMBULANCE_PROVIDER_OWNER', orgId: provA.id, orgType: 'PROVIDER' },
      { key: 'providerB', email: emails.providerB, role: 'AMBULANCE_PROVIDER_OWNER', orgId: provB.id, orgType: 'PROVIDER' },
      { key: 'hospitalA', email: emails.hospitalA, role: 'HOSPITAL_ADMIN', orgId: hospA.id, orgType: 'HOSPITAL' },
      { key: 'hospitalB', email: emails.hospitalB, role: 'HOSPITAL_ADMIN', orgId: hospB.id, orgType: 'HOSPITAL' },
      { key: 'corpAAdmin', email: emails.corpAAdmin, role: 'CORPORATE_ADMIN', orgId: corpA.id, orgType: 'CORPORATE' },
      { key: 'corpBAdmin', email: emails.corpBAdmin, role: 'CORPORATE_ADMIN', orgId: corpB.id, orgType: 'CORPORATE' },
      { key: 'corpAEmp', email: emails.corpAEmp, role: 'CORPORATE_EMPLOYEE', orgId: corpA.id, orgType: 'CORPORATE' },
    ];

    for (const spec of userSpecs) {
      const [u] = await db
        .insert(users)
        .values({
          uid: `test_${spec.key}_${runSuffix}`,
          email: spec.email,
          fullName: `Test ${spec.key}`,
          phone: '+2348000000000',
          passwordHash: pwHash,
          role: spec.role,
          organisationId: spec.orgId,
          organisationType: spec.orgType,
          accountStatus: 'ACTIVE',
          verificationStatus: 'VERIFIED',
        })
        .returning();
      testUserIds.push(u.id);
      ids[spec.key] = u.id;
      tokens[spec.key] = await loginAs(spec.email);
    }

    // Create emergency owned by Patient B and referral belonging to Hospital B
    const [emB] = await db
      .insert(emergencyRequests)
      .values({
        referenceCode: `RA-SEC-${runSuffix.toUpperCase()}`,
        callerName: 'Patient B Private Caller',
        callerPhone: '+2348099999999',
        patientUserId: ids.patientB,
        guestTrackingToken: `tok-${runSuffix}`,
        category: 'Cardiac emergency',
        patientCount: 1,
        priority: 'CRITICAL',
        addressText: 'Private Residence, Victoria Island',
        lat: 6.428,
        lng: 3.421,
        status: 'ASSIGNED',
        assignedAmbulanceId: ambB.id,
        targetHospitalId: hospB.id,
      })
      .returning();
    testEmergencyIds.push(emB.id);
    ids.emB = emB.id;
    ids.emBRef = emB.referenceCode;
    ids.emBToken = emB.guestTrackingToken;

    const [refB] = await db
      .insert(hospitalReferrals)
      .values({
        emergencyId: emB.id,
        hospitalId: hospB.id,
        ambulanceId: ambB.id,
        status: 'PENDING',
        clinicalNotes: 'Hospital B confidential ER referral',
      })
      .returning();
    testReferralIds.push(refB.id);
    ids.refB = refB.id;
  });

  after(async () => {
    try {
      if (testGpsDeviceRefs.length) {
        await db.delete(trackingWebhookEvents).where(inArray(trackingWebhookEvents.deviceRef, testGpsDeviceRefs));
        await db.delete(gpsDevices).where(inArray(gpsDevices.deviceRef, testGpsDeviceRefs));
      }
      if (testAmbulanceIds.length) {
        await db.delete(trackingDeviceHealth).where(inArray(trackingDeviceHealth.ambulanceId, testAmbulanceIds));
        await db.delete(locationDiscrepancies).where(inArray(locationDiscrepancies.ambulanceId, testAmbulanceIds));
        await db.delete(ambulanceLocations).where(inArray(ambulanceLocations.ambulanceId, testAmbulanceIds));
        await db.delete(driverTrackingSessions).where(inArray(driverTrackingSessions.ambulanceId, testAmbulanceIds));
        await db.delete(gpsLocationHistory).where(inArray(gpsLocationHistory.ambulanceId, testAmbulanceIds));
      }
      if (testInspectionIds.length) {
        await db.delete(vehicleInspections).where(inArray(vehicleInspections.id, testInspectionIds));
      }
      if (testChannelLogIds.length) {
        await db.delete(emergencyChannelLogs).where(inArray(emergencyChannelLogs.id, testChannelLogIds));
      }
      if (testMciIds.length) {
        await db.delete(massCasualtyIncidents).where(inArray(massCasualtyIncidents.id, testMciIds));
      }
      if (testReferralIds.length) {
        await db.delete(hospitalReferrals).where(inArray(hospitalReferrals.id, testReferralIds));
      }
      if (testEmergencyIds.length) {
        await db.delete(emergencyRequests).where(inArray(emergencyRequests.id, testEmergencyIds));
      }
      if (testEmployeeIds.length) {
        await db.delete(corporateEmployees).where(inArray(corporateEmployees.id, testEmployeeIds));
      }
      if (testAmbulanceIds.length) {
        await db.delete(ambulances).where(inArray(ambulances.id, testAmbulanceIds));
      }
      if (testProviderIds.length) {
        await db.delete(providers).where(inArray(providers.id, testProviderIds));
      }
      if (testHospitalIds.length) {
        await db.delete(hospitals).where(inArray(hospitals.id, testHospitalIds));
      }
      if (testCorporateIds.length) {
        await db.delete(corporateAccounts).where(inArray(corporateAccounts.id, testCorporateIds));
      }
      if (testUserIds.length) {
        await db.delete(userSessions).where(inArray(userSessions.userId, testUserIds));
        await db.delete(auditLogs).where(inArray(auditLogs.userId, testUserIds));
        await db.delete(users).where(inArray(users.id, testUserIds));
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('UI portal helper strictly restricts each role to its authorised portal', () => {
    assert.equal(getPortalFromPathname('/admin/users'), 'admin');
    assert.equal(getPortalFromPathname('/provider/earnings'), 'provider');
    assert.equal(canRoleAccessPortal('PATIENT', 'admin'), false);
    assert.equal(canRoleAccessPortal('PATIENT', 'dispatch'), false);
    assert.equal(canRoleAccessPortal('PATIENT', 'provider'), false);
    assert.equal(canRoleAccessPortal('PATIENT', 'hospital'), false);
    assert.equal(canRoleAccessPortal('PATIENT', 'patient'), true);
    assert.equal(canRoleAccessPortal('DISPATCHER', 'admin'), false);
    assert.equal(canRoleAccessPortal('DISPATCHER', 'dispatch'), true);
    assert.equal(canRoleAccessPortal('SUPER_ADMIN', 'admin'), true);
  });

  test('Unauthenticated access, Guest SOS, and privilege escalation registration checks', async () => {
    const unauthAdmin = await api('GET', '/api/v1/admin/overview');
    assert.equal(unauthAdmin.status, 401);

    const unauthDispatch = await api('GET', '/api/v1/dispatch/queue');
    assert.equal(unauthDispatch.status, 401);

    // Public hospital directory must return verified hospitals without referral records
    const publicDir = await api('GET', '/api/v1/hospitals');
    assert.equal(publicDir.status, 200);
    assert.equal('referrals' in publicDir.data, false);

    // Guest SOS works without sign-in or payment block
    const guestSos = await api('POST', '/api/v1/emergencies', undefined, {
      callerName: 'Guest Bystander',
      callerPhone: '+2348011112222',
      category: 'Road accident',
      patientCount: 1,
      addressText: 'Third Mainland Bridge, Lagos',
    });
    assert.equal(guestSos.status, 201);
    assert.ok(guestSos.data.trackingToken);
    testEmergencyIds.push(guestSos.data.emergency.id);

    // Guest cannot read emergency without trackingToken, but CAN with trackingToken
    const noTokTrack = await api('GET', `/api/v1/emergencies/${guestSos.data.emergency.referenceCode}`);
    assert.equal(noTokTrack.status, 401);

    const validTokTrack = await api(
      'GET',
      `/api/v1/emergencies/${guestSos.data.emergency.referenceCode}?token=${guestSos.data.trackingToken}`,
    );
    assert.equal(validTokTrack.status, 200);

    // Reject privilege escalation attempt during public registration
    const escalateReg = await api('POST', '/api/v1/auth/register', undefined, {
      email: `hacker-${runSuffix}@rapid.test`,
      password: testPassword,
      fullName: 'Malicious User',
      phone: '+2348000000001',
      role: 'SUPER_ADMIN',
    });
    assert.equal(escalateReg.status, 403);

    // Role-aware registration: Patient activates immediately, Provider enters PENDING
    const patReg = await api('POST', '/api/v1/auth/register', undefined, {
      email: `reg-pat-${runSuffix}@rapid.test`,
      password: testPassword,
      fullName: 'Registered Patient',
      phone: '+2348022223333',
      registrationType: 'PATIENT',
    });
    assert.equal(patReg.status, 201);
    assert.equal(patReg.data.user.role, 'PATIENT');
    assert.equal(patReg.data.user.accountStatus, 'ACTIVE');
    testUserIds.push(patReg.data.user.id);

    const provReg = await api('POST', '/api/v1/auth/register', undefined, {
      email: `reg-prov-${runSuffix}@rapid.test`,
      password: testPassword,
      fullName: 'Pending Provider',
      phone: '+2348033334444',
      registrationType: 'PROVIDER',
      organisationName: `Pending EMS ${runSuffix}`,
      address: '10 Ikeja Way',
    });
    assert.equal(provReg.status, 201);
    assert.equal(provReg.data.user.role, 'AMBULANCE_PROVIDER_OWNER');
    assert.equal(provReg.data.user.accountStatus, 'PENDING');
    testUserIds.push(provReg.data.user.id);
    if (provReg.data.user.organisationId) testProviderIds.push(provReg.data.user.organisationId);

    // Pending provider blocked from operational endpoints until verified
    const pendingEarn = await api('GET', '/api/v1/provider/earnings', provReg.data.sessionToken);
    assert.equal(pendingEarn.status, 403);
  });

  test('Patient Isolation: cannot access internal portals or another patient emergency', async () => {
    const pToken = tokens.patientA;

    assert.equal((await api('GET', '/api/v1/admin/overview', pToken)).status, 403);
    assert.equal((await api('GET', '/api/v1/dispatch/queue', pToken)).status, 403);
    assert.equal((await api('GET', '/api/v1/provider/dashboard', pToken)).status, 403);
    assert.equal((await api('GET', '/api/v1/hospital/dashboard', pToken)).status, 403);
    assert.equal((await api('GET', '/api/v1/corporate/dashboard', pToken)).status, 403);
    assert.equal((await api('GET', '/api/v1/emergencies', pToken)).status, 403);

    // Cannot read Patient B's private emergency record
    const crossPat = await api('GET', `/api/v1/emergencies/${ids.emBRef}`, pToken);
    assert.equal(crossPat.status, 403);

    // Can access own patient profile
    const ownProfile = await api('GET', '/api/v1/patient/profile', pToken);
    assert.equal(ownProfile.status, 200);
  });

  test('Dispatcher Isolation: cannot access Super Admin, Provider Earnings, Settings, or Approvals', async () => {
    const dToken = tokens.dispatcher;
    const sToken = tokens.supervisor;

    // Dispatcher CAN read command queue
    assert.equal((await api('GET', '/api/v1/dispatch/queue', dToken)).status, 200);

    // Dispatcher CANNOT access admin, provider earnings, provider approval, or settings
    assert.equal((await api('GET', '/api/v1/admin/overview', dToken)).status, 403);
    assert.equal((await api('GET', '/api/v1/finance/ledger', dToken)).status, 403);
    assert.equal((await api('GET', '/api/v1/provider/earnings', dToken)).status, 403);
    assert.equal(
      (await api('PATCH', `/api/v1/providers/${ids.provA}/verify`, dToken, { verificationStatus: 'APPROVED' })).status,
      403,
    );
    assert.equal(
      (await api('PATCH', '/api/v1/admin/settings', dToken, { settingKey: 'x', settingValueJson: { y: 1 } })).status,
      403,
    );

    // Basic DISPATCHER lacks emergency:escalate, whereas DISPATCH_SUPERVISOR has it
    assert.equal(
      (await api('POST', `/api/v1/dispatch/${ids.emB}/escalate`, dToken, { reason: 'Test' })).status,
      403,
    );
    assert.equal(
      (await api('POST', `/api/v1/dispatch/${ids.emB}/escalate`, sToken, { reason: 'Supervisor Escalation Test' })).status,
      200,
    );
  });

  test('Provider A vs Provider B Multi-Tenant Isolation & Self-Approval Block', async () => {
    const pAToken = tokens.providerA;

    const dash = await api('GET', '/api/v1/provider/dashboard', pAToken);
    assert.equal(dash.status, 200);
    assert.equal(dash.data.providers.length, 1);
    assert.equal(dash.data.providers[0].id, ids.provA);
    assert.ok(dash.data.ambulances.every((a: { providerId: string }) => a.providerId === ids.provA));

    assert.equal((await api('GET', '/api/v1/provider/earnings', pAToken)).status, 200);
    assert.equal((await api('GET', `/api/v1/providers/${ids.provB}`, pAToken)).status, 403);
    assert.equal(
      (await api('PATCH', `/api/v1/ambulances/${ids.ambB}/status`, pAToken, { status: 'OFFLINE' })).status,
      403,
    );
    assert.equal(
      (await api('PATCH', `/api/v1/providers/${ids.provA}/verify`, pAToken, { verificationStatus: 'APPROVED' })).status,
      403,
    );
    assert.equal((await api('GET', '/api/v1/dispatch/queue', pAToken)).status, 403);
  });

  test('Hospital A vs Hospital B Multi-Tenant Isolation', async () => {
    const hAToken = tokens.hospitalA;

    const dash = await api('GET', '/api/v1/hospital/dashboard', hAToken);
    assert.equal(dash.status, 200);
    assert.equal(dash.data.hospital.id, ids.hospA);

    // Cross-hospital checks
    assert.equal((await api('GET', `/api/v1/hospitals/${ids.hospB}/private`, hAToken)).status, 403);
    assert.equal(
      (await api('PATCH', `/api/v1/hospitals/${ids.hospB}/capacity`, hAToken, { icuBedsAvailable: 0 })).status,
      403,
    );
    assert.equal(
      (await api('PATCH', `/api/v1/referrals/${ids.refB}`, hAToken, { status: 'ACCEPTED' })).status,
      403,
    );
    assert.equal(
      (await api('PATCH', '/api/v1/admin/settings', hAToken, { settingKey: 'hacked', settingValueJson: {} })).status,
      403,
    );
  });

  test('Corporate Company A vs Company B & Employee Privilege Boundaries', async () => {
    const cAToken = tokens.corpAAdmin;
    const empToken = tokens.corpAEmp;

    const dash = await api('GET', '/api/v1/corporate/dashboard', cAToken);
    assert.equal(dash.status, 200);
    assert.equal(dash.data.accounts.length, 1);
    assert.equal(dash.data.accounts[0].id, ids.corpA);
    // Ensure Company B confidential staff never appears
    const serialized = JSON.stringify(dash.data);
    assert.equal(serialized.includes(`Beta Confidential Staff ${runSuffix}`), false);

    // Cannot book standby for Company B
    assert.equal(
      (await api('POST', `/api/v1/corporate/${ids.corpB}/standby`, cAToken, {
        eventTitle: 'IDOR Standby',
        location: 'Lagos',
        startDate: '2026-12-30',
        ambulanceCategory: 'ALS',
      })).status,
      403,
    );

    // Corporate Employee cannot manage employee directory
    assert.equal((await api('GET', '/api/v1/corporate/employees', empToken)).status, 403);
    assert.equal(
      (await api('POST', '/api/v1/corporate/employees', empToken, {
        fullName: 'Unauth Add',
        email: 'unauth@corp.test',
      })).status,
      403,
    );
  });

  test('Super Admin Governance, Tampered Tokens, Session Revocation & Socket.IO Room Authorization', async () => {
    const adminToken = tokens.superAdmin;

    const overview = await api('GET', '/api/v1/admin/overview', adminToken);
    assert.equal(overview.status, 200);

    // Tampered token rejected
    const tamperedRes = await api('GET', '/api/v1/admin/overview', `${adminToken}tamper`);
    assert.equal(tamperedRes.status, 401);

    // Socket.IO authorization check: Patient A cannot join dispatch room!
    const socket = ioClient(baseUrl, {
      auth: { token: tokens.patientA },
      transports: ['websocket', 'polling'],
    });
    const unauthRoom = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        socket.disconnect();
        resolve(false);
      }, 3000);
      socket.on('connect', () => {
        socket.emit('join:dispatch');
      });
      socket.on('error:unauthorized', (payload: { channel?: string }) => {
        if (payload?.channel === 'dispatch-command') {
          clearTimeout(timer);
          socket.disconnect();
          resolve(true);
        }
      });
    });
    assert.equal(unauthRoom, true, 'Patient must receive error:unauthorized on dispatch Socket.IO room');

    // Account suspension immediately invalidates existing active token
    const susp = await api('PATCH', `/api/v1/admin/users/${ids.patientB}/status`, adminToken, {
      accountStatus: 'SUSPENDED',
    });
    assert.equal(susp.status, 200);
    const afterSuspend = await api('GET', '/api/v1/patient/profile', tokens.patientB);
    assert.equal(afterSuspend.status, 401);

    // Logout immediately revokes active Bearer session
    const patALogout = await api('POST', '/api/v1/auth/logout', tokens.patientA);
    assert.equal(patALogout.status, 200);
    const afterLogout = await api('GET', '/api/v1/auth/me', tokens.patientA);
    assert.equal(afterLogout.status, 401);

    // Verify audit logs captured denied cross-tenant & escalation attempts
    const logsRes = await api('GET', '/api/v1/admin/audit-logs', adminToken);
    assert.equal(logsRes.status, 200);
    const actions = new Set((logsRes.data.auditLogs ?? []).map((l: { action: string }) => l.action));
    assert.ok(actions.has('CROSS_PROVIDER_READ_BLOCKED'));
    assert.ok(actions.has('CROSS_HOSPITAL_READ_BLOCKED'));
    assert.ok(actions.has('LOGIN_SUCCESS'));
  });

  test('Global Navigation RBAC isolation, breadcrumbs, supplier-category filtering, and back-stack portal boundaries', () => {
    // 1. All 9 portals resolve non-empty authorized nav items for their primary role
    const primaryRoleByPortal: Record<Exclude<PortalKey, 'public'>, RoleKey> = {
      patient: 'PATIENT',
      provider: 'AMBULANCE_PROVIDER_OWNER',
      fleet: 'FLEET_MANAGER',
      hospital: 'HOSPITAL_ADMIN',
      logistics: 'BLOOD_BANK_ADMIN',
      dispatch: 'DISPATCHER',
      corporate: 'CORPORATE_ADMIN',
      responder: 'FIRST_RESPONDER',
      admin: 'SUPER_ADMIN',
    };

    for (const [portal, role] of Object.entries(primaryRoleByPortal) as [
      Exclude<PortalKey, 'public'>,
      RoleKey,
    ][]) {
      assert.ok(PORTAL_NAVIGATION_CONFIG[portal].length >= 10, `Expected full nav config for ${portal}`);
      const items = getAuthorizedNavItems(portal, role, ROLE_DEFINITIONS[role].defaultPermissions);
      assert.ok(items.length > 0, `Expected authorized nav items for ${portal} (${role})`);
      assert.ok(
        items.every((item) => isValidPortalPathname(portal, item.path)),
        `Every nav item in ${portal} must stay within /${portal}/*`,
      );
      const grouped = groupNavItems(items);
      assert.equal(
        new Set(grouped.map((g) => g.group)).size,
        grouped.length,
        `Sidebar group keys must be unique for ${portal}`,
      );
    }

    // 2. Zero cross-portal path leakage (strict portal-scoped back-stack boundary helper)
    assert.equal(isValidPortalPathname('patient', '/admin/users'), false);
    assert.equal(isValidPortalPathname('patient', '/patient/history'), true);
    assert.equal(isValidPortalPathname('provider', '/dispatch/queue'), false);
    assert.equal(isValidPortalPathname('dispatch', '/hospital/referrals'), false);

    // 3. Dispatcher vs Dispatch Supervisor escalations permission gate
    const dispatcherItems = getAuthorizedNavItems(
      'dispatch',
      'DISPATCHER',
      ROLE_DEFINITIONS.DISPATCHER.defaultPermissions,
    );
    assert.equal(
      dispatcherItems.some((i) => i.id === 'escalations'),
      false,
      'DISPATCHER must not see Escalations in sidebar',
    );
    assert.equal(
      findMatchingNavItem('dispatch', '/dispatch/escalations', dispatcherItems).unauthorizedRoute,
      true,
    );

    const supervisorItems = getAuthorizedNavItems(
      'dispatch',
      'DISPATCH_SUPERVISOR',
      ROLE_DEFINITIONS.DISPATCH_SUPERVISOR.defaultPermissions,
    );
    assert.equal(
      supervisorItems.some((i) => i.id === 'escalations'),
      true,
      'DISPATCH_SUPERVISOR must see Escalations',
    );
    assert.equal(
      findMatchingNavItem('dispatch', '/dispatch/escalations', supervisorItems).unauthorizedRoute,
      false,
    );

    // 4. Provider Staff cannot access Earnings or Settlements
    const providerStaffItems = getAuthorizedNavItems(
      'provider',
      'PROVIDER_STAFF',
      ROLE_DEFINITIONS.PROVIDER_STAFF.defaultPermissions,
    );
    assert.equal(providerStaffItems.some((i) => i.id === 'earnings' || i.id === 'settlements'), false);
    assert.equal(
      findMatchingNavItem('provider', '/provider/earnings', providerStaffItems).unauthorizedRoute,
      true,
    );

    // 5. Medical Logistics supplier-category isolation (Blood Bank vs Oxygen vs Vendor)
    const bloodBankItems = getAuthorizedNavItems(
      'logistics',
      'BLOOD_BANK_ADMIN',
      ROLE_DEFINITIONS.BLOOD_BANK_ADMIN.defaultPermissions,
    );
    assert.equal(bloodBankItems.some((i) => i.path === '/logistics/blood-bank'), true);
    assert.equal(bloodBankItems.some((i) => i.path === '/logistics/oxygen'), false);
    assert.equal(bloodBankItems.some((i) => i.path === '/logistics/supplies'), false);
    assert.equal(
      findMatchingNavItem('logistics', '/logistics/oxygen', bloodBankItems).unauthorizedRoute,
      true,
    );

    const oxygenItems = getAuthorizedNavItems(
      'logistics',
      'OXYGEN_SUPPLIER',
      ROLE_DEFINITIONS.OXYGEN_SUPPLIER.defaultPermissions,
    );
    assert.equal(oxygenItems.some((i) => i.path === '/logistics/oxygen'), true);
    assert.equal(oxygenItems.some((i) => i.path === '/logistics/blood-bank'), false);

    // 6. Corporate Employee restricted from HR directory & Billing invoices
    const corpEmpItems = getAuthorizedNavItems(
      'corporate',
      'CORPORATE_EMPLOYEE',
      ROLE_DEFINITIONS.CORPORATE_EMPLOYEE.defaultPermissions,
    );
    assert.equal(corpEmpItems.some((i) => i.path === '/corporate/employees'), false);
    assert.equal(corpEmpItems.some((i) => i.path === '/corporate/invoices'), false);
    assert.equal(
      findMatchingNavItem('corporate', '/corporate/employees', corpEmpItems).unauthorizedRoute,
      true,
    );
    assert.equal(
      findMatchingNavItem('corporate', '/corporate/invoices', corpEmpItems).unauthorizedRoute,
      true,
    );

    // 7. Longest-prefix route resolution (/patient/emergencies/request beats /patient/emergencies)
    const patientItems = getAuthorizedNavItems(
      'patient',
      'PATIENT',
      ROLE_DEFINITIONS.PATIENT.defaultPermissions,
    );
    const sosMatch = findMatchingNavItem('patient', '/patient/emergencies/request', patientItems);
    assert.equal(sosMatch.unauthorizedRoute, false);
    assert.equal(sosMatch.activeItem?.id, 'sos');

    // 8. Multi-level breadcrumb hierarchy
    const providerOwnerItems = getAuthorizedNavItems(
      'provider',
      'AMBULANCE_PROVIDER_OWNER',
      ROLE_DEFINITIONS.AMBULANCE_PROVIDER_OWNER.defaultPermissions,
    );
    const settlementsActive = findMatchingNavItem(
      'provider',
      '/provider/settlements',
      providerOwnerItems,
    ).activeItem;
    const providerCrumbs = buildBreadcrumbs('provider', providerOwnerItems, settlementsActive);
    assert.deepEqual(
      providerCrumbs.map((c) => c.label),
      ['Provider Portal', 'Earnings', 'Settlements'],
    );

    const trackActive = findMatchingNavItem('patient', '/patient/track', patientItems).activeItem;
    const trackCrumbs = buildBreadcrumbs('patient', patientItems, trackActive, 'RA-89234');
    assert.deepEqual(
      trackCrumbs.map((c) => c.label),
      ['Patient Portal', 'My Emergencies', 'Track Ambulance', 'RA-89234'],
    );
  });

  test('Dispatch Engine eligibility exclusions, concurrent assignment lock, timeout recovery, GPS history, comms & RBAC', async () => {
    const dToken = tokens.dispatcher;
    const sToken = tokens.supervisor;
    const pToken = tokens.patientA;

    // 1. Matching engine hard exclusions (MAINTENANCE, OFFLINE, clinical capability mismatch)
    const matchOut = evaluateAmbulanceMatching(
      { lat: 6.45, lng: 3.43, category: 'Maternity emergency', priority: 'HIGH' },
      [
        {
          id: 'u1',
          unitCode: 'OK-MAT',
          category: 'MATERNITY',
          ownershipType: 'COMPANY_OWNED',
          status: 'AVAILABLE',
          baseLocation: 'Ikoyi',
          lat: 6.452,
          lng: 3.432,
          connectivityStatus: 'ONLINE',
          equipmentChecklistOk: true,
          providerName: 'Owned',
          providerVerified: true,
          providerAcceptanceRate: 98,
          crewReadyCount: 2,
          equipmentSummary: 'Obstetric Delivery Kit, Oxygen, Warm Resuscitator',
        },
        {
          id: 'u2',
          unitCode: 'MAINT-1',
          category: 'ALS',
          ownershipType: 'COMPANY_OWNED',
          status: 'MAINTENANCE',
          baseLocation: 'Yaba',
          lat: 6.50,
          lng: 3.37,
          connectivityStatus: 'ONLINE',
          equipmentChecklistOk: true,
          providerName: 'Owned',
          providerVerified: true,
          providerAcceptanceRate: 98,
          crewReadyCount: 2,
          equipmentSummary: 'ALS Kit',
        },
        {
          id: 'u3',
          unitCode: 'BLS-MAT',
          category: 'BLS',
          ownershipType: 'COMPANY_OWNED',
          status: 'AVAILABLE',
          baseLocation: 'VI',
          lat: 6.43,
          lng: 3.42,
          connectivityStatus: 'ONLINE',
          equipmentChecklistOk: true,
          providerName: 'Owned',
          providerVerified: true,
          providerAcceptanceRate: 95,
          crewReadyCount: 2,
          equipmentSummary: 'Basic BLS',
        },
      ],
    );
    assert.equal(matchOut.candidates.length, 1);
    assert.equal(matchOut.candidates[0].unitCode, 'OK-MAT');
    assert.equal(matchOut.excludedUnits.length, 2);

    // 2. Create two fresh emergencies & verify atomic concurrent assignment protection on ambA
    const em1Res = await api('POST', '/api/v1/emergencies', undefined, {
      callerName: 'Concurrency Caller 1',
      callerPhone: '+2348091110001',
      category: 'Cardiac emergency',
      patientCount: 1,
      addressText: '12 Bourdillon Rd, Ikoyi',
    });
    const em2Res = await api('POST', '/api/v1/emergencies', undefined, {
      callerName: 'Concurrency Caller 2',
      callerPhone: '+2348091110002',
      category: 'Cardiac emergency',
      patientCount: 1,
      addressText: '14 Gerrard Rd, Ikoyi',
    });
    assert.equal(em1Res.status, 201);
    assert.equal(em2Res.status, 201);
    const e1Id = em1Res.data.emergency.id as string;
    const e2Id = em2Res.data.emergency.id as string;
    testEmergencyIds.push(e1Id, e2Id);

    const [assign1, assign2] = await Promise.all([
      api('POST', `/api/v1/dispatch/${e1Id}/assign`, dToken, {
        ambulanceId: ids.ambA,
        hospitalId: ids.hospA,
        matchScore: 95,
      }),
      api('POST', `/api/v1/dispatch/${e2Id}/assign`, dToken, {
        ambulanceId: ids.ambA,
        hospitalId: ids.hospA,
        matchScore: 92,
      }),
    ]);

    const statuses = [assign1.status, assign2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409], 'Concurrent assignment on same unit must allow 1 winner and reject 1 with 409');

    const winnerAssignId = (assign1.status === 200 ? assign1.data.assignment.id : assign2.data.assignment.id) as string;

    // 3. Trigger assignment timeout -> unit returns to AVAILABLE and emergency returns to queue
    const timeoutRes = await api('POST', `/api/v1/dispatch/assignments/${winnerAssignId}/timeout`, dToken);
    assert.equal(timeoutRes.status, 200);
    assert.equal(timeoutRes.data.timedOutProcessed, 1);

    // 4. Triage update & Communication log & GPS history persistence
    const triageRes = await api('PUT', `/api/v1/dispatch/${e1Id}/triage`, dToken, {
      reportedSymptoms: 'Chest pain and diaphoresis',
      consciousness: 'ALERT',
      breathingStatus: 'DIFFICULT',
      severeBleeding: false,
      seriousInjury: false,
      maternityStatus: false,
      ageGroup: 'ADULT',
      confirmedPriority: 'CRITICAL',
      priorityChangeReason: 'Escalated symptom review',
    });
    assert.equal(triageRes.status, 200);

    const msgRes = await api('POST', `/api/v1/dispatch/${e1Id}/messages`, dToken, {
      channel: 'IN_APP',
      recipientType: 'AMBULANCE_CREW',
      recipientName: 'Alpha Crew',
      messageBody: 'Standby for cardiac intercept.',
    });
    assert.equal(msgRes.status, 201);
    assert.equal(msgRes.data.message.deliveryStatus, 'IN_APP_DELIVERED');

    const gpsPush = await api('POST', '/api/v1/tracking/location', tokens.providerA, {
      ambulanceId: ids.ambA,
      lat: 6.4561,
      lng: 3.4352,
      speedKmh: 48,
      heading: 90,
    });
    assert.equal(gpsPush.status, 200);

    const gpsHist = await api('GET', `/api/v1/dispatch/ambulances/${ids.ambA}/location`, dToken);
    assert.equal(gpsHist.status, 200);
    assert.ok(Array.isArray(gpsHist.data.trail) && gpsHist.data.trail.length >= 1);

    // 5. Phase 1-5 Dispatch RBAC isolation checks
    assert.equal((await api('GET', '/api/v1/dispatch/overview', dToken)).status, 200);
    assert.equal((await api('GET', '/api/v1/dispatch/analytics', dToken)).status, 200);
    assert.equal((await api('GET', '/api/v1/dispatch/coverage-heatmap', dToken)).status, 200);
    assert.equal((await api('GET', '/api/v1/dispatch/shifts', dToken)).status, 200);
    assert.equal((await api('GET', '/api/v1/dispatch/overview', tokens.providerA)).status, 403);
    assert.equal((await api('GET', '/api/v1/dispatch/analytics', tokens.corpAAdmin)).status, 403);
    if (pToken) {
      // Patient A was logged out earlier; verify unauthenticated/revoked is 401
      assert.equal((await api('GET', '/api/v1/dispatch/analytics', pToken)).status, 401);
    }

    // Basic dispatcher blocked from MCI declaration; Supervisor allowed
    const mciDenied = await api('POST', '/api/v1/dispatch/mass-casualty', dToken, {
      title: 'Test MCI',
      location: 'Lagos Bridge',
      estimatedPatients: 5,
    });
    assert.equal(mciDenied.status, 403);

    const mciAllowed = await api('POST', '/api/v1/dispatch/mass-casualty', sToken, {
      title: 'Supervisor MCI Test',
      location: 'Lekki Corridor',
      estimatedPatients: 6,
    });
    assert.equal(mciAllowed.status, 201);
    if (mciAllowed.data.incident?.id) testMciIds.push(mciAllowed.data.incident.id);
  });

  test('Ecosystem features: RapidID encryption & break-glass, Family Circle isolation, SMS idempotency, Transparency & Fleet safety gate', async () => {
    // Provision two fresh active patient accounts for ecosystem isolation checks
    const ecoPat1 = await api('POST', '/api/v1/auth/register', undefined, {
      email: `eco-p1-${runSuffix}@rapid.test`,
      password: testPassword,
      fullName: 'Ecosystem Patient One',
      phone: '+2348044445551',
      registrationType: 'PATIENT',
    });
    const ecoPat2 = await api('POST', '/api/v1/auth/register', undefined, {
      email: `eco-p2-${runSuffix}@rapid.test`,
      password: testPassword,
      fullName: 'Ecosystem Patient Two',
      phone: '+2348044445552',
      registrationType: 'PATIENT',
    });
    assert.equal(ecoPat1.status, 201);
    assert.equal(ecoPat2.status, 201);
    testUserIds.push(ecoPat1.data.user.id, ecoPat2.data.user.id);
    const p1Tok = ecoPat1.data.sessionToken as string;
    const p2Tok = ecoPat2.data.sessionToken as string;
    const dToken = tokens.dispatcher;

    // 1. RapidID creation returns opaque qrToken once & encrypts payload at rest
    const createRid = await api('POST', '/api/v1/rapidid', p1Tok, {
      fullName: 'Ecosystem Patient One',
      bloodGroup: 'O+',
      allergies: 'Penicillin-Secret-Allergy',
      existingConditions: 'Asthma',
      medications: 'Salbutamol',
      emergencyContacts: [{ name: 'Kin One', relationship: 'Spouse', phone: '+2348012345678' }],
      allowNonEmergencyView: false,
      allowEmergencyBreakGlass: true,
      shareWithFamily: false,
    });
    assert.equal(createRid.status, 201);
    const qrToken1 = createRid.data.qrToken as string;
    assert.ok(qrToken1 && qrToken1.length >= 16);

    const [ridRow] = await db.select().from(rapidIds).where(eq(rapidIds.userId, ecoPat1.data.user.id)).limit(1);
    assert.ok(ridRow);
    assert.ok(ridRow.encryptedMedicalJson.startsWith('v1:'), 'Medical payload must be AES-256-GCM encrypted with v1: prefix');
    assert.equal(ridRow.encryptedMedicalJson.includes('Penicillin-Secret-Allergy'), false, 'Plaintext allergy must never be stored in DB');
    assert.equal(ridRow.qrTokenHash.includes(qrToken1), false, 'Raw QR token must never be stored in DB');

    // QR scan access control checks
    assert.equal(
      (await api('POST', '/api/v1/rapidid/verify-qr', undefined, {
        qrToken: qrToken1,
        accessMode: 'BREAK_GLASS',
        reason: 'Unauth scan attempt',
      })).status,
      401,
    );
    assert.equal(
      (await api('POST', '/api/v1/rapidid/verify-qr', p2Tok, {
        qrToken: qrToken1,
        accessMode: 'BREAK_GLASS',
        reason: 'Patient trying to scan another patient',
      })).status,
      403,
    );
    // Standard view blocked because patient disabled allowNonEmergencyView
    assert.equal(
      (await api('POST', '/api/v1/rapidid/verify-qr', dToken, {
        qrToken: qrToken1,
        accessMode: 'STANDARD',
        reason: 'Routine check attempt',
      })).status,
      403,
    );
    // Break-glass allowed for authorized emergency role with justification and permanently logged
    const bgRes = await api('POST', '/api/v1/rapidid/verify-qr', dToken, {
      qrToken: qrToken1,
      accessMode: 'BREAK_GLASS',
      reason: 'Unconscious patient triage intake for emergency dispatch',
    });
    assert.equal(bgRes.status, 200);
    assert.equal(bgRes.data.patient.allergies, 'Penicillin-Secret-Allergy');

    const accessLogs = await db.select().from(rapidIdAccessLogs).where(eq(rapidIdAccessLogs.rapidId, ridRow.id));
    assert.equal(accessLogs.length, 1);
    assert.equal(accessLogs[0].accessMode, 'BREAK_GLASS');

    // Patient can inspect own access log & rotate QR (invalidating old token)
    const patLogsRes = await api('GET', '/api/v1/rapidid/access-logs', p1Tok);
    assert.equal(patLogsRes.status, 200);
    assert.equal(patLogsRes.data.accessLogs.length, 1);

    const rotRes = await api('POST', '/api/v1/rapidid/rotate-qr', p1Tok);
    assert.equal(rotRes.status, 200);
    const qrToken2 = rotRes.data.qrToken as string;
    assert.ok(qrToken2 && qrToken2 !== qrToken1);
    assert.equal(
      (await api('POST', '/api/v1/rapidid/verify-qr', dToken, {
        qrToken: qrToken1,
        accessMode: 'BREAK_GLASS',
        reason: 'Testing invalidated old QR token',
      })).status,
      404,
    );
    assert.equal(
      (await api('POST', '/api/v1/rapidid/verify-qr', dToken, {
        qrToken: qrToken2,
        accessMode: 'BREAK_GLASS',
        reason: 'Testing newly rotated QR token',
      })).status,
      200,
    );

    // 2. Family Emergency Circle consent & tenant isolation
    const addFam = await api('POST', '/api/v1/family/members', p1Tok, {
      fullName: 'Adaeze Relative',
      relationship: 'SPOUSE',
      phone: '+2348055556666',
      canTrackEmergencies: true,
      canViewMedicalSummary: false,
      notifyOnSos: true,
    });
    assert.equal(addFam.status, 201);
    const memberId = addFam.data.member.id as string;

    // Patient 2 cannot mutate Patient 1's family member
    const crossFamPatch = await api('PATCH', `/api/v1/family/members/${memberId}`, p2Tok, {
      canViewMedicalSummary: true,
    });
    assert.equal(crossFamPatch.status, 404);

    // Cleanup family group explicitly
    const [famGroup] = await db.select().from(familyGroups).where(eq(familyGroups.ownerUserId, ecoPat1.data.user.id)).limit(1);
    assert.ok(famGroup);

    // 3. Low-network SMS webhook creates APPROXIMATE_TEXT emergency & deduplicates repeats
    const smsMsgId = `sms-test-${runSuffix}`;
    const smsPayload = {
      messageId: smsMsgId,
      from: '+2348077778888',
      text: 'SOS Lekki Phase 1 Gate | Road accident | 08077778888',
    };
    const smsSecret = process.env['TERMII_WEBHOOK_SECRET']?.trim();
    const smsHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'RapidAmbulance',
    };
    if (smsSecret) {
      smsHeaders['x-termii-signature'] = crypto
        .createHmac('sha256', smsSecret)
        .update(JSON.stringify(smsPayload))
        .digest('hex');
    }
    const smsRes1 = await fetch(`${baseUrl}/api/v1/emergency-channels/sms/webhook`, {
      method: 'POST',
      headers: smsHeaders,
      body: JSON.stringify(smsPayload),
    });
    const smsData1 = (await smsRes1.json()) as Record<string, any>;
    assert.equal(smsRes1.status, 201);
    assert.equal(smsData1.locationPrecision, 'APPROXIMATE_TEXT');
    if (smsData1.log?.id) testChannelLogIds.push(smsData1.log.id);
    if (smsData1.log?.linkedEmergencyId) testEmergencyIds.push(smsData1.log.linkedEmergencyId);

    const smsRes2 = await fetch(`${baseUrl}/api/v1/emergency-channels/sms/webhook`, {
      method: 'POST',
      headers: smsHeaders,
      body: JSON.stringify(smsPayload),
    });
    const smsData2 = (await smsRes2.json()) as Record<string, any>;
    assert.equal(smsRes2.status, 200);
    assert.equal(smsData2.deduplicated, true);

    // 4. Public Transparency Dashboard returns aggregates with zero PII or live GPS
    const transRes = await api('GET', '/api/v1/public/transparency');
    assert.equal(transRes.status, 200);
    assert.ok(transRes.data.metrics);
    assert.ok(transRes.data.privacyGuarantee);
    const transJson = JSON.stringify(transRes.data);
    assert.equal(transJson.includes('+2348077778888'), false);
    assert.equal(transJson.includes(emails.patientB), false);
    assert.equal(transJson.includes('Penicillin-Secret-Allergy'), false);

    // 5. Fleet Readiness Gate: failing mandatory inspection blocks dispatch regardless of numeric score
    const inspRes = await api('POST', '/api/v1/fleet/inspections', tokens.providerA, {
      ambulanceId: ids.ambA,
      roadworthyOk: false,
      insuranceOk: true,
      medicalEquipmentOk: true,
      oxygenLevelOk: true,
      commsOk: true,
      deficienciesNote: 'Brake caliper wear detected during test',
    });
    assert.equal(inspRes.status, 201);
    if (inspRes.data.inspection?.id) testInspectionIds.push(inspRes.data.inspection.id);

    const readyRes = await api('GET', '/api/v1/fleet/readiness', tokens.providerA);
    assert.equal(readyRes.status, 200);
    const unitA = (readyRes.data.vehicles as Array<Record<string, any>>).find((v) => v.ambulanceId === ids.ambA);
    assert.ok(unitA);
    assert.equal(unitA.dispatchable, false, 'Mandatory inspection failure must override numeric score and block dispatch');
  });

  test('Hybrid GPS Tracking: duty sessions, anti-spoofing, vehicle priority, discrepancies, Traccar adapter, PostGIS & token expiry', async () => {
    const pATok = tokens.providerA;
    const pBTok = tokens.providerB;
    const dTok = tokens.dispatcher;

    // 1. Off-duty phone GPS submission must be blocked (403)
    const offDutyRes = await api('POST', '/api/v1/tracking/driver/location', pATok, {
      ambulanceId: ids.ambA,
      lat: 6.4541,
      lng: 3.4345,
      accuracyMeters: 12,
    });
    assert.equal(offDutyRes.status, 403);

    // 2. Policy acknowledgement required to start session
    const noAckRes = await api('POST', '/api/v1/tracking/sessions/start', pATok, {
      ambulanceId: ids.ambA,
      policyAcknowledged: false,
    });
    assert.equal(noAckRes.status, 400);

    // 3. Start authorised duty session for Ambulance A
    const startRes = await api('POST', '/api/v1/tracking/sessions/start', pATok, {
      ambulanceId: ids.ambA,
      policyAcknowledged: true,
      deviceIdentifier: `test-phone-${runSuffix}`,
    });
    assert.equal(startRes.status, 201);
    const sessionId = startRes.data.session.id as string;

    // 4. Reject Null Island (0, 0) coordinates
    const nullIsland = await api('POST', '/api/v1/tracking/driver/location', pATok, {
      ambulanceId: ids.ambA,
      dutySessionId: sessionId,
      lat: 0,
      lng: 0,
    });
    assert.equal(nullIsland.status, 400);

    // 5. Valid driver phone GPS reading accepted
    const phoneFix = await api('POST', '/api/v1/tracking/driver/location', pATok, {
      ambulanceId: ids.ambA,
      dutySessionId: sessionId,
      lat: 6.4541,
      lng: 3.4345,
      accuracyMeters: 14,
      speedKmh: 28,
      heading: 85,
    });
    assert.equal(phoneFix.status, 200);
    assert.equal(phoneFix.data.reconciled.selectedSource, 'DRIVER_PHONE_GPS');

    // 6. Delayed/buffered point stored in history ONLY (does not overwrite live)
    const oldTime = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const bufferedRes = await api('POST', '/api/v1/tracking/driver/location', pATok, {
      ambulanceId: ids.ambA,
      dutySessionId: sessionId,
      lat: 6.5100,
      lng: 3.3900,
      recordedAt: oldTime,
      isBuffered: true,
    });
    assert.equal(bufferedRes.status, 200);
    assert.equal(bufferedRes.data.bufferedHistoryOnly, true);

    // 7. Register dedicated vehicle GPS hardware tracker for Ambulance A
    const devRef = `TRK-TEST-${runSuffix}`;
    testGpsDeviceRefs.push(devRef);
    const devReg = await api('POST', '/api/v1/tracking/devices', pATok, {
      deviceRef: devRef,
      imei: '356938035643809',
      ambulanceId: ids.ambA,
      providerKey: 'TRACCAR_HTTP',
    });
    assert.equal(devReg.status, 201);
    const devSecret = devReg.data.deviceSecret as string;
    assert.ok(devSecret && devSecret.startsWith('rgps_'));

    // Cross-provider device registration blocked
    assert.equal(
      (await api('POST', '/api/v1/tracking/devices', pBTok, {
        deviceRef: `UNAUTH-${runSuffix}`,
        ambulanceId: ids.ambA,
        providerKey: 'GENERIC_WEBHOOK',
      })).status,
      403,
    );

    // 8. Unauthorized webhook rejected (401)
    const badWh = await fetch(`${baseUrl}/api/v1/tracking/device/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-gps-provider': 'TRACCAR_HTTP' },
      body: JSON.stringify({
        device: { uniqueId: devRef },
        position: { id: 9001, latitude: 6.4542, longitude: 3.4346, speed: 20, fixTime: new Date().toISOString() },
      }),
    });
    assert.equal(badWh.status, 401);

    // 9. Authorized Traccar webhook with location ~1.8km away -> Vehicle GPS wins AND flags discrepancy!
    const traccarBody = {
      device: { uniqueId: devRef },
      position: {
        id: `t-${runSuffix}`,
        latitude: 6.4700,
        longitude: 3.4345,
        speed: 15, // knots -> ~27.8 km/h
        course: 180,
        accuracy: 6,
        fixTime: new Date().toISOString(),
        attributes: { batteryLevel: 92, sat: 11 },
      },
    };
    const goodWh = await fetch(`${baseUrl}/api/v1/tracking/device/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-gps-provider': 'TRACCAR_HTTP',
        Authorization: `Bearer ${devSecret}`,
      },
      body: JSON.stringify(traccarBody),
    });
    const goodWhData = (await goodWh.json()) as Record<string, any>;
    assert.equal(goodWh.status, 200);
    assert.equal(goodWhData.reconciled.selectedSource, 'VEHICLE_GPS');
    assert.equal(goodWhData.reconciled.hasDiscrepancy, true);
    assert.equal(goodWhData.reconciled.confidence, 'CONFLICTING');
    assert.ok(goodWhData.reconciled.discrepancyMeters > 1000);

    // 10. Duplicate webhook delivery is deduplicated
    const dupWh = await fetch(`${baseUrl}/api/v1/tracking/device/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-gps-provider': 'TRACCAR_HTTP',
        Authorization: `Bearer ${devSecret}`,
      },
      body: JSON.stringify(traccarBody),
    });
    const dupWhData = (await dupWh.json()) as Record<string, any>;
    assert.equal(dupWh.status, 200);
    assert.equal(dupWhData.deduplicated, true);

    // 11. PostGIS distance query & tracking health & audited history isolation
    const listRes = await api('GET', '/api/v1/tracking/ambulances?lat=6.454&lng=3.434&radiusKm=10', dTok);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.data.postgisEnabled, true);
    assert.ok(listRes.data.ambulances.some((a: Record<string, any>) => a.id === ids.ambA && a.distanceMeters !== null));

    const healthRes = await api('GET', '/api/v1/tracking/health', dTok);
    assert.equal(healthRes.status, 200);
    assert.ok(healthRes.data.summary.openDiscrepancies >= 1);

    assert.equal((await api('GET', `/api/v1/tracking/ambulances/${ids.ambA}/history`)).status, 401);
    assert.equal((await api('GET', `/api/v1/tracking/ambulances/${ids.ambA}/history`, pBTok)).status, 403);
    assert.equal((await api('GET', `/api/v1/tracking/ambulances/${ids.ambA}/history`, pATok)).status, 200);

    // 12. Stop duty session -> subsequent phone updates blocked again (403)
    const stopRes = await api('POST', '/api/v1/tracking/sessions/stop', pATok, { sessionId });
    assert.equal(stopRes.status, 200);
    assert.equal(
      (await api('POST', '/api/v1/tracking/driver/location', pATok, {
        ambulanceId: ids.ambA,
        dutySessionId: sessionId,
        lat: 6.455,
        lng: 3.435,
      })).status,
      403,
    );

    // 13. Expiring patient tracking token enforced & driver PII stripped
    const sosRes = await api('POST', '/api/v1/emergencies', undefined, {
      callerName: 'Expiry Test Caller',
      callerPhone: '+2348088887777',
      category: 'Cardiac emergency',
      patientCount: 1,
      addressText: 'Victoria Island, Lagos',
    });
    assert.equal(sosRes.status, 201);
    const expEmId = sosRes.data.emergency.id as string;
    const expRef = sosRes.data.emergency.referenceCode as string;
    const expTok = sosRes.data.trackingToken as string;
    testEmergencyIds.push(expEmId);

    // Expire token directly in DB
    await db
      .update(emergencyRequests)
      .set({ guestTrackingExpiresAt: new Date(Date.now() - 60000) })
      .where(eq(emergencyRequests.id, expEmId));
    assert.equal((await api('GET', `/api/v1/emergencies/${expRef}?token=${expTok}`)).status, 401);
  });
});
