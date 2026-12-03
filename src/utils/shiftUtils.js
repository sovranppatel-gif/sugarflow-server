const IST_TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET_MINUTES = 330; // UTC+05:30

export const DEFAULT_SHIFTS = [
  {
    shiftCode: 'SHIFT_A',
    shiftName: 'Shift A',
    startTime: '06:00',
    endTime: '14:00',
    isOvernight: false,
    timezone: IST_TIMEZONE,
    description: 'Morning Crushing & Weighment Shift (06:00 AM - 02:00 PM IST)',
  },
  {
    shiftCode: 'SHIFT_B',
    shiftName: 'Shift B',
    startTime: '14:00',
    endTime: '22:00',
    isOvernight: false,
    timezone: IST_TIMEZONE,
    description: 'Afternoon & Evening Weighment Shift (02:00 PM - 10:00 PM IST)',
  },
  {
    shiftCode: 'SHIFT_C',
    shiftName: 'Shift C',
    startTime: '22:00',
    endTime: '06:00',
    isOvernight: true,
    timezone: IST_TIMEZONE,
    description: 'Overnight Crushing & Weighment Shift (10:00 PM - 06:00 AM IST)',
  },
];

export const parseTimeToMinutes = (hhmm) => {
  const [hoursStr, minsStr] = String(hhmm).split(':');
  const hours = Number(hoursStr);
  const mins = Number(minsStr);
  if (!Number.isInteger(hours) || !Number.isInteger(mins)) {
    throw new Error(`Invalid HH:mm time string: ${hhmm}`);
  }
  return hours * 60 + mins;
};

