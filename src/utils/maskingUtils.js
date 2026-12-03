import { decryptSensitiveText } from './cryptoUtils.js';

export const maskBankAccount = (accountNumberOrLast4) => {
  if (!accountNumberOrLast4 || typeof accountNumberOrLast4 !== 'string') {
    return 'Not Provided';
  }
  const cleaned = accountNumberOrLast4.replace(/\s+/g, '');
  if (!cleaned) return 'Not Provided';
  if (cleaned.length <= 4) {
    return 'XXXX';
  }
  const last4 = cleaned.slice(-4);
  return `XXXX-XXXX-${last4}`;
};

export const maskMobileNumber = (mobile) => {
  if (!mobile || typeof mobile !== 'string') return '—';
  const digits = mobile.replace(/\D/g, '');
  if (digits.length < 4) return 'XXXX';
  return `${digits.slice(0, 2)}XXXXXX${digits.slice(-2)}`;
};

export const sanitizeFarmer = (farmerDoc) => {
  if (!farmerDoc) return null;
  const farmer = farmerDoc.toObject ? farmerDoc.toObject() : { ...farmerDoc };

  let last4 = farmer.bankAccountLast4 || '';
  if (!last4 && farmer.bankAccountEncrypted) {
    try {
      const dec = decryptSensitiveText(farmer.bankAccountEncrypted);
      last4 = dec.slice(-4);
    } catch {
      last4 = '';
    }
  } else if (!last4 && farmer.bankAccountNumber) {
    last4 = farmer.bankAccountNumber.replace(/\s+/g, '').slice(-4);
  }

  const maskedAccount = last4 ? `XXXX-XXXX-${last4}` : 'Not Provided';

  delete farmer.bankAccountNumber;
  delete farmer.bankAccountEncrypted;
  delete farmer.bankAccountHash;

  return {
    ...farmer,
    bankAccountMasked: maskedAccount,
    bankDetailsStatus:
      farmer.bankDetailsStatus || (last4 && farmer.bankName ? 'PROVIDED' : 'PENDING'),
  };
};
