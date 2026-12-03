export const normalizeVehicleDisplay = (raw) => {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
};

export const normalizeVehicleKey = (raw) => {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
};

/**
 * Shared integer-kg and integer-paise financial calculation utility.
 * Prevents IEEE-754 floating-point rounding drift across weighments, receipts, and ledgers.
 */
export const calculateWeighmentTotals = ({
  loadedWeightKg,
  emptyWeightKg,
  appliedRatePerQuintal,
}) => {
  const loadedKg = Math.round(Number(loadedWeightKg || 0));
  const emptyKg =
    emptyWeightKg === null || emptyWeightKg === undefined
      ? null
      : Math.round(Number(emptyWeightKg));
  const rate = Number(appliedRatePerQuintal || 0);

  if (emptyKg === null || !Number.isFinite(loadedKg) || !Number.isFinite(emptyKg)) {
    return {
      loadedWeightKg: loadedKg,
      emptyWeightKg: null,
      netWeightKg: 0,
      netWeightQuintals: 0,
      purchaseAmount: 0,
      purchasePaise: 0,
    };
  }

  const netWeightKg = Math.max(0, loadedKg - emptyKg);
  const netWeightQuintals = Number((netWeightKg / 100).toFixed(2));
  const ratePaise = Math.round(rate * 100);
  const purchasePaise = Math.round((netWeightKg * ratePaise) / 100);
  const purchaseAmount = Number((purchasePaise / 100).toFixed(2));

  return {
    loadedWeightKg: loadedKg,
    emptyWeightKg: emptyKg,
    netWeightKg,
    netWeightQuintals,
    purchaseAmount,
    purchasePaise,
  };
};
