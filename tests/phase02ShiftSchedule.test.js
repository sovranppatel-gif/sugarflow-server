import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SHIFTS,
  getOperationalShiftDateIST,
  getOperationalShiftWindowUTC,
  getRemainingShiftMinutes,
  validateCoordinatedThreeShiftSchedule,
} from '../src/utils/shiftUtils.js';

describe('Phase 02 Coordinated 24-Hour Shift Schedule Validation', () => {
  it('accepts valid continuous 24-hour 3x8h schedules including midnight wrap', () => {
    const valid = validateCoordinatedThreeShiftSchedule([
      { shiftCode: 'SHIFT_A', shiftName: 'Shift A', startTime: '06:00', endTime: '14:00' },
      { shiftCode: 'SHIFT_B', shiftName: 'Shift B', startTime: '14:00', endTime: '22:00' },
      { shiftCode: 'SHIFT_C', shiftName: 'Shift C', startTime: '22:00', endTime: '06:00' },
    ]);
    assert.equal(valid.valid, true);
    assert.equal(valid.normalized[2].isOvernight, true);

    const rotated = validateCoordinatedThreeShiftSchedule([
      { shiftCode: 'SHIFT_A', shiftName: 'Shift A', startTime: '07:00', endTime: '15:00' },
      { shiftCode: 'SHIFT_B', shiftName: 'Shift B', startTime: '15:00', endTime: '23:00' },
      { shiftCode: 'SHIFT_C', shiftName: 'Shift C', startTime: '23:00', endTime: '07:00' },
    ]);
    assert.equal(rotated.valid, true);
    assert.equal(rotated.normalized[2].isOvernight, true);
  });

  it('rejects schedules with gaps or overlaps', () => {
    const gapSchedule = validateCoordinatedThreeShiftSchedule([
      { shiftCode: 'SHIFT_A', shiftName: 'Shift A', startTime: '06:00', endTime: '14:00' },
      { shiftCode: 'SHIFT_B', shiftName: 'Shift B', startTime: '15:00', endTime: '23:00' },
      { shiftCode: 'SHIFT_C', shiftName: 'Shift C', startTime: '23:00', endTime: '07:00' },
    ]);
    assert.equal(gapSchedule.valid, false);

    const wrongDuration = validateCoordinatedThreeShiftSchedule([
      { shiftCode: 'SHIFT_A', shiftName: 'Shift A', startTime: '06:00', endTime: '15:00' },
      { shiftCode: 'SHIFT_B', shiftName: 'Shift B', startTime: '15:00', endTime: '22:00' },
      { shiftCode: 'SHIFT_C', shiftName: 'Shift C', startTime: '22:00', endTime: '06:00' },
    ]);
    assert.equal(wrongDuration.valid, false);
  });

  it('computes operational shift date and 8-hour UTC window across midnight for overnight Shift C', () => {
    const shiftC = DEFAULT_SHIFTS[2]; // 22:00 -> 06:00 IST
    // 2026-12-02 23:30 IST = 2026-12-02T18:00:00Z -> operational date is 2026-12-02
    const beforeMidnightUtc = new Date('2026-12-02T18:00:00.000Z');
    assert.equal(getOperationalShiftDateIST(shiftC, beforeMidnightUtc), '2026-12-02');
    assert.equal(getRemainingShiftMinutes(shiftC, beforeMidnightUtc), 390); // 6h 30m

    // 2026-12-03 01:30 IST = 2026-12-02T20:00:00Z -> still operational date 2026-12-02!
    const afterMidnightUtc = new Date('2026-12-02T20:00:00.000Z');
    assert.equal(getOperationalShiftDateIST(shiftC, afterMidnightUtc), '2026-12-02');
    assert.equal(getRemainingShiftMinutes(shiftC, afterMidnightUtc), 270); // 4h 30m

    const window = getOperationalShiftWindowUTC(shiftC, '2026-12-02');
    assert.equal(window.startUtc.toISOString(), '2026-12-02T16:30:00.000Z'); // 22:00 IST
    assert.equal(window.endUtc.toISOString(), '2026-12-03T00:29:59.999Z'); // 05:59:59.999 IST
  });
});
