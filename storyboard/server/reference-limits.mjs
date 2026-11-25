// Batas gambar acuan yang benar-benar diterima backend Topview, bila lebih kecil dari
// `reference_image.max` di capabilities. Batas efektif = min(capabilities, tabel, yang dipelajari).
import fs from 'node:fs';
import path from 'node:path';
import { REFERENCE_LIMITS_FILE } from './config.mjs';

// shortcut: capabilities Topview menyebut reference_image maks 16 untuk Seedream 5.5, tapi backend menolak
// lebih dari 10 ("number of reference images cannot exceed 10", galat generate Ay 25 Nov 2026, kredit
// dikembalikan). Hapus barisnya bila capabilities Topview sudah menyebut 10.
const KNOWN_LIMITS = { 'seedream-5.5': 10 };

const LIMIT_PATTERN = /reference images?\b.*?cannot exceed (\d+)/i;

let learned = null; // model -> { max, learnedAt, message }

function learnedLimits() {
  if (learned) return learned;
  try {
    learned = JSON.parse(fs.readFileSync(REFERENCE_LIMITS_FILE, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    learned = {};
  }
  return learned;
}

/** Batas yang diketahui untuk model, atau null bila capabilities dipakai apa adanya. */
export function referenceLimit(model) {
  const limits = [KNOWN_LIMITS[model], learnedLimits()[model]?.max].filter(Number.isFinite);
  return limits.length ? Math.min(...limits) : null;
}

/**
 * Menyimpan batas dari pesan galat Topview ("... reference images cannot exceed N") untuk model itu,
 * supaya rencana berikutnya memangkas. Hanya menurunkan batas. Mengembalikan batas baru, atau null.
 */
export function learnReferenceLimit(model, message) {
  const max = Number(LIMIT_PATTERN.exec(message || '')?.[1]);
  if (!model || !(max > 0)) return null;
  const limits = learnedLimits();
  if (limits[model]?.max <= max) return null;
  limits[model] = { max, learnedAt: new Date().toISOString(), message: String(message).slice(0, 300) };
  // Tulis ke berkas sementara lalu rename, supaya berkas tidak pernah setengah tertulis.
  fs.mkdirSync(path.dirname(REFERENCE_LIMITS_FILE), { recursive: true });
  fs.writeFileSync(`${REFERENCE_LIMITS_FILE}.tmp`, JSON.stringify(limits, null, 2));
  fs.renameSync(`${REFERENCE_LIMITS_FILE}.tmp`, REFERENCE_LIMITS_FILE);
  return max;
}

/** Capabilities gambar dengan `reference_image.max` diturunkan ke batas efektif. Tidak mengubah masukan. */
export function withReferenceLimits(capabilities) {
  return {
    ...capabilities,
    models: capabilities.models.map((entry) => {
      const limit = referenceLimit(entry.model);
      if (!limit) return entry;
      const tasks = Object.fromEntries(
        Object.entries(entry.tasks).map(([taskType, task]) => [
          taskType,
          { ...task, roles: task.roles.map((role) => (role.role === 'reference_image' && role.max > limit ? { ...role, max: limit } : role)) },
        ]),
      );
      return { ...entry, tasks };
    }),
  };
}
