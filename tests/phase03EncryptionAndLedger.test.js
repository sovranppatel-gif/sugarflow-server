import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptSensitiveText,
  encryptSensitiveText,
  hashSensitiveText,
} from '../src/utils/cryptoUtils.js';
import { maskMobileNumber, sanitizeFarmer } from '../src/utils/maskingUtils.js';

describe('Phase 03 Bank Encryption, Hashing & Masking Security', () => {
  it('encrypts and decrypts bank account numbers via AES-256-GCM without storing plaintext', () => {
    const raw = '12345678901234';
    const encrypted = encryptSensitiveText(raw);
    assert.ok(encrypted.startsWith('enc:v1:'));
    assert.equal(encrypted.includes(raw), false);
    assert.equal(decryptSensitiveText(encrypted), raw);
    assert.equal(hashSensitiveText(raw), hashSensitiveText('1234 5678 9012 34'));
  });

  it('strips encrypted, hash, and legacy plaintext fields in sanitizeFarmer', () => {
    const encrypted = encryptSensitiveText('987654321098');
    const sanitized = sanitizeFarmer({
      farmerId: 'FMR-000099',
      fullName: 'Test Grower',
      bankName: 'Demo Bank',
      bankAccountNumber: '987654321098',
      bankAccountEncrypted: encrypted,
      bankAccountHash: 'abc123',
      bankAccountLast4: '1098',
    });

    assert.equal(sanitized.bankAccountNumber, undefined);
    assert.equal(sanitized.bankAccountEncrypted, undefined);
    assert.equal(sanitized.bankAccountHash, undefined);
    assert.equal(sanitized.bankAccountMasked, 'XXXX-XXXX-1098');
    assert.equal(sanitized.bankDetailsStatus, 'PROVIDED');
  });

  it('masks mobile numbers safely for Farmer Registration Card', () => {
    assert.equal(maskMobileNumber('98765-43210'), '98XXXXXX10');
  });
});
