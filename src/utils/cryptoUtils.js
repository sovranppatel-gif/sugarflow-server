import crypto from 'crypto';
import { env } from '../config/env.js';

const PREFIX = 'enc:v1:';

const getEncryptionKeyBuffer = () => {
  const rawKey = env.bankEncryptionKey || (!env.isProduction ? env.jwtSecret : '');
  if (!rawKey) {
    throw new Error('BANK_ENCRYPTION_KEY is required in production to encrypt bank details.');
  }
  return crypto.createHash('sha256').update(String(rawKey)).digest();
};

export const encryptSensitiveText = (plaintext) => {
  if (!plaintext || typeof plaintext !== 'string' || !plaintext.trim()) {
    return '';
  }
  const cleaned = plaintext.trim();
  if (cleaned.startsWith(PREFIX)) {
    return cleaned;
  }

  const key = getEncryptionKeyBuffer();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(cleaned, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
};

export const decryptSensitiveText = (cipherText) => {
  if (!cipherText || typeof cipherText !== 'string') {
    return '';
  }
  if (!cipherText.startsWith(PREFIX)) {
    return cipherText;
  }

  const parts = cipherText.slice(PREFIX.length).split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted value.');
  }

  const [ivHex, tagHex, dataHex] = parts;
  const key = getEncryptionKeyBuffer();
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
};

export const hashSensitiveText = (plaintext) => {
  if (!plaintext || typeof plaintext !== 'string' || !plaintext.trim()) {
    return '';
  }
  const cleaned = plaintext.replace(/\s+/g, '').trim();
  const key = getEncryptionKeyBuffer();
  return crypto.createHmac('sha256', key).update(cleaned).digest('hex');
};
