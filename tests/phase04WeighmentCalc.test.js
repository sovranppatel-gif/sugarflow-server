import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateWeighmentTotals,
  normalizeVehicleDisplay,
  normalizeVehicleKey,
} from '../src/utils/weighmentUtils.js';
import {
  completeWeighmentSchema,
  loadedWeightSchema,
} from '../src/validators/weighmentValidators.js';
import { createRateSchema } from '../src/validators/rateValidators.js';

describe('Phase 04 Weighment Calculations & Validators', () => {
  it('computes net weight, quintals, and integer-paise purchase amount accurately', () => {
    const res = calculateWeighmentTotals({
      loadedWeightKg: 15835,
      emptyWeightKg: 4320,
      appliedRatePerQuintal: 350,
    });
    assert.equal(res.netWeightKg, 11515);
    assert.equal(res.netWeightQuintals, 115.15);
    assert.equal(res.purchaseAmount, 40302.5);
    assert.equal(res.purchasePaise, 4030250);
  });

  it('prevents IEEE-754 floating-point drift on decimal rates', () => {
    const res = calculateWeighmentTotals({
      loadedWeightKg: 14119,
      emptyWeightKg: 4100,
      appliedRatePerQuintal: 345.55,
    });
    // 10019 kg * 34555 paise / 100 = 3462065.45 -> 3462065 paise = 34620.65 INR
    assert.equal(res.netWeightKg, 10019);
    assert.equal(res.netWeightQuintals, 100.19);
    assert.equal(res.purchasePaise, 3462065);
    assert.equal(res.purchaseAmount, 34620.65);
  });

  it('returns zero totals cleanly while empty weight is pending', () => {
    const res = calculateWeighmentTotals({
      loadedWeightKg: 16200,
      emptyWeightKg: null,
      appliedRatePerQuintal: 350,
    });
    assert.equal(res.netWeightKg, 0);
    assert.equal(res.netWeightQuintals, 0);
    assert.equal(res.purchaseAmount, 0);
  });

  it('normalizes vehicle numbers consistently for display and duplicate keys', () => {
    assert.equal(normalizeVehicleDisplay('  mp 49 aa  2026 '), 'MP-49-AA-2026');
    assert.equal(normalizeVehicleKey('mp-49 aa 2026'), 'MP49AA2026');
    assert.equal(normalizeVehicleKey('MP49-AA-2026'), 'MP49AA2026');
  });

  it('validates loaded and empty weighment payload constraints', () => {
    const okLoaded = loadedWeightSchema.safeParse({
      farmerId: '65f0a1b2c3d4e5f6a7b8c9d0',
      vehicleNumber: 'MP-49-AA-3401',
      loadedWeightKg: 16500,
    });
    assert.equal(okLoaded.success, true);

    const badDecimal = loadedWeightSchema.safeParse({
      farmerId: '65f0a1b2c3d4e5f6a7b8c9d0',
      vehicleNumber: 'MP-49-AA-3401',
      loadedWeightKg: 16500.5,
    });
    assert.equal(badDecimal.success, false);

    const badZeroEmpty = completeWeighmentSchema.safeParse({
      emptyWeightKg: 0,
    });
    assert.equal(badZeroEmpty.success, false);

    const badDecimalEmpty = completeWeighmentSchema.safeParse({
      emptyWeightKg: 4200.25,
    });
    assert.equal(badDecimalEmpty.success, false);

    const okEmpty = completeWeighmentSchema.safeParse({
      emptyWeightKg: 4200,
      completionRemarks: 'Night tare checked',
      allowInactiveFarmerOverride: true,
      expectedRecordVersion: 1,
    });
    assert.equal(okEmpty.success, true);
    assert.equal(okEmpty.data.allowInactiveFarmerOverride, true);
  });

  it('enforces valid sugarcane rate bounds', () => {
    assert.equal(createRateSchema.safeParse({ ratePerQuintal: 0 }).success, false);
    assert.equal(createRateSchema.safeParse({ ratePerQuintal: 150000 }).success, false);
    assert.equal(createRateSchema.safeParse({ ratePerQuintal: 355.5 }).success, true);
  });
});
