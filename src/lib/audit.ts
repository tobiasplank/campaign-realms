/**
 * Admin audit log: `logAdminAction` writes one row of `admin_audit_logs`
 * per admin action (service role), with the client IP for abuse checks.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '../types/database.types';
import { createSupabaseServiceClient } from './supabase';
import { errorCode } from './api/errors';

export interface AuditLogParams {
  adminId: string;
  action: string;
  targetType: 'user' | 'campaign' | 'system' | 'srd';
  targetId?: string | null;
  metadata?: { [key: string]: Json | undefined };
  ipAddress?: string | null;
  client?: SupabaseClient<Database> | null;
}

/**
 * Persists an immutable administrative audit log record in public.admin_audit_logs.
 */
export async function logAdminAction(params: AuditLogParams): Promise<boolean> {
  try {
    const client = params.client || createSupabaseServiceClient();
    if (!client) {
      console.warn('[AuditLog] No service client available for logging action:', params.action);
      return false;
    }

    const { error } = await client.from('admin_audit_logs').insert({
      admin_id: params.adminId,
      action: params.action,
      target_type: params.targetType,
      target_id: params.targetId ?? null,
      metadata: params.metadata ?? {},
      ip_address: params.ipAddress ?? null,
    });

    if (error) {
      console.error('[AuditLog] Failed to insert audit log entry:', errorCode(error));
      return false;
    }

    return true;
  } catch (err) {
    console.error('[AuditLog] Exception logging audit action:', errorCode(err));
    return false;
  }
}

/**
 * Extracts client IP address from standard request headers.
 */
export function getClientIp(request: Request): string | null {
  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) {
    const ips = forwardedFor.split(',').map((ip) => ip.trim());
    if (ips[0]) return ips[0];
  }
  return request.headers.get('x-real-ip') || request.headers.get('cf-connecting-ip') || null;
}
