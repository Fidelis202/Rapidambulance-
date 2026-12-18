import {
  boolean,
  doublePrecision,
  index,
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
  locationConfidence: text('location_confidence').notNull().default('UNKNOWN'), // HIGH | MEDIUM | LOW | STALE | CONFLICTING | OFFLINE | UNKNOWN
  currentAccuracyMeters: doublePrecision('current_accuracy_meters').notNull().default(12),
  currentSpeedKmh: doublePrecision('current_speed_kmh').notNull().default(0),
  lastVehicleGpsAt: timestamp('last_vehicle_gps_at', { withTimezone: true }),
  lastPhoneGpsAt: timestamp('last_phone_gps_at', { withTimezone: true }),
  trackingDiscrepancyActive: boolean('tracking_discrepancy_active').notNull().default(false),
  activeDriverId: uuid('active_driver_id'),
  activeDutySessionId: uuid('active_duty_session_id'),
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
  guestTrackingExpiresAt: timestamp('guest_tracking_expires_at', { withTimezone: true }),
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

export const gpsLocationHistory = pgTable(
  'gps_location_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ambulanceId: uuid('ambulance_id')
      .references(() => ambulances.id, { onDelete: 'cascade' })
      .notNull(),
    emergencyId: uuid('emergency_id'),
    driverId: uuid('driver_id'),
    dutySessionId: uuid('duty_session_id'),
    assignmentId: uuid('assignment_id'),
    deviceId: uuid('device_id'),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    heading: doublePrecision('heading').notNull().default(0),
    speedKmh: doublePrecision('speed_kmh').notNull().default(0),
    accuracyMeters: integer('accuracy_meters').notNull().default(12),
    gpsSource: text('gps_source').notNull().default('ONBOARD_TELEMETRY'), // VEHICLE_GPS | DRIVER_PHONE_GPS | MANUAL_FALLBACK | ONBOARD_TELEMETRY
    isBuffered: boolean('is_buffered').notNull().default(false),
    isRejected: boolean('is_rejected').notNull().default(false),
    rejectionReason: text('rejection_reason').notNull().default(''),
    discrepancyFlag: boolean('discrepancy_flag').notNull().default(false),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_gps_hist_amb_recorded').on(table.ambulanceId, table.recordedAt),
    index('idx_gps_hist_session').on(table.dutySessionId),
  ],
);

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

// ==================== PHASE 1–5 ADVANCED ECOSYSTEM TABLES ====================

