import mongoose from 'mongoose';
import { pathToFileURL } from 'url';
import { connectDatabase } from '../config/db.js';
import { Farmer } from '../models/Farmer.js';
import { encryptSensitiveText, hashSensitiveText } from '../utils/cryptoUtils.js';

const isDryRun = process.argv.includes('--dry-run');

export const migratePlaintextBankAccounts = async ({ dryRun = false } = {}) => {
  const candidates = await Farmer.find({
    bankAccountNumber: { $exists: true, $ne: '' },
  })
    .select('+bankAccountNumber +bankAccountEncrypted +bankAccountHash farmerId bankName')
    .lean();

  let scanned = candidates.length;
  let migrated = 0;
  let skipped = 0;

  for (const farmer of candidates) {
    const raw = (farmer.bankAccountNumber || '').trim();
    if (!raw) {
      skipped += 1;
      continue;
    }

    const encrypted = farmer.bankAccountEncrypted || encryptSensitiveText(raw);
    const hash = farmer.bankAccountHash || hashSensitiveText(raw);
    const last4 = raw.replace(/\s+/g, '').slice(-4);

    if (!dryRun) {
      await Farmer.updateOne(
        { _id: farmer._id },
        {
          $set: {
            bankAccountEncrypted: encrypted,
            bankAccountHash: hash,
            bankAccountLast4: last4,
            bankAccountNumber: '',
            bankDetailsStatus: farmer.bankName && last4 ? 'PROVIDED' : 'PENDING',
            bankUpdatedAt: new Date(),
          },
        }
      );
    }
    migrated += 1;
  }

  return { dryRun, scanned, migrated, skipped };
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  connectDatabase()
    .then(async () => {
      const result = await migratePlaintextBankAccounts({ dryRun: isDryRun });
      console.log('[Bank Migration]', JSON.stringify(result));
      await mongoose.disconnect();
    })
    .catch(async (err) => {
      console.error('[Bank Migration Failed]', err.message);
      await mongoose.disconnect();
      process.exit(1);
    });
}
