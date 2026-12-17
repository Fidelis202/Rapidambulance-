export type RoleKey =
  | 'PATIENT'
  | 'AMBULANCE_PROVIDER_OWNER'
  | 'PROVIDER_MANAGER'
  | 'PROVIDER_STAFF'
  | 'FLEET_MANAGER'
  | 'FLEET_DRIVER'
  | 'AMBULANCE_CREW'
  | 'HOSPITAL_ADMIN'
  | 'HOSPITAL_STAFF'
  | 'BLOOD_BANK_ADMIN'
  | 'OXYGEN_SUPPLIER'
  | 'MEDICAL_VENDOR'
  | 'DISPATCHER'
  | 'DISPATCH_SUPERVISOR'
  | 'OPERATIONS_MANAGER'
  | 'CORPORATE_ADMIN'
  | 'CORPORATE_HR'
  | 'CORPORATE_EMPLOYEE'
  | 'RESPONDER_ADMIN'
  | 'FIRST_RESPONDER'
  | 'SUPER_ADMIN';

export type PortalKey =
  | 'public'
  | 'patient'
  | 'provider'
  | 'fleet'
  | 'hospital'
  | 'logistics'
  | 'dispatch'
  | 'corporate'
  | 'responder'
  | 'admin';

export type AccountStatus =
  | 'PENDING'
  | 'ACTIVE'
  | 'SUSPENDED'
  | 'REJECTED'
  | 'DEACTIVATED'
  | 'EXPIRED';

export type VerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED';

export type OrganisationType =
  | ''
  | 'PROVIDER'
  | 'OWNED_FLEET'
  | 'HOSPITAL'
  | 'BLOOD_BANK'
  | 'OXYGEN_SUPPLIER'
  | 'MEDICAL_VENDOR'
  | 'CORPORATE'
  | 'RESPONDER';

export const ALL_PERMISSIONS = [
  'emergency:create',
  'emergency:read_own',
  'emergency:read_assigned',
  'emergency:read_all',
  'emergency:assign',
  'emergency:escalate',
  'emergency:update_status',
  'ambulance:read_assigned',
  'ambulance:read_organisation',
  'ambulance:manage_organisation',
  'ambulance:read_all',
  'fleet:manage_owned',
  'fleet:maintenance_log',
  'fleet:read_assigned',
  'crew:manage_organisation',
  'provider:read_own',
  'provider:manage_own',
  'provider:approve',
  'hospital:read_own',
  'hospital:manage_own',
  'hospital:approve',
  'referral:manage_own',
  'logistics:read_own',
  'logistics:manage_own',
  'logistics:order',
  'responder:read_assigned',
  'responder:manage_own',
  'responder:approve',
  'corporate:read_own',
  'corporate:manage_own',
  'corporate:read_incidents',
  'corporate:standby_request',
  'finance:read_own',
  'finance:manage',
  'users:manage',
  'roles:manage',
  'permissions:manage',
  'settings:manage',
  'audit:read',
] as const;

export type PermissionKey = (typeof ALL_PERMISSIONS)[number];

export interface RoleDefinition {
  role: RoleKey;
  label: string;
  portal: Exclude<PortalKey, 'public'>;
  organisationType: OrganisationType;
  defaultPath: string;
  defaultPermissions: PermissionKey[];
}