// Feature 1: RapidID Digital Medical Identity (encrypted at rest, opaque QR hash)
export const rapidIds = pgTable('rapid_ids', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  rapidIdCode: text('rapid_id_code').notNull().unique(),
  qrTokenHash: text('qr_token_hash').notNull().unique(),
  qrTokenLast4: text('qr_token_last4').notNull().default(''),
  bloodGroupVerified: boolean('blood_group_verified').notNull().default(false),
  bloodGroup: text('blood_group').notNull().default(''),
  encryptedMedicalJson: text('encrypted_medical_json').notNull(),
  preferredHospitalId: uuid('preferred_hospital_id').references(() => hospitals.id),
  allowNonEmergencyView: boolean('allow_non_emergency_view').notNull().default(false),
  allowEmergencyBreakGlass: boolean('allow_emergency_break_glass').notNull().default(true),
  shareWithFamily: boolean('share_with_family').notNull().default(false),
  ndpaConsentVersion: text('ndpa_consent_version').notNull().default('NDPA-2023-v1'),
  ndpaConsentAt: timestamp('ndpa_consent_at', { withTimezone: true }).defaultNow().notNull(),
  consentWithdrawnAt: timestamp('consent_withdrawn_at', { withTimezone: true }),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const rapidIdAccessLogs = pgTable('rapid_id_access_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  rapidId: uuid('rapid_id')
    .references(() => rapidIds.id, { onDelete: 'cascade' })
    .notNull(),
  accessorUserId: text('accessor_user_id').notNull(),
  accessorName: text('accessor_name').notNull(),
  accessorRole: text('accessor_role').notNull(),
  accessorOrgId: text('accessor_org_id').notNull().default(''),
  accessMode: text('access_mode').notNull().default('STANDARD'),
  reason: text('reason').notNull(),
  fieldsAccessedJson: jsonb('fields_accessed_json').notNull().default([]),
  ipAddress: text('ip_address').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Feature 2: Family Emergency Circle
export const familyGroups = pgTable('family_groups', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerUserId: uuid('owner_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  groupName: text('group_name').notNull(),
  defaultNotifySms: boolean('default_notify_sms').notNull().default(true),
  defaultNotifyInApp: boolean('default_notify_in_app').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const familyMembers = pgTable('family_members', {
  id: uuid('id').defaultRandom().primaryKey(),
  familyGroupId: uuid('family_group_id')
    .references(() => familyGroups.id, { onDelete: 'cascade' })
    .notNull(),
  linkedUserId: uuid('linked_user_id').references(() => users.id),
  fullName: text('full_name').notNull(),
  relationship: text('relationship').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull().default(''),
  dateOfBirth: text('date_of_birth').notNull().default(''),
  bloodGroup: text('blood_group').notNull().default(''),
  allergiesNote: text('allergies_note').notNull().default(''),
  isDependant: boolean('is_dependant').notNull().default(false),
  canTrackEmergencies: boolean('can_track_emergencies').notNull().default(true),
  canViewMedicalSummary: boolean('can_view_medical_summary').notNull().default(false),
  notifyOnSos: boolean('notify_on_sos').notNull().default(true),
  consentStatus: text('consent_status').notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const familyNotifications = pgTable('family_notifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  familyGroupId: uuid('family_group_id')
    .references(() => familyGroups.id, { onDelete: 'cascade' })
    .notNull(),
  emergencyId: uuid('emergency_id').references(() => emergencyRequests.id, { onDelete: 'cascade' }),
  recipientName: text('recipient_name').notNull(),
  recipientPhone: text('recipient_phone').notNull(),
  channel: text('channel').notNull().default('IN_APP'),
  trackingShareToken: text('tracking_share_token').notNull().default(''),
  trackingExpiresAt: timestamp('tracking_expires_at', { withTimezone: true }),
  messageBody: text('message_body').notNull(),
  deliveryStatus: text('delivery_status').notNull().default('IN_APP_RECORDED'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Feature 3: Low-Network Emergency Channels (SMS / USSD / Voice / WhatsApp)
export const emergencyChannelLogs = pgTable('emergency_channel_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  channel: text('channel').notNull(), // SMS | USSD | VOICE | WHATSAPP
  senderContact: text('sender_contact').notNull(),
  rawPayload: text('raw_payload').notNull(),
  parsedLocation: text('parsed_location').notNull().default(''),
  parsedCategory: text('parsed_category').notNull().default(''),
  parsedCallback: text('parsed_callback').notNull().default(''),
  locationPrecision: text('location_precision').notNull().default('APPROXIMATE_TEXT'),
  signatureVerified: boolean('signature_verified').notNull().default(false),
  gatewayStatus: text('gateway_status').notNull().default('RECEIVED_UNVERIFIED'),
  linkedEmergencyId: uuid('linked_emergency_id').references(() => emergencyRequests.id),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const ussdSessions = pgTable('ussd_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  sessionId: text('session_id').notNull().unique(),
  phoneNumber: text('phone_number').notNull(),
  serviceCode: text('service_code').notNull().default('*347*112#'),
  currentStep: text('current_step').notNull().default('WELCOME'),
  dataJson: jsonb('data_json').notNull().default({}),
  status: text('status').notNull().default('ACTIVE'),
  linkedEmergencyId: uuid('linked_emergency_id'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Feature 4: RapidCare Family & Corporate Membership
export const membershipPlans = pgTable('membership_plans', {
  id: uuid('id').defaultRandom().primaryKey(),
  planCode: text('plan_code').notNull().unique(),
  name: text('name').notNull(),
  membershipType: text('membership_type').notNull(), // INDIVIDUAL | FAMILY | SMALL_BUSINESS | CORPORATE | INSTITUTIONAL | EVENT_COVERAGE
  priceNgn: numeric('price_ngn', { precision: 12, scale: 2 }).notNull(),
  billingCycle: text('billing_cycle').notNull().default('ANNUAL'), // MONTHLY | ANNUAL | EVENT
  maxBeneficiaries: integer('max_beneficiaries').notNull().default(1),
  serviceTerritoriesJson: jsonb('service_territories_json').notNull().default(['Lagos']),
  benefitsJson: jsonb('benefits_json').notNull().default([]),
  coverageLimitsText: text('coverage_limits_text').notNull().default(''),
  cancellationPolicy: text('cancellation_policy').notNull().default('Cancel anytime before renewal date; no automatic debit without consent.'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const memberships = pgTable('memberships', {
  id: uuid('id').defaultRandom().primaryKey(),
  planId: uuid('plan_id')
    .references(() => membershipPlans.id)
    .notNull(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  corporateId: uuid('corporate_id').references(() => corporateAccounts.id),
  sponsorName: text('sponsor_name').notNull().default('Self-funded'),
  status: text('status').notNull().default('PENDING_PAYMENT'), // PENDING_PAYMENT | ACTIVE | EXPIRED | CANCELLED
  autoDebitAuthorized: boolean('auto_debit_authorized').notNull().default(false),
  startsAt: timestamp('starts_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  paymentReference: text('payment_reference').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const membershipBeneficiaries = pgTable('membership_beneficiaries', {
  id: uuid('id').defaultRandom().primaryKey(),
  membershipId: uuid('membership_id')
    .references(() => memberships.id, { onDelete: 'cascade' })
    .notNull(),
  fullName: text('full_name').notNull(),
  relationship: text('relationship').notNull().default('SELF'),
  status: text('status').notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Feature 6: Hospital Capacity Audit History
export const hospitalCapacityHistory = pgTable('hospital_capacity_history', {
  id: uuid('id').defaultRandom().primaryKey(),
  hospitalId: uuid('hospital_id')
    .references(() => hospitals.id, { onDelete: 'cascade' })
    .notNull(),
  reportedByUserId: text('reported_by_user_id').notNull(),
  reportedByName: text('reported_by_name').notNull(),
  receivingStatus: text('receiving_status').notNull(),
  icuBedsAvailable: integer('icu_beds_available').notNull().default(0),
  icuStatus: text('icu_status').notNull().default('UNKNOWN'),
  generalBedsAvailable: integer('general_beds_available').notNull().default(0),
  generalStatus: text('general_status').notNull().default('UNKNOWN'),
  maternityBedsAvailable: integer('maternity_beds_available').notNull().default(0),
  maternityStatus: text('maternity_status').notNull().default('UNKNOWN'),
  neonatalBedsAvailable: integer('neonatal_beds_available').notNull().default(0),
  neonatalStatus: text('neonatal_status').notNull().default('UNKNOWN'),
  theatreAvailable: boolean('theatre_available').notNull().default(false),
  source: text('source').notNull().default('HOSPITAL_PORTAL'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Feature 7: Digital Pre-Arrival Hospital Handover
export const patientHandovers = pgTable('patient_handovers', {
  id: uuid('id').defaultRandom().primaryKey(),
  emergencyId: uuid('emergency_id')
    .references(() => emergencyRequests.id, { onDelete: 'cascade' })
    .notNull(),
  hospitalId: uuid('hospital_id')
    .references(() => hospitals.id)
    .notNull(),
  ambulanceId: uuid('ambulance_id').references(() => ambulances.id),
  rapidIdCode: text('rapid_id_code').notNull().default(''),
  patientLabel: text('patient_label').notNull().default('Unidentified Patient'),
  emergencyCategory: text('emergency_category').notNull(),
  presentingConcerns: text('presenting_concerns').notNull(),
  observationsJson: jsonb('observations_json').notNull().default({}),
  careProvided: text('care_provided').notNull().default(''),
  allergiesAndHistory: text('allergies_and_history').notNull().default(''),
  specialReceivingNeeds: text('special_receiving_needs').notNull().default(''),
  etaMinutes: integer('eta_minutes'),
  status: text('status').notNull().default('SENT'), // SENT | ACKNOWLEDGED | INFO_REQUESTED | COMPLETED
  hospitalResponseNote: text('hospital_response_note').notNull().default(''),
  preparedByUserId: text('prepared_by_user_id').notNull(),
  preparedByName: text('prepared_by_name').notNull(),
  acknowledgedByName: text('acknowledged_by_name').notNull().default(''),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Feature 13 & 14: RapidFleet OS Inspections, Fuel, Expenses & Compliance Decisions
export const vehicleInspections = pgTable('vehicle_inspections', {
  id: uuid('id').defaultRandom().primaryKey(),
  ambulanceId: uuid('ambulance_id')
    .references(() => ambulances.id, { onDelete: 'cascade' })
    .notNull(),
  inspectorName: text('inspector_name').notNull(),
  inspectorRole: text('inspector_role').notNull(),
  overallResult: text('overall_result').notNull().default('PASS'), // PASS | FAIL | CONDITIONAL
  roadworthyOk: boolean('roadworthy_ok').notNull().default(true),
  insuranceOk: boolean('insurance_ok').notNull().default(true),
  medicalEquipmentOk: boolean('medical_equipment_ok').notNull().default(true),
  oxygenLevelOk: boolean('oxygen_level_ok').notNull().default(true),
  commsOk: boolean('comms_ok').notNull().default(true),
  deficienciesNote: text('deficiencies_note').notNull().default(''),
  nextInspectionDue: text('next_inspection_due').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const fleetFuelRecords = pgTable('fleet_fuel_records', {
  id: uuid('id').defaultRandom().primaryKey(),
  ambulanceId: uuid('ambulance_id')
    .references(() => ambulances.id, { onDelete: 'cascade' })
    .notNull(),
  litres: doublePrecision('litres').notNull(),
  costNgn: numeric('cost_ngn', { precision: 12, scale: 2 }).notNull(),
  odometerKm: integer('odometer_km').notNull().default(0),
  stationName: text('station_name').notNull().default(''),
  recordedBy: text('recorded_by').notNull(),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
});

export const fleetExpenses = pgTable('fleet_expenses', {
  id: uuid('id').defaultRandom().primaryKey(),
  ambulanceId: uuid('ambulance_id')
    .references(() => ambulances.id, { onDelete: 'cascade' })
    .notNull(),
  category: text('category').notNull(), // REPAIR | SERVICE | INSURANCE | TYRES | EQUIPMENT | LICENCE | OTHER
  description: text('description').notNull(),
  amountNgn: numeric('amount_ngn', { precision: 12, scale: 2 }).notNull(),
  recordedBy: text('recorded_by').notNull(),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
});

// Feature 15: Health Insurance & HMO Integration
export const insuranceProviders = pgTable('insurance_providers', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  nhiaCode: text('nhia_code').notNull().default(''),
  adapterKey: text('adapter_key').notNull().default('MANUAL_VERIFICATION'),
  contactEmail: text('contact_email').notNull().default(''),
  contactPhone: text('contact_phone').notNull().default(''),
  status: text('status').notNull().default('PENDING_INTEGRATION'), // ACTIVE | PENDING_INTEGRATION | SUSPENDED
  coverageSummary: text('coverage_summary').notNull().default('Emergency ambulance transport subject to plan benefits.'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const insuranceEligibilityChecks = pgTable('insurance_eligibility_checks', {
  id: uuid('id').defaultRandom().primaryKey(),
  providerId: uuid('provider_id')
    .references(() => insuranceProviders.id)
    .notNull(),
  memberNumber: text('member_number').notNull(),
  patientName: text('patient_name').notNull(),
  requestedCategory: text('requested_category').notNull(),
  status: text('status').notNull().default('MANUAL_VERIFICATION_REQUIRED'),
  corporateId: uuid('corporate_id').references(() => corporateAccounts.id),
  notes: text('notes').notNull().default(''),
  checkedBy: text('checked_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const insuranceAuthorisations = pgTable('insurance_authorisations', {
  id: uuid('id').defaultRandom().primaryKey(),
  providerId: uuid('provider_id')
    .references(() => insuranceProviders.id)
    .notNull(),
  emergencyId: uuid('emergency_id').references(() => emergencyRequests.id),
  memberNumber: text('member_number').notNull(),
  authorisationCode: text('authorisation_code').notNull(),
  approvedLimitNgn: numeric('approved_limit_ngn', { precision: 12, scale: 2 }).notNull().default('0.00'),
  status: text('status').notNull().default('PENDING'), // PENDING | APPROVED | DECLINED
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const insuranceClaims = pgTable('insurance_claims', {
  id: uuid('id').defaultRandom().primaryKey(),
  providerId: uuid('provider_id')
    .references(() => insuranceProviders.id)
    .notNull(),
  emergencyId: uuid('emergency_id').references(() => emergencyRequests.id),
  corporateId: uuid('corporate_id').references(() => corporateAccounts.id),
  claimRef: text('claim_ref').notNull().unique(),
  memberNumber: text('member_number').notNull(),
  claimedAmountNgn: numeric('claimed_amount_ngn', { precision: 12, scale: 2 }).notNull(),
  status: text('status').notNull().default('SUBMITTED'), // SUBMITTED | UNDER_REVIEW | APPROVED | PAID | REJECTED
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Feature 18 & 20: Air & Water Rescue + Emergency Network Partnership Management
export const partnerOrganisations = pgTable('partner_organisations', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  partnerType: text('partner_type').notNull(), // AIR_AMBULANCE | BOAT_AMBULANCE | WATER_RESCUE | HOSPITAL | PROVIDER | BLOOD_BANK | OXYGEN_SUPPLIER | MEDICAL_VENDOR | HMO | CORPORATE | EVENT_ORGANISER
  territory: text('territory').notNull().default('Lagos'),
  contactPerson: text('contact_person').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  licenceRef: text('licence_ref').notNull().default(''),
  fleetOrAssetSummary: text('fleet_or_asset_summary').notNull().default(''),
  serviceLimitations: text('service_limitations').notNull().default(''),
  approvalStatus: text('approval_status').notNull().default('PENDING_REVIEW'), // PENDING_REVIEW | APPROVED | SUSPENDED | REJECTED
  agreementValidUntil: text('agreement_valid_until').notNull().default(''),
  operationalActive: boolean('operational_active').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Feature 12: RapidAssist Multilingual AI Interaction Logs (minimised, non-diagnostic)
export const aiInteractionLogs = pgTable('ai_interaction_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: text('user_id').notNull().default('guest'),
  language: text('language').notNull().default('en'), // en | pcm
  channel: text('channel').notNull().default('RAPIDASSIST_WEB'),
  summary: text('summary').notNull(),
  detectedCategory: text('detected_category').notNull().default(''),
  urgencySignal: text('urgency_signal').notNull().default('STANDARD'),
  escalatedToHuman: boolean('escalated_to_human').notNull().default(false),
  modelUsed: text('model_used').notNull().default('gemini-4-hydrogen'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// ==================== HYBRID VEHICLE & DRIVER GPS TRACKING SYSTEM ====================

export const gpsDeviceProviders = pgTable('gps_device_providers', {
  id: uuid('id').defaultRandom().primaryKey(),
  providerKey: text('provider_key').notNull().unique(), // e.g. TRACCAR_HTTP | TELTONIKA_GATEWAY | GENERIC_WEBHOOK | QUECLINK_API
  displayName: text('display_name').notNull(),
  protocolType: text('protocol_type').notNull().default('HTTP_WEBHOOK'), // HTTP_WEBHOOK | REST_POLLING | TCP_GATEWAY | CLOUD_API
  authScheme: text('auth_scheme').notNull().default('HMAC_SHA256'), // HMAC_SHA256 | BEARER_DEVICE_TOKEN | API_KEY_HEADER
  signatureHeader: text('signature_header').notNull().default('x-gps-signature'),
  status: text('status').notNull().default('ACTIVE'), // ACTIVE | PENDING_CREDENTIALS | DISABLED
  configMetaJson: jsonb('config_meta_json').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const gpsDevices = pgTable(
  'gps_devices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    deviceRef: text('device_ref').notNull().unique(), // Unique hardware reference / serial
    imeiMasked: text('imei_masked').notNull().default(''),
    ambulanceId: uuid('ambulance_id')
      .references(() => ambulances.id, { onDelete: 'cascade' })
      .notNull(),
    providerId: uuid('provider_id').references(() => providers.id), // Owning ambulance provider (null for COMPANY_OWNED)
    ownershipType: text('ownership_type').notNull().default('COMPANY_OWNED'),
    integrationProviderId: uuid('integration_provider_id').references(() => gpsDeviceProviders.id),
    providerKey: text('provider_key').notNull().default('GENERIC_WEBHOOK'),
    simStatus: text('sim_status').notNull().default('UNKNOWN'), // ACTIVE | LOW_DATA | INACTIVE | UNKNOWN
    installationStatus: text('installation_status').notNull().default('INSTALLED'), // PENDING_INSTALL | INSTALLED | REMOVED | FAULTY
    deviceStatus: text('device_status').notNull().default('ONLINE'), // ONLINE | STALE | OFFLINE | TAMPERED | DISABLED
    deviceSecretHash: text('device_secret_hash').notNull(), // SHA-256 hash of device webhook token (raw shown once)
    deviceSecretLast4: text('device_secret_last4').notNull().default(''),
    lastReportAt: timestamp('last_report_at', { withTimezone: true }),
    lastLat: doublePrecision('last_lat'),
    lastLng: doublePrecision('last_lng'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_gps_devices_ambulance').on(table.ambulanceId),
    index('idx_gps_devices_provider').on(table.providerId),
    index('idx_gps_devices_status').on(table.deviceStatus),
  ],
);

export const driverTrackingSessions = pgTable(
  'driver_tracking_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ambulanceId: uuid('ambulance_id')
      .references(() => ambulances.id, { onDelete: 'cascade' })
      .notNull(),
    driverUserId: uuid('driver_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    crewMemberId: uuid('crew_member_id').references(() => crewMembers.id),
    providerId: uuid('provider_id').references(() => providers.id),
    ownershipType: text('ownership_type').notNull().default('COMPANY_OWNED'),
    deviceIdentifier: text('device_identifier').notNull().default(''), // Pseudonymous browser/app device ID
    trackingSource: text('tracking_source').notNull().default('DRIVER_PHONE_GPS'), // DRIVER_PHONE_GPS | ANDROID_BACKGROUND
    status: text('status').notNull().default('ACTIVE'), // ACTIVE | STOPPED | EXPIRED
    policyAcknowledged: boolean('policy_acknowledged').notNull().default(true),
    consentTimestamp: timestamp('consent_timestamp', { withTimezone: true }).defaultNow().notNull(),
    reportingIntervalSec: integer('reporting_interval_sec').notNull().default(30),
    backgroundSupported: boolean('background_supported').notNull().default(false),
    networkStatus: text('network_status').notNull().default('ONLINE'),
    lastHeartbeatAt: timestamp('last_heartbeat_at', { withTimezone: true }),
    lastLat: doublePrecision('last_lat'),
    lastLng: doublePrecision('last_lng'),
    lastAccuracyMeters: doublePrecision('last_accuracy_meters'),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    stoppedAt: timestamp('stopped_at', { withTimezone: true }),
    stopReason: text('stop_reason').notNull().default(''),
  },
  (table) => [
    index('idx_driver_sess_amb_status').on(table.ambulanceId, table.status),
    index('idx_driver_sess_driver_status').on(table.driverUserId, table.status),
  ],
);

export const ambulanceLocations = pgTable(
  'ambulance_locations',
  {
    ambulanceId: uuid('ambulance_id')
      .references(() => ambulances.id, { onDelete: 'cascade' })
      .primaryKey(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    selectedSource: text('selected_source').notNull().default('ONBOARD_TELEMETRY'), // VEHICLE_GPS | DRIVER_PHONE_GPS | MANUAL_FALLBACK | ONBOARD_TELEMETRY
    confidence: text('confidence').notNull().default('MEDIUM'), // HIGH | MEDIUM | LOW | STALE | CONFLICTING | OFFLINE
    accuracyMeters: doublePrecision('accuracy_meters').notNull().default(12),
    speedKmh: doublePrecision('speed_kmh').notNull().default(0),
    heading: doublePrecision('heading').notNull().default(0),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
    driverId: uuid('driver_id'),
    dutySessionId: uuid('duty_session_id'),
    assignmentId: uuid('assignment_id'),
    vehicleGpsLat: doublePrecision('vehicle_gps_lat'),
    vehicleGpsLng: doublePrecision('vehicle_gps_lng'),
    vehicleGpsAccuracy: doublePrecision('vehicle_gps_accuracy'),
    vehicleGpsAt: timestamp('vehicle_gps_at', { withTimezone: true }),
    phoneGpsLat: doublePrecision('phone_gps_lat'),
    phoneGpsLng: doublePrecision('phone_gps_lng'),
    phoneGpsAccuracy: doublePrecision('phone_gps_accuracy'),
    phoneGpsAt: timestamp('phone_gps_at', { withTimezone: true }),
    isStale: boolean('is_stale').notNull().default(false),
    hasDiscrepancy: boolean('has_discrepancy').notNull().default(false),
    discrepancyMeters: doublePrecision('discrepancy_meters'),
    recommendedIntervalSec: integer('recommended_interval_sec').notNull().default(30),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_amb_loc_recorded').on(table.recordedAt),
    index('idx_amb_loc_source_conf').on(table.selectedSource, table.confidence),
  ],
);

export const locationDiscrepancies = pgTable(
  'location_discrepancies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ambulanceId: uuid('ambulance_id')
      .references(() => ambulances.id, { onDelete: 'cascade' })
      .notNull(),
    vehicleLat: doublePrecision('vehicle_lat').notNull(),
    vehicleLng: doublePrecision('vehicle_lng').notNull(),
    vehicleRecordedAt: timestamp('vehicle_recorded_at', { withTimezone: true }).notNull(),
    phoneLat: doublePrecision('phone_lat').notNull(),
    phoneLng: doublePrecision('phone_lng').notNull(),
    phoneRecordedAt: timestamp('phone_recorded_at', { withTimezone: true }).notNull(),
    distanceMeters: doublePrecision('distance_meters').notNull(),
    severity: text('severity').notNull().default('WARNING'), // WARNING | CRITICAL
    status: text('status').notNull().default('OPEN'), // OPEN | ACKNOWLEDGED | RESOLVED
    notes: text('notes').notNull().default(''),
    detectedAt: timestamp('detected_at', { withTimezone: true }).defaultNow().notNull(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolvedBy: text('resolved_by').notNull().default(''),
  },
  (table) => [
    index('idx_loc_disc_amb_status').on(table.ambulanceId, table.status),
    index('idx_loc_disc_detected').on(table.detectedAt),
  ],
);

export const trackingWebhookEvents = pgTable(
  'tracking_webhook_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    providerKey: text('provider_key').notNull().default('GENERIC_WEBHOOK'),
    deviceRef: text('device_ref').notNull(),
    ambulanceId: uuid('ambulance_id').references(() => ambulances.id, { onDelete: 'set null' }),
    signatureVerified: boolean('signature_verified').notNull().default(false),
    processingStatus: text('processing_status').notNull().default('ACCEPTED'), // ACCEPTED | DEDUPLICATED | REJECTED
    rejectionReason: text('rejection_reason').notNull().default(''),
    payloadJson: jsonb('payload_json').notNull().default({}),
    receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_track_wh_device').on(table.deviceRef, table.receivedAt),
  ],
);

export const trackingDeviceHealth = pgTable(
  'tracking_device_health',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    deviceId: uuid('device_id')
      .references(() => gpsDevices.id, { onDelete: 'cascade' })
      .notNull(),
    ambulanceId: uuid('ambulance_id')
      .references(() => ambulances.id, { onDelete: 'cascade' })
      .notNull(),
    batteryPct: integer('battery_pct'),
    signalStrength: integer('signal_strength'), // 0-100 or RSSI
    satelliteCount: integer('satellite_count'),
    onlineStatus: text('online_status').notNull().default('ONLINE'), // ONLINE | DEGRADED | OFFLINE
    lastError: text('last_error').notNull().default(''),
    reportedAt: timestamp('reported_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_track_health_dev_reported').on(table.deviceId, table.reportedAt),
  ],
);
