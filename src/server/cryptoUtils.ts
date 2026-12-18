import crypto from 'node:crypto';

let cachedKey: Buffer | null = null;
let warnedFallback = false;

function getEncryptionKey(): Buffer {
  if (cachedKey) return cachedKey;
  const raw = process.env['MEDICAL_ENCRYPTION_KEY']?.trim();
  if (raw && raw.length >= 16) {
    cachedKey = crypto.createHash('sha256').update(raw).digest();
    return cachedKey;
  }
  if (!warnedFallback) {
    warnedFallback = true;
    console.warn(
      '[RapidID Crypto] MEDICAL_ENCRYPTION_KEY is not configured; using ephemeral in-memory AES-256-GCM key. Configure MEDICAL_ENCRYPTION_KEY in production to preserve decryption across restarts.',
    );
  }
  cachedKey = crypto.randomBytes(32);
  return cachedKey;
}

export function encryptMedicalPayload(payload: Record<string, unknown>): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptMedicalPayload(ciphertext: string): Record<string, unknown> {
  if (!ciphertext || !ciphertext.startsWith('v1:')) {
    return {};
  }
  const parts = ciphertext.split(':');
  if (parts.length !== 4) return {};
  try {
    const [, ivB64, tagB64, dataB64] = parts;
    const key = getEncryptionKey();
    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(tagB64, 'base64');
    const data = Buffer.from(dataB64, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return { decryptionNotice: 'Record encrypted under a previous runtime key. Re-save profile to refresh encryption.' };
  }
}

export function generateOpaqueQrToken(): { rawToken: string; tokenHash: string; last4: string } {
  const rawToken = `RAQ-${crypto.randomBytes(18).toString('base64url')}`;
  const tokenHash = hashQrToken(rawToken);
  return { rawToken, tokenHash, last4: rawToken.slice(-4) };
}

export function hashQrToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}

export function generateRapidIdCode(): string {
  const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `RID-NG-${suffix}`;
}

export function verifyHmacSignature(
  payload: string,
  signatureHeader: string | undefined,
  secret: string | undefined,
): boolean {
  if (!secret || !signatureHeader) return false;
  try {
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    const provided = signatureHeader.replace(/^sha256=/i, '').trim();
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(provided, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