export const ROLE_DEFINITIONS: Record<RoleKey, RoleDefinition> = {
  PATIENT: {
    role: 'PATIENT',
    label: 'Patient / Family',
    portal: 'patient',
    organisationType: '',
    defaultPath: '/patient/dashboard',
    defaultPermissions: ['emergency:create', 'emergency:read_own'],
  },
  AMBULANCE_PROVIDER_OWNER: {
    role: 'AMBULANCE_PROVIDER_OWNER',
    label: 'Ambulance Provider Owner',
    portal: 'provider',
    organisationType: 'PROVIDER',
    defaultPath: '/provider/dashboard',
    defaultPermissions: [
      'provider:read_own',
      'provider:manage_own',
      'ambulance:read_organisation',
      'ambulance:manage_organisation',
      'crew:manage_organisation',
      'emergency:read_assigned',
      'emergency:update_status',
      'finance:read_own',
    ],
  },
  PROVIDER_MANAGER: {
    role: 'PROVIDER_MANAGER',
    label: 'Provider Operations Manager',
    portal: 'provider',
    organisationType: 'PROVIDER',
    defaultPath: '/provider/dashboard',
    defaultPermissions: [
      'provider:read_own',
      'ambulance:read_organisation',
      'ambulance:manage_organisation',
      'crew:manage_organisation',
      'emergency:read_assigned',
      'emergency:update_status',
    ],
  },
  PROVIDER_STAFF: {
    role: 'PROVIDER_STAFF',
    label: 'Provider Staff / Crew',
    portal: 'provider',
    organisationType: 'PROVIDER',
    defaultPath: '/provider/assignments',
    defaultPermissions: [
      'provider:read_own',
      'ambulance:read_assigned',
      'emergency:read_assigned',
      'emergency:update_status',
    ],
  },
  FLEET_MANAGER: {
    role: 'FLEET_MANAGER',
    label: 'Owned Fleet Manager',
    portal: 'fleet',
    organisationType: 'OWNED_FLEET',
    defaultPath: '/fleet/dashboard',
    defaultPermissions: [
      'fleet:manage_owned',
      'fleet:maintenance_log',
      'ambulance:read_organisation',
      'crew:manage_organisation',
      'emergency:read_assigned',
    ],
  },
  FLEET_DRIVER: {
    role: 'FLEET_DRIVER',
    label: 'Owned Fleet Driver',
    portal: 'fleet',
    organisationType: 'OWNED_FLEET',
    defaultPath: '/fleet/schedules',
    defaultPermissions: [
      'fleet:read_assigned',
      'ambulance:read_assigned',
      'emergency:read_assigned',
      'emergency:update_status',
    ],
  },
  AMBULANCE_CREW: {
    role: 'AMBULANCE_CREW',
    label: 'Owned Fleet Medical Crew',
    portal: 'fleet',
    organisationType: 'OWNED_FLEET',
    defaultPath: '/fleet/schedules',
    defaultPermissions: [
      'fleet:read_assigned',
      'ambulance:read_assigned',
      'emergency:read_assigned',
      'emergency:update_status',
    ],
  },
  HOSPITAL_ADMIN: {
    role: 'HOSPITAL_ADMIN',
    label: 'Hospital Administrator',
    portal: 'hospital',
    organisationType: 'HOSPITAL',
    defaultPath: '/hospital/dashboard',
    defaultPermissions: [
      'hospital:read_own',
      'hospital:manage_own',
      'referral:manage_own',
      'emergency:read_assigned',
      'logistics:order',
    ],
  },
  HOSPITAL_STAFF: {
    role: 'HOSPITAL_STAFF',
    label: 'Hospital ER Staff',
    portal: 'hospital',
    organisationType: 'HOSPITAL',
    defaultPath: '/hospital/referrals',
    defaultPermissions: [
      'hospital:read_own',
      'referral:manage_own',
      'emergency:read_assigned',
    ],
  },
  BLOOD_BANK_ADMIN: {
    role: 'BLOOD_BANK_ADMIN',
    label: 'Blood Bank Administrator',
    portal: 'logistics',
    organisationType: 'BLOOD_BANK',
    defaultPath: '/logistics/dashboard',
    defaultPermissions: ['logistics:read_own', 'logistics:manage_own', 'finance:read_own'],
  },
  OXYGEN_SUPPLIER: {
    role: 'OXYGEN_SUPPLIER',
    label: 'Oxygen Supplier',
    portal: 'logistics',
    organisationType: 'OXYGEN_SUPPLIER',
    defaultPath: '/logistics/dashboard',
    defaultPermissions: ['logistics:read_own', 'logistics:manage_own', 'finance:read_own'],
  },
  MEDICAL_VENDOR: {
    role: 'MEDICAL_VENDOR',
    label: 'Medical Equipment Vendor',
    portal: 'logistics',
    organisationType: 'MEDICAL_VENDOR',
    defaultPath: '/logistics/dashboard',
    defaultPermissions: ['logistics:read_own', 'logistics:manage_own', 'finance:read_own'],
  },
  DISPATCHER: {
    role: 'DISPATCHER',
    label: 'Emergency Dispatcher',
    portal: 'dispatch',
    organisationType: '',
    defaultPath: '/dispatch/dashboard',
    defaultPermissions: [
      'emergency:create',
      'emergency:read_all',
      'emergency:assign',
      'ambulance:read_all',
    ],
  },
  DISPATCH_SUPERVISOR: {
    role: 'DISPATCH_SUPERVISOR',
    label: 'Dispatch Supervisor',
    portal: 'dispatch',
    organisationType: '',
    defaultPath: '/dispatch/dashboard',
    defaultPermissions: [
      'emergency:create',
      'emergency:read_all',
      'emergency:assign',
      'emergency:escalate',
      'ambulance:read_all',
    ],
  },
  OPERATIONS_MANAGER: {
    role: 'OPERATIONS_MANAGER',
    label: 'Operations Manager',
    portal: 'dispatch',
    organisationType: '',
    defaultPath: '/dispatch/dashboard',
    defaultPermissions: [
      'emergency:create',
      'emergency:read_all',
      'emergency:assign',
      'emergency:escalate',
      'ambulance:read_all',
      'fleet:manage_owned',
    ],
  },
  CORPORATE_ADMIN: {
    role: 'CORPORATE_ADMIN',
    label: 'Corporate Administrator',
    portal: 'corporate',
    organisationType: 'CORPORATE',
    defaultPath: '/corporate/dashboard',
    defaultPermissions: [
      'corporate:read_own',
      'corporate:manage_own',
      'corporate:read_incidents',
      'corporate:standby_request',
      'finance:read_own',
      'emergency:create',
    ],
  },
  CORPORATE_HR: {
    role: 'CORPORATE_HR',
    label: 'Corporate HR Officer',
    portal: 'corporate',
    organisationType: 'CORPORATE',
    defaultPath: '/corporate/employees',
    defaultPermissions: [
      'corporate:read_own',
      'corporate:manage_own',
      'corporate:read_incidents',
      'corporate:standby_request',
    ],
  },
  CORPORATE_EMPLOYEE: {
    role: 'CORPORATE_EMPLOYEE',
    label: 'Corporate Employee',
    portal: 'corporate',
    organisationType: 'CORPORATE',
    defaultPath: '/corporate/coverage',
    defaultPermissions: ['corporate:read_own', 'emergency:create', 'emergency:read_own'],
  },
  RESPONDER_ADMIN: {
    role: 'RESPONDER_ADMIN',
    label: 'First Responder Coordinator',
    portal: 'responder',
    organisationType: 'RESPONDER',
    defaultPath: '/responder/dashboard',
    defaultPermissions: ['responder:read_assigned', 'responder:manage_own', 'emergency:read_assigned'],
  },
  FIRST_RESPONDER: {
    role: 'FIRST_RESPONDER',
    label: 'Verified First Responder',
    portal: 'responder',
    organisationType: 'RESPONDER',
    defaultPath: '/responder/dashboard',
    defaultPermissions: ['responder:read_assigned', 'responder:manage_own', 'emergency:read_assigned'],
  },
  SUPER_ADMIN: {
    role: 'SUPER_ADMIN',
    label: 'Super Administrator',
    portal: 'admin',
    organisationType: '',
    defaultPath: '/admin/dashboard',
    defaultPermissions: [...ALL_PERMISSIONS],
  },
};

