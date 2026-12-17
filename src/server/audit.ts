import type { Request } from 'express';
import { db } from '../db/index.ts';
import { auditLogs } from '../db/schema.ts';

export interface SecurityAuditInput {
  userId?: string;
  actorEmail?: string;
  actorRole?: string;
  action: string;
  resource?: string;
  targetEntity: string;
  targetId?: string;
  result: 'SUCCESS' | 'DENIED' | 'FAILED';
  correlationId?: string;
  ipAddress?: string;
  details?: Record<string, unknown>;
}

export function extractRequestIp(req?: Request): string {
  if (!req) return '';
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || '';
}

export function extractCorrelationId(req?: Request): string {
  if (!req) return '';
  const h = req.headers['x-correlation-id'] || req.headers['x-request-id'];
  if (typeof h === 'string' && h.trim()) return h.trim().slice(0, 80);
  return `req-${Date.now().toString(36)}`;
}

export async function recordSecurityAudit(input: SecurityAuditInput, req?: Request): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      userId: input.userId ?? '',
      actorEmail: input.actorEmail ?? 'anonymous',
      actorRole: input.actorRole ?? 'GUEST',
      action: input.action,
      resource: input.resource ?? (req ? `${req.method} ${req.originalUrl}` : ''),
      targetEntity: input.targetEntity,
      targetId: input.targetId ?? '',
      result: input.result,
      correlationId: input.correlationId ?? extractCorrelationId(req),
      ipAddress: input.ipAddress ?? extractRequestIp(req),
      detailsJson: input.details ?? {},
    });
  } catch (err) {
    console.error('Security audit log insert failed:', err);
  }
}
