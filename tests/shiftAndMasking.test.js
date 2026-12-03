import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SHIFTS,
  isTimeInShift,
  parseTimeToMinutes,
  resolveCurrentShift,
} from '../src/utils/shiftUtils.js';
import { maskBankAccount, sanitizeFarmer } from '../src/utils/maskingUtils.js';

describe('Shift Calculation & Overnight Handling (Asia/Kolkata)', () => {
  it('detects Shift A (06:00 AM - 02:00 PM) properly', () => {
    assert.equal(isTimeInShift(parseTimeToMinutes('06:00'), '06:00', '14:00'), true);
    assert.equal(isTimeInShift(parseTimeToMinutes('13:59'), '06:00', '14:00'), true);
    assert.equal(isTimeInShift(parseTimeToMinutes('14:00'), '06:00', '14:00'), false);
  });

  it('detects Shift B (02:00 PM - 10:00 PM) properly', () => {
    assert.equal(isTimeInShift(parseTimeToMinutes('14:00'), '14:00', '22:00'), true);
    assert.equal(isTimeInShift(parseTimeToMinutes('21:59'), '14:00', '22:00'), true);
    assert.equal(isTimeInShift(parseTimeToMinutes('22:00'), '14:00', '22:00'), false);
  });

  it('handles overnight Shift C (10:00 PM - 06:00 AM) across midnight', () => {
    assert.equal(isTimeInShift(parseTimeToMinutes('22:00'), '22:00', '06:00'), true);
    assert.equal(isTimeInShift(parseTimeToMinutes('23:45'), '22:00', '06:00'), true);
    assert.equal(isTimeInShift(parseTimeToMinutes('00:00'), '22:00', '06:00'), true);
    assert.equal(isTimeInShift(parseTimeToMinutes('05:59'), '22:00', '06:00'), true);
    assert.equal(isTimeInShift(parseTimeToMinutes('06:00'), '22:00', '06:00'), false);
    assert.equal(isTimeInShift(parseTimeToMinutes('12:00'), '22:00', '06:00'), false);
  });

  it('resolves UTC timestamps into Asia/Kolkata shifts accurately', () => {
    // 2026-12-02T17:50:00Z = 23:20 IST -> Shift C (overnight)
    const lateNightIst = new Date('2026-12-02T17:50:00.000Z');
    assert.equal(resolveCurrentShift(DEFAULT_SHIFTS, lateNightIst).shiftCode, 'SHIFT_C');

    // 2026-12-02T20:00:00Z = 01:30 IST next day -> Shift C (overnight)
    const earlyMorningIst = new Date('2026-12-02T20:00:00.000Z');
    assert.equal(resolveCurrentShift(DEFAULT_SHIFTS, earlyMorningIst).shiftCode, 'SHIFT_C');

    // 2026-12-02T03:00:00Z = 08:30 IST -> Shift A
    const morningIst = new Date('2026-12-02T03:00:00.000Z');
    assert.equal(resolveCurrentShift(DEFAULT_SHIFTS, morningIst).shiftCode, 'SHIFT_A');

    // 2026-12-02T10:30:00Z = 16:00 IST -> Shift B
    const afternoonIst = new Date('2026-12-02T10:30:00.000Z');
    assert.equal(resolveCurrentShift(DEFAULT_SHIFTS, afternoonIst).shiftCode, 'SHIFT_B');
  });
});

describe('Sensitive Farmer Bank Detail Masking', () => {
  it('masks bank account numbers leaving only last 4 characters', () => {
    assert.equal(maskBankAccount('0000111122223101'), 'XXXX-XXXX-3101');
    assert.equal(maskBankAccount('123'), 'XXXX');
    assert.equal(maskBankAccount(''), 'Not Provided');
  });

  it('removes raw bankAccountNumber in sanitizeFarmer', () => {
    const sanitized = sanitizeFarmer({
      farmerId: 'FRM-2026-0001',
      fullName: 'Demo Farmer',
      bankAccountNumber: '0000111122223101',
    });
    assert.equal(sanitized.bankAccountNumber, undefined);
    assert.equal(sanitized.bankAccountMasked, 'XXXX-XXXX-3101');
  });
});