export const formatTime12Hour = (hhmm) => {
  const [hoursStr, minsStr] = String(hhmm).split(':');
  const hours = Number(hoursStr);
  const period = hours >= 12 ? 'PM' : 'AM';
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${String(h12).padStart(2, '0')}:${minsStr} ${period}`;
};

export const isTimeInShift = (currentMinutes, startTime, endTime) => {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);

  if (start === end) return true;
  if (start < end) {
    return currentMinutes >= start && currentMinutes < end;
  }
  // Overnight shift (e.g., 22:00 -> 06:00)
  return currentMinutes >= start || currentMinutes < end;
};

export const getISTComponents = (date = new Date()) => {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }

  const hour = map.hour === 24 ? 0 : map.hour;
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour,
    minute: map.minute,
    second: map.second,
    minutesSinceMidnight: hour * 60 + map.minute,
    isoDateIST: `${map.year}-${String(map.month).padStart(2, '0')}-${String(map.day).padStart(2, '0')}`,
  };
};

export const getISTDayBoundsInUTC = (date = new Date()) => {
  const { year, month, day } = getISTComponents(date);
  // 00:00:00 IST in UTC = Date.UTC(year, month - 1, day, 0, 0, 0) - 330 mins
  const startUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0) - IST_OFFSET_MINUTES * 60 * 1000;
  const endUtcMs = startUtcMs + 24 * 60 * 60 * 1000 - 1;
  return {
    startUtc: new Date(startUtcMs),
    endUtc: new Date(endUtcMs),
  };
};

export const formatShiftTiming = (shift) => {
  if (!shift) return 'Not Assigned';
  return `${formatTime12Hour(shift.startTime)} to ${formatTime12Hour(shift.endTime)}`;
};

export const getShiftDurationMinutes = (startTime, endTime) => {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  const diff = (end - start + 1440) % 1440;
  return diff === 0 ? 1440 : diff;
};

export const getRemainingShiftMinutes = (shift, date = new Date()) => {
  if (!shift) return 0;
  const ist = getISTComponents(date);
  const start = parseTimeToMinutes(shift.startTime);
  const end = parseTimeToMinutes(shift.endTime);
  const current = ist.minutesSinceMidnight;

  if (start < end) {
    if (current < start || current >= end) return 0;
    return end - current;
  }
  // Overnight shift (e.g. 22:00 -> 06:00)
  if (current >= start) {
    return 1440 - current + end;
  }
  if (current < end) {
    return end - current;
  }
  return 0;
};

export const formatRemainingDuration = (totalMinutes) => {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
};

export const getOperationalShiftDateIST = (shift, date = new Date()) => {
  const ist = getISTComponents(date);
  if (!shift) return ist.isoDateIST;
  const start = parseTimeToMinutes(shift.startTime);
  const end = parseTimeToMinutes(shift.endTime);
  const isOvernight = start > end;

  if (isOvernight && ist.minutesSinceMidnight < end) {
    // Shift started on the previous IST calendar date
    const prevDate = new Date(date.getTime() - 24 * 60 * 60 * 1000);
    return getISTComponents(prevDate).isoDateIST;
  }
  return ist.isoDateIST;
};

export const getOperationalShiftWindowUTC = (shift, operationalIsoDate) => {
  const [y, m, d] = operationalIsoDate.split('-').map(Number);
  const startMins = parseTimeToMinutes(shift.startTime);
  const durationMins = getShiftDurationMinutes(shift.startTime, shift.endTime);

  const startUtcMs =
    Date.UTC(y, m - 1, d, 0, 0, 0, 0) + (startMins - IST_OFFSET_MINUTES) * 60 * 1000;
  const endUtcMs = startUtcMs + durationMins * 60 * 1000 - 1;

  return {
    startUtc: new Date(startUtcMs),
    endUtc: new Date(endUtcMs),
    operationalDateIST: operationalIsoDate,
  };
};

export const validateCoordinatedThreeShiftSchedule = (schedules) => {
  if (!Array.isArray(schedules) || schedules.length !== 3) {
    return { valid: false, message: 'All 3 shifts (Shift A, Shift B, Shift C) must be provided.' };
  }

  const requiredCodes = new Set(['SHIFT_A', 'SHIFT_B', 'SHIFT_C']);
  const seenCodes = new Set();
  const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;

  const normalized = [];
  for (const item of schedules) {
    if (!requiredCodes.has(item.shiftCode)) {
      return { valid: false, message: `Invalid shift code: ${item.shiftCode}` };
    }
    if (seenCodes.has(item.shiftCode)) {
      return { valid: false, message: `Duplicate shift code: ${item.shiftCode}` };
    }
    seenCodes.add(item.shiftCode);

    if (!timeRegex.test(item.startTime) || !timeRegex.test(item.endTime)) {
      return {
        valid: false,
        message: `Shift ${item.shiftCode} must use 24-hour HH:mm format for start and end times.`,
      };
    }

    const duration = getShiftDurationMinutes(item.startTime, item.endTime);
    if (duration !== 480) {
      return {
        valid: false,
        message: `${item.shiftName || item.shiftCode} must be exactly 8 hours (480 minutes). Current duration is ${duration / 60} hours.`,
      };
    }

    const startMins = parseTimeToMinutes(item.startTime);
    const endMins = parseTimeToMinutes(item.endTime);
    normalized.push({
      ...item,
      startMins,
      endMins,
      isOvernight: startMins > endMins,
    });
  }

  // Verify full 24-hour coverage with no gaps and no overlaps:
  // Every minute 0..1439 must belong to exactly 1 shift.
  for (let minute = 0; minute < 1440; minute += 1) {
    let matches = 0;
    for (const shift of normalized) {
      if (isTimeInShift(minute, shift.startTime, shift.endTime)) {
        matches += 1;
      }
    }
    if (matches !== 1) {
      return {
        valid: false,
        message:
          'Shifts must cover the complete 24-hour day continuously with no overlaps and no gaps.',
      };
    }
  }

  return { valid: true, normalized };
};

export const resolveCurrentShift = (shifts = DEFAULT_SHIFTS, date = new Date()) => {
  const activeShifts = (shifts.length > 0 ? shifts : DEFAULT_SHIFTS).filter(
    (s) => s.isActive !== false
  );
  const ist = getISTComponents(date);

  const matched =
    activeShifts.find((shift) =>
      isTimeInShift(ist.minutesSinceMidnight, shift.startTime, shift.endTime)
    ) || activeShifts[0];

  const remainingMinutes = getRemainingShiftMinutes(matched, date);

  return {
    shiftId: matched._id ? String(matched._id) : null,
    shiftCode: matched.shiftCode,
    shiftName: matched.shiftName,
    startTime: matched.startTime,
    endTime: matched.endTime,
    durationHours: Math.round(getShiftDurationMinutes(matched.startTime, matched.endTime) / 60),
    isOvernight: Boolean(matched.isOvernight),
    timezone: IST_TIMEZONE,
    timingLabel: formatShiftTiming(matched),
    istDate: ist.isoDateIST,
    istTime: `${String(ist.hour).padStart(2, '0')}:${String(ist.minute).padStart(2, '0')}`,
    operationalDateIST: getOperationalShiftDateIST(matched, date),
    remainingMinutes,
    remainingLabel: formatRemainingDuration(remainingMinutes),
  };
};
