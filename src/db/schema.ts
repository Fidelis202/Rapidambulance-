import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull().default('RapidAmbulance User'),
  phone: text('phone').notNull().default(''),
  passwordHash: text('password_hash').notNull().default(''),
  role: text('role').notNull().default('PATIENT'),
  organisationId: uuid('organisation_id'),
  organisationType: text('organisation_type').notNull().default(''),
  accountStatus: text('account_status').notNull().default('ACTIVE'),
  verificationStatus: text('verification_status').notNull().default('VERIFIED'),
  extraPermissionsJson: jsonb('extra_permissions_json').notNull().default([]),
  deniedPermissionsJson: jsonb('denied_permissions_json').notNull().default([]),
  additionalRolesJson: jsonb('additional_roles_json').notNull().default([]),
  tokenVersion: integer('token_version').notNull().default(1),
  isActive: boolean('is_active').notNull().default(true),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const userSessions = pgTable('user_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  activeRole: text('active_role').notNull(),
  activeOrganisationId: uuid('active_organisation_id'),
  tokenVersion: integer('token_version').notNull().default(1),
  ipAddress: text('ip_address').notNull().default(''),
  userAgent: text('user_agent').notNull().default(''),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const patientProfiles = pgTable('patient_profiles', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  bloodGroup: text('blood_group').notNull().default(''),
  allergies: text('allergies').notNull().default(''),
  chronicConditions: text('chronic_conditions').notNull().default(''),
  emergencyContactsJson: jsonb('emergency_contacts_json').notNull().default([]),
  dependantsJson: jsonb('dependants_json').notNull().default([]),
  ndpaConsentAt: timestamp('ndpa_consent_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const providers = pgTable('providers', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerUserId: uuid('owner_user_id').references(() => users.id),
  businessName: text('business_name').notNull(),
  cacNumber: text('cac_number').notNull().default(''),
  contactPerson: text('contact_person').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  officeAddress: text('office_address').notNull(),
  territory: text('territory').notNull(),
  verificationStatus: text('verification_status').notNull().default('SUBMITTED'),
  insuranceStatus: text('insurance_status').notNull().default('VALID'),
  licenceRef: text('licence_ref').notNull().default(''),
  bankName: text('bank_name').notNull().default(''),
  accountNumberMasked: text('account_number_masked').notNull().default(''),
  acceptanceRate: doublePrecision('acceptance_rate').notNull().default(95.0),
  rating: doublePrecision('rating').notNull().default(4.8),
  totalEarningsNgn: numeric('total_earnings_ngn', { precision: 14, scale: 2 }).notNull().default('0.00'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const ambulances = pgTable('ambulances', {
  id: uuid('id').defaultRandom().primaryKey(),
  unitCode: text('unit_code').notNull().unique(),
  ownershipType: text('ownership_type').notNull().default('THIRD_PARTY'),
  providerId: uuid('provider_id').references(() => providers.id),
  registrationNumber: text('registration_number').notNull(),
  makeModel: text('make_model').notNull(),
  vehicleYear: integer('vehicle_year').notNull().default(2023),
  category: text('category').notNull().default('ALS'),
  status: text('status').notNull().default('AVAILABLE'),
  baseLocation: text('base_location').notNull(),
  territory: text('territory').notNull().default('Lagos'),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  gpsUpdatedAt: timestamp('gps_updated_at', { withTimezone: true }).defaultNow().notNull(),
  gpsSource: text('gps_source').notNull().default('ONBOARD_TELEMETRY'),
  equipmentSummary: text('equipment_summary').notNull().default('Defibrillator, Oxygen, Suction, Trauma Kit'),
  roadworthyUntil: text('roadworthy_until').notNull().default('2027-06-30'),
  insuranceUntil: text('insurance_until').notNull().default('2027-06-30'),
  fuelLevelPct: integer('fuel_level_pct').notNull().default(85),
  mileageKm: integer('mileage_km').notNull().default(24000),
  heading: doublePrecision('heading').notNull().default(0),
  connectivityStatus: text('connectivity_status').notNull().default('ONLINE'),
  equipmentChecklistOk: boolean('equipment_checklist_ok').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const crewMembers = pgTable('crew_members', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id),
  providerId: uuid('provider_id').references(() => providers.id),
  ownershipType: text('ownership_type').notNull().default('THIRD_PARTY'),
  ambulanceId: uuid('ambulance_id').references(() => ambulances.id),
  fullName: text('full_name').notNull(),
  roleType: text('role_type').notNull().default('PARAMEDIC'),
  licenceNumber: text('licence_number').notNull(),
  qualificationSummary: text('qualification_summary').notNull().default('BCLS / ACLS Certified'),
  dutyStatus: text('duty_status').notNull().default('ON_DUTY'),
  verificationStatus: text('verification_status').notNull().default('VERIFIED'),
  phone: text('phone').notNull(),
  rating: doublePrecision('rating').notNull().default(4.8),
  certificationExpiresAt: text('certification_expires_at').notNull().default('2027-12-31'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const hospitals = pgTable('hospitals', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  territory: text('territory').notNull().default('Lagos'),
  address: text('address').notNull(),
  phone: text('phone').notNull(),
  emergencyContact: text('emergency_contact').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  verificationStatus: text('verification_status').notNull().default('VERIFIED'),
  receivingStatus: text('receiving_status').notNull().default('RECEIVING'),
  servicesJson: jsonb('services_json').notNull().default([]),
  icuBedsAvailable: integer('icu_beds_available').notNull().default(0),
  icuStatus: text('icu_status').notNull().default('CONFIRMED_AVAILABLE'),
  generalBedsAvailable: integer('general_beds_available').notNull().default(0),
  generalStatus: text('general_status').notNull().default('CONFIRMED_AVAILABLE'),
  maternityBedsAvailable: integer('maternity_beds_available').notNull().default(0),
  maternityStatus: text('maternity_status').notNull().default('CONFIRMED_AVAILABLE'),
  neonatalBedsAvailable: integer('neonatal_beds_available').notNull().default(0),
  neonatalStatus: text('neonatal_status').notNull().default('CONFIRMED_AVAILABLE'),
  theatreAvailable: boolean('theatre_available').notNull().default(true),
  capacityUpdatedAt: timestamp('capacity_updated_at', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const emergencyRequests = pgTable('emergency_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  referenceCode: text('reference_code').notNull().unique(),
  callerName: text('caller_name').notNull().default('Anonymous Caller'),
  callerPhone: text('caller_phone').notNull(),
  patientUserId: uuid('patient_user_id').references(() => users.id),
  category: text('category').notNull(),
  patientCount: integer('patient_count').notNull().default(1),
  priority: text('priority').notNull().default('HIGH'),
  addressText: text('address_text').notNull(),
  landmark: text('landmark').notNull().default(''),
  description: text('description').notNull().default(''),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  status: text('status').notNull().default('NEW_REQUEST'),
  assignedAmbulanceId: uuid('assigned_ambulance_id').references(() => ambulances.id),
  assignedDispatcherName: text('assigned_dispatcher_name').notNull().default('Unassigned'),
  targetHospitalId: uuid('target_hospital_id').references(() => hospitals.id),
  corporateId: uuid('corporate_id').references(() => corporateAccounts.id),
  guestTrackingToken: text('guest_tracking_token').notNull().default(''),
  paymentCoverage: text('payment_coverage').notNull().default('POST_SERVICE'),
  state: text('state').notNull().default('Lagos'),
  lga: text('lga').notNull().default('Eti-Osa'),
  territory: text('territory').notNull().default('Lagos'),
  etaMinutes: integer('eta_minutes'),
  escalatedReason: text('escalated_reason').notNull().default(''),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
  arrivedAtSceneAt: timestamp('arrived_at_scene_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const emergencyAssignments = pgTable('emergency_assignments', {
  id: uuid('id').defaultRandom().primaryKey(),
  emergencyId: uuid('emergency_id')
    .references(() => emergencyRequests.id, { onDelete: 'cascade' })
    .notNull(),
  ambulanceId: uuid('ambulance_id')
    .references(() => ambulances.id)
    .notNull(),
  providerId: uuid('provider_id').references(() => providers.id),
  dispatcherName: text('dispatcher_name').notNull(),
  matchScore: doublePrecision('match_score').notNull().default(90.0),
  overrideReason: text('override_reason').notNull().default(''),
  idempotencyKey: text('idempotency_key').notNull().default(''),
  attemptNumber: integer('attempt_number').notNull().default(1),
  status: text('status').notNull().default('PENDING_RESPONSE'),
  assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow().notNull(),
  respondedAt: timestamp('responded_at', { withTimezone: true }),
  timedOutAt: timestamp('timed_out_at', { withTimezone: true }),
  timeoutAt: timestamp('timeout_at', { withTimezone: true }).notNull(),
});

export const incidentEvents = pgTable('incident_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  emergencyId: uuid('emergency_id')
    .references(() => emergencyRequests.id, { onDelete: 'cascade' })
    .notNull(),
  eventType: text('event_type').notNull(),
  fromStatus: text('from_status').notNull().default(''),
  toStatus: text('to_status').notNull(),
  actorName: text('actor_name').notNull(),
  actorRole: text('actor_role').notNull(),
  notes: text('notes').notNull().default(''),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const hospitalReferrals = pgTable('hospital_referrals', {
  id: uuid('id').defaultRandom().primaryKey(),
  emergencyId: uuid('emergency_id')
    .references(() => emergencyRequests.id, { onDelete: 'cascade' })
    .notNull(),
  hospitalId: uuid('hospital_id')
    .references(() => hospitals.id)
    .notNull(),
  ambulanceId: uuid('ambulance_id')
    .references(() => ambulances.id)
    .notNull(),
  status: text('status').notNull().default('PENDING'),
  rejectionReason: text('rejection_reason').notNull().default(''),
  clinicalNotes: text('clinical_notes').notNull().default(''),
  expectedArrivalAt: timestamp('expected_arrival_at', { withTimezone: true }),
  handoverSummary: text('handover_summary').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const bloodBanks = pgTable('blood_banks', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerUserId: uuid('owner_user_id').references(() => users.id),
  name: text('name').notNull(),
  territory: text('territory').notNull(),
  licenceNumber: text('licence_number').notNull(),
  address: text('address').notNull(),
  phone: text('phone').notNull(),
  aPosUnits: integer('a_pos_units').notNull().default(0),
  aNegUnits: integer('a_neg_units').notNull().default(0),
  bPosUnits: integer('b_pos_units').notNull().default(0),
  bNegUnits: integer('b_neg_units').notNull().default(0),
  oPosUnits: integer('o_pos_units').notNull().default(0),
  oNegUnits: integer('o_neg_units').notNull().default(0),
  abPosUnits: integer('ab_pos_units').notNull().default(0),
  abNegUnits: integer('ab_neg_units').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const bloodRequests = pgTable('blood_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  bloodBankId: uuid('blood_bank_id')
    .references(() => bloodBanks.id)
    .notNull(),
  hospitalName: text('hospital_name').notNull(),
  bloodGroup: text('blood_group').notNull(),
  units: integer('units').notNull().default(1),
  urgency: text('urgency').notNull().default('EMERGENCY'),
  status: text('status').notNull().default('RESERVED'),
  requestedBy: text('requested_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const oxygenSuppliers = pgTable('oxygen_suppliers', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerUserId: uuid('owner_user_id').references(() => users.id),
  name: text('name').notNull(),
  territory: text('territory').notNull(),
  phone: text('phone').notNull(),
  cylinder50LStock: integer('cylinder_50l_stock').notNull().default(0),
  cylinder10LStock: integer('cylinder_10l_stock').notNull().default(0),
  concentratorStock: integer('concentrator_stock').notNull().default(0),
  pricePerRefillNgn: numeric('price_per_refill_ngn', { precision: 12, scale: 2 }).notNull().default('18500.00'),
  status: text('status').notNull().default('APPROVED'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const oxygenOrders = pgTable('oxygen_orders', {
  id: uuid('id').defaultRandom().primaryKey(),
  supplierId: uuid('supplier_id')
    .references(() => oxygenSuppliers.id)
    .notNull(),
  facilityName: text('facility_name').notNull(),
  cylinderType: text('cylinder_type').notNull(),
  quantity: integer('quantity').notNull().default(1),
  deliveryStatus: text('delivery_status').notNull().default('SCHEDULED'),
  totalNgn: numeric('total_ngn', { precision: 12, scale: 2 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const medicalProducts = pgTable('medical_products', {
  id: uuid('id').defaultRandom().primaryKey(),
  vendorOrgId: uuid('vendor_org_id'),
  vendorName: text('vendor_name').notNull(),
  productName: text('product_name').notNull(),
  category: text('category').notNull(),
  unitPriceNgn: numeric('unit_price_ngn', { precision: 12, scale: 2 }).notNull(),
  stockQty: integer('stock_qty').notNull().default(0),
  leadTimeHours: integer('lead_time_hours').notNull().default(4),
  verified: boolean('verified').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const supplyOrders = pgTable('supply_orders', {
  id: uuid('id').defaultRandom().primaryKey(),
  vendorOrgId: uuid('vendor_org_id'),
  productId: uuid('product_id')
    .references(() => medicalProducts.id)
    .notNull(),
  buyerName: text('buyer_name').notNull(),
  quantity: integer('quantity').notNull().default(1),
  totalNgn: numeric('total_ngn', { precision: 12, scale: 2 }).notNull(),
  status: text('status').notNull().default('ORDERED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const firstResponders = pgTable('first_responders', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(),
  territory: text('territory').notNull(),
  qualification: text('qualification').notNull(),
  licenceRef: text('licence_ref').notNull(),
  verificationStatus: text('verification_status').notNull().default('VERIFIED'),
  availabilityStatus: text('availability_status').notNull().default('AVAILABLE'),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  completedResponses: integer('completed_responses').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const responderAssignments = pgTable('responder_assignments', {
  id: uuid('id').defaultRandom().primaryKey(),
  responderId: uuid('responder_id')
    .references(() => firstResponders.id)
    .notNull(),
  emergencyId: uuid('emergency_id')
    .references(() => emergencyRequests.id, { onDelete: 'cascade' })
    .notNull(),
  status: text('status').notNull().default('NOTIFIED'),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const corporateAccounts = pgTable('corporate_accounts', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerUserId: uuid('owner_user_id').references(() => users.id),
  companyName: text('company_name').notNull(),
  industry: text('industry').notNull(),
  contactPerson: text('contact_person').notNull(),
  email: text('email').notNull(),
  phone: text('phone').notNull(),
  locationsSummary: text('locations_summary').notNull(),
  planTier: text('plan_tier').notNull().default('ENTERPRISE'),
  coveragePct: integer('coverage_pct').notNull().default(100),
  employeeCount: integer('employee_count').notNull().default(50),
  standbyBookings: integer('standby_bookings').notNull().default(0),
  validUntil: text('valid_until').notNull().default('2027-12-31'),
  status: text('status').notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const corporateEmployees = pgTable('corporate_employees', {
  id: uuid('id').defaultRandom().primaryKey(),
  corporateId: uuid('corporate_id')
    .references(() => corporateAccounts.id, { onDelete: 'cascade' })
    .notNull(),
  userId: uuid('user_id').references(() => users.id),
  fullName: text('full_name').notNull(),
  email: text('email').notNull(),
  phone: text('phone').notNull().default(''),
  department: text('department').notNull().default('Operations'),
  employeeCode: text('employee_code').notNull().default(''),
  emergencyContactName: text('emergency_contact_name').notNull().default(''),
  emergencyContactPhone: text('emergency_contact_phone').notNull().default(''),
  status: text('status').notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const corporateStandbyRequests = pgTable('corporate_standby_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  corporateId: uuid('corporate_id')
    .references(() => corporateAccounts.id, { onDelete: 'cascade' })
    .notNull(),
  eventTitle: text('event_title').notNull(),
  location: text('location').notNull(),
  startDate: text('start_date').notNull(),
  ambulanceCategory: text('ambulance_category').notNull().default('ALS'),
  status: text('status').notNull().default('SCHEDULED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const ledgerTransactions = pgTable('ledger_transactions', {
  id: uuid('id').defaultRandom().primaryKey(),
  referenceCode: text('reference_code').notNull().unique(),
  category: text('category').notNull(),
  description: text('description').notNull(),
  debitAccount: text('debit_account').notNull(),
  creditAccount: text('credit_account').notNull(),
  amountNgn: numeric('amount_ngn', { precision: 14, scale: 2 }).notNull(),
  gateway: text('gateway').notNull().default('MONNIFY'),
  monnifyReference: text('monnify_reference').notNull().default(''),
  status: text('status').notNull().default('VERIFIED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const fleetMaintenanceLogs = pgTable('fleet_maintenance_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  ambulanceId: uuid('ambulance_id')
    .references(() => ambulances.id, { onDelete: 'cascade' })
    .notNull(),
  logType: text('log_type').notNull(),
  description: text('description').notNull(),
  costNgn: numeric('cost_ngn', { precision: 12, scale: 2 }).notNull().default('0.00'),
  performedAt: timestamp('performed_at', { withTimezone: true }).defaultNow().notNull(),
});

export const supportTickets = pgTable('support_tickets', {
  id: uuid('id').defaultRandom().primaryKey(),
  ticketRef: text('ticket_ref').notNull().unique(),
  reporterName: text('reporter_name').notNull(),
  roleType: text('role_type').notNull().default('PATIENT'),
  subject: text('subject').notNull(),
  priority: text('priority').notNull().default('MEDIUM'),
  status: text('status').notNull().default('OPEN'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: text('user_id').notNull().default(''),
  actorEmail: text('actor_email').notNull(),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(),
  resource: text('resource').notNull().default(''),
  targetEntity: text('target_entity').notNull(),
  targetId: text('target_id').notNull().default(''),
  result: text('result').notNull().default('SUCCESS'),
  correlationId: text('correlation_id').notNull().default(''),
  ipAddress: text('ip_address').notNull().default(''),
  detailsJson: jsonb('details_json').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const systemSettings = pgTable('system_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  settingKey: text('setting_key').notNull().unique(),
  settingValueJson: jsonb('setting_value_json').notNull().default({}),
  updatedBy: text('updated_by').notNull().default('system'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const emergencyTriageAssessments = pgTable('emergency_triage_assessments', {
  id: uuid('id').defaultRandom().primaryKey(),
  emergencyId: uuid('emergency_id')
    .references(() => emergencyRequests.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  reportedSymptoms: text('reported_symptoms').notNull().default(''),
  consciousness: text('consciousness').notNull().default('ALERT'),
  breathingStatus: text('breathing_status').notNull().default('NORMAL'),
  severeBleeding: boolean('severe_bleeding').notNull().default(false),
  seriousInjury: boolean('serious_injury').notNull().default(false),
  maternityStatus: boolean('maternity_status').notNull().default(false),
  ageGroup: text('age_group').notNull().default('ADULT'),
  knownMedicalInfo: text('known_medical_info').notNull().default(''),
  specialTransportReq: text('special_transport_req').notNull().default(''),
  highRiskFlagsJson: jsonb('high_risk_flags_json').notNull().default([]),
  recommendedPriority: text('recommended_priority').notNull().default('HIGH'),
  confirmedPriority: text('confirmed_priority').notNull().default('HIGH'),
  priorityChangeReason: text('priority_change_reason').notNull().default(''),
  clinicalAssistanceRequested: boolean('clinical_assistance_requested').notNull().default(false),
  assessedBy: text('assessed_by').notNull().default('System Intake'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const emergencyCommunications = pgTable('emergency_communications', {
  id: uuid('id').defaultRandom().primaryKey(),
  emergencyId: uuid('emergency_id')
    .references(() => emergencyRequests.id, { onDelete: 'cascade' })
    .notNull(),
  channel: text('channel').notNull().default('IN_APP'),
  recipientType: text('recipient_type').notNull(),
  recipientName: text('recipient_name').notNull(),
  recipientContact: text('recipient_contact').notNull().default(''),
  messageBody: text('message_body').notNull(),
  deliveryStatus: text('delivery_status').notNull().default('IN_APP_DELIVERED'),
  externalProviderRef: text('external_provider_ref').notNull().default(''),
  senderName: text('sender_name').notNull(),
  senderRole: text('sender_role').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const gpsLocationHistory = pgTable('gps_location_history', {
  id: uuid('id').defaultRandom().primaryKey(),
  ambulanceId: uuid('ambulance_id')
    .references(() => ambulances.id, { onDelete: 'cascade' })
    .notNull(),
  emergencyId: uuid('emergency_id'),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  heading: doublePrecision('heading').notNull().default(0),
  speedKmh: doublePrecision('speed_kmh').notNull().default(0),
  accuracyMeters: integer('accuracy_meters').notNull().default(12),
  gpsSource: text('gps_source').notNull().default('ONBOARD_TELEMETRY'),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
});

export const dispatcherShifts = pgTable('dispatcher_shifts', {
  id: uuid('id').defaultRandom().primaryKey(),
  dispatcherUserId: uuid('dispatcher_user_id'),
  dispatcherName: text('dispatcher_name').notNull(),
  role: text('role').notNull().default('DISPATCHER'),
  territory: text('territory').notNull().default('Lagos'),
  shiftName: text('shift_name').notNull(),
  shiftStart: timestamp('shift_start', { withTimezone: true }).defaultNow().notNull(),
  shiftEnd: timestamp('shift_end', { withTimezone: true }).notNull(),
  attendanceStatus: text('attendance_status').notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const dispatcherHandovers = pgTable('dispatcher_handovers', {
  id: uuid('id').defaultRandom().primaryKey(),
  outgoingDispatcherName: text('outgoing_dispatcher_name').notNull(),
  incomingDispatcherName: text('incoming_dispatcher_name').notNull().default('Incoming Shift Lead'),
  territory: text('territory').notNull().default('Lagos'),
  unresolvedCount: integer('unresolved_count').notNull().default(0),
  pendingAssignmentsCount: integer('pending_assignments_count').notNull().default(0),
  escalatedCount: integer('escalated_count').notNull().default(0),
  pendingReferralsCount: integer('pending_referrals_count').notNull().default(0),
  handoverNotes: text('handover_notes').notNull().default(''),
  snapshotJson: jsonb('snapshot_json').notNull().default({}),
  status: text('status').notNull().default('PENDING_ACKNOWLEDGEMENT'),
  acknowledgedBy: text('acknowledged_by').notNull().default(''),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const massCasualtyIncidents = pgTable('mass_casualty_incidents', {
  id: uuid('id').defaultRandom().primaryKey(),
  incidentCode: text('incident_code').notNull().unique(),
  title: text('title').notNull(),
  location: text('location').notNull(),
  territory: text('territory').notNull().default('Lagos'),
  lat: doublePrecision('lat').notNull().default(6.4541),
  lng: doublePrecision('lng').notNull().default(3.4284),
  estimatedPatients: integer('estimated_patients').notNull().default(5),
  stagingArea: text('staging_area').notNull().default('Primary Incident Perimeter'),
  commanderName: text('commander_name').notNull(),
  status: text('status').notNull().default('ACTIVE'),
  assignedAmbulanceIdsJson: jsonb('assigned_ambulance_ids_json').notNull().default([]),
  participatingHospitalIdsJson: jsonb('participating_hospital_ids_json').notNull().default([]),
  assignedResponderIdsJson: jsonb('assigned_responder_ids_json').notNull().default([]),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const massCasualtyPatients = pgTable('mass_casualty_patients', {
  id: uuid('id').defaultRandom().primaryKey(),
  incidentId: uuid('incident_id')
    .references(() => massCasualtyIncidents.id, { onDelete: 'cascade' })
    .notNull(),
  tagCode: text('tag_code').notNull(),
  triageColor: text('triage_color').notNull().default('YELLOW'),
  ageGroup: text('age_group').notNull().default('ADULT'),
  conditionSummary: text('condition_summary').notNull().default(''),
  assignedAmbulanceId: uuid('assigned_ambulance_id'),
  destinationHospitalId: uuid('destination_hospital_id'),
  status: text('status').notNull().default('AWAITING_EVACUATION'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const standbyRecommendations = pgTable('standby_recommendations', {
  id: uuid('id').defaultRandom().primaryKey(),
  territory: text('territory').notNull().default('Lagos'),
  zoneName: text('zone_name').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  recommendedUnits: integer('recommended_units').notNull().default(1),
  demandScore: doublePrecision('demand_score').notNull().default(75.0),
  rationale: text('rationale').notNull(),
  status: text('status').notNull().default('PROPOSED'),
  reviewedBy: text('reviewed_by').notNull().default(''),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const dispatchNotificationLogs = pgTable('dispatch_notification_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  eventType: text('event_type').notNull(),
  emergencyId: uuid('emergency_id'),
  channel: text('channel').notNull().default('IN_APP'),
  recipientRole: text('recipient_role').notNull().default('DISPATCHER'),
  title: text('title').notNull(),
  body: text('body').notNull(),
  status: text('status').notNull().default('DELIVERED'),
  attempts: integer('attempts').notNull().default(1),
  lastError: text('last_error').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