export const ALL_ROLES = Object.keys(ROLE_DEFINITIONS) as RoleKey[];

export function isValidRole(role: string): role is RoleKey {
  return Object.prototype.hasOwnProperty.call(ROLE_DEFINITIONS, role);
}

export function computeEffectivePermissions(
  role: string,
  extraPermissions: unknown = [],
  deniedPermissions: unknown = [],
): PermissionKey[] {
  if (!isValidRole(role)) return [];
  const base = new Set<PermissionKey>(ROLE_DEFINITIONS[role].defaultPermissions);
  if (Array.isArray(extraPermissions)) {
    for (const p of extraPermissions) {
      if (typeof p === 'string' && (ALL_PERMISSIONS as readonly string[]).includes(p)) {
        base.add(p as PermissionKey);
      }
    }
  }
  if (Array.isArray(deniedPermissions)) {
    for (const p of deniedPermissions) {
      if (typeof p === 'string') {
        base.delete(p as PermissionKey);
      }
    }
  }
  return Array.from(base);
}

export function hasPermission(effective: PermissionKey[], required: PermissionKey): boolean {
  return effective.includes(required);
}

export function getPortalForRole(role: string): Exclude<PortalKey, 'public'> {
  if (!isValidRole(role)) return 'patient';
  return ROLE_DEFINITIONS[role].portal;
}

export function getDefaultPathForRole(role: string, accountStatus: string): string {
  if (!isValidRole(role)) return '/patient/dashboard';
  if (accountStatus === 'PENDING') {
    const portal = ROLE_DEFINITIONS[role].portal;
    return `/${portal}/dashboard`;
  }
  return ROLE_DEFINITIONS[role].defaultPath;
}

export function canRoleAccessPortal(
  role: string,
  portal: PortalKey,
  extraRoles: Array<{ role: string; organisationId?: string | null }> = [],
): boolean {
  if (portal === 'public') return true;
  if (!isValidRole(role)) return false;
  if (ROLE_DEFINITIONS[role].portal === portal) return true;
  // Explicitly granted additional roles by an administrator (never auto-granted)
  for (const r of extraRoles) {
    if (isValidRole(r.role) && ROLE_DEFINITIONS[r.role].portal === portal) {
      return true;
    }
  }
  return false;
}

export function getPortalFromPathname(pathname: string): PortalKey {
  const clean = pathname.split('?')[0].toLowerCase();
  if (clean.startsWith('/patient')) return 'patient';
  if (clean.startsWith('/provider')) return 'provider';
  if (clean.startsWith('/fleet')) return 'fleet';
  if (clean.startsWith('/hospital')) return 'hospital';
  if (clean.startsWith('/logistics')) return 'logistics';
  if (clean.startsWith('/dispatch')) return 'dispatch';
  if (clean.startsWith('/corporate')) return 'corporate';
  if (clean.startsWith('/responder')) return 'responder';
  if (clean.startsWith('/admin')) return 'admin';
  return 'public';
}
