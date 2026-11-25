// Fungsi murni untuk menyusun satu permintaan gambar. Tidak ada I/O di sini,
// supaya bisa diuji tanpa akun Topview.

import { PROMPT_MAX } from './config.mjs';

const KNOWN_PARAMETERS = ['aspectRatio', 'resolution', 'quality'];

// Kalimat peran per acuan: dokumen plugin (reference-resolution.md) mewajibkan
// tiap input acuan punya kalimat peran di prompt, bukan token saja.
const ROLE_SENTENCE = {
  character: 'Identity reference',
  environment: 'Environment reference',
  prop: 'Object reference',
  custom: 'Reference',
};

// Resep aset plugin: Character dan Environment memakai media `primary` kartu.
export const REFERENCE_SELECTION = { character: 'primary', environment: 'primary' };

/**
 * Deskripsi aset terpilih panel, urut `panel.assetIds`. Aset Style masuk ke
 * bagian gaya, sisanya sesudah prompt panel. Aset tanpa deskripsi dilewati,
 * kecuali aset yang dikirim sebagai acuan (`mentions`: id aset -> shortCode):
 * paragrafnya diawali kalimat peran dengan token `<<@shortCode>>`.
 */
export function assetTexts(project, panel, mentions = null) {
  const subject = [];
  const style = [];
  for (const id of panel.assetIds || []) {
    const asset = (project.assets || []).find((item) => item.id === id);
    if (!asset) continue;
    const text = asset.description.trim();
    const code = asset.kind !== 'style' ? mentions?.get(id) : undefined;
    if (code) subject.push(`${ROLE_SENTENCE[asset.kind]} <<@${code}>>${text ? `: ${text}` : '.'}`);
    else if (text) (asset.kind === 'style' ? style : subject).push(text);
  }
  return { subject, style };
}

/** Prompt panel, deskripsi aset, gaya visual, lalu deskripsi aset Style. Satu baris kosong di antaranya. */
export function composePrompt(project, scene, panel, mentions = null) {
  const style = (scene.styleOverride || '').trim() || (project.settings.stylePrompt || '').trim();
  const assets = assetTexts(project, panel, mentions);
  return [panel.prompt.trim(), ...assets.subject, style, ...assets.style].filter(Boolean).join('\n\n');
}

/** Jumlah karakter yang ditambahkan deskripsi aset (dan token acuan) ke prompt akhir, termasuk pemisahnya. */
export function assetCharCount(project, panel, mentions = null) {
  const { subject, style } = assetTexts(project, panel, mentions);
  return [...subject, ...style].reduce((sum, text) => sum + text.length + 2, 0);
}

const UPLOADABLE_MIME = ['image/png', 'image/jpeg'];

/**
 * Status satu aset sebagai acuan gambar di canvas tertentu (kontrak-aset.md bagian 7.4).
 * `style`, `no-image`, `webp`: hanya teks, tidak pernah jadi input.
 * `not-mounted`, `no-primary`, `pending`: seharusnya jadi acuan tapi belum siap, generate ditahan.
 * `ready`: dikirim sebagai `reference_image`.
 */
export function referenceStatus(asset, canvasId) {
  if (asset.kind === 'style') return 'style';
  const image = asset.images.find((item) => item.id === asset.activeImageId);
  if (!image) return 'no-image';
  if (!UPLOADABLE_MIME.includes(image.mime)) return 'webp';
  const mapping = asset.topview?.[canvasId];
  if (!mapping?.nodeId) return 'not-mounted';
  if (mapping.consistencyStatus !== 'projected' || !mapping.shortCode) return 'pending';
  if (mapping.primaryImageId !== asset.activeImageId) return 'no-primary';
  return 'ready';
}

/**
 * Mencocokkan pilihan pengguna dengan yang benar-benar diterima model.
 * `problems` menghentikan submit. `notes` hanya memberi tahu ada nilai yang
 * diganti, dan ditampilkan di dialog konfirmasi sebelum kredit terpakai.
 */
export function resolveParameters(capability, settings, panel) {
  const enums = capability.enums || {};
  const defaults = capability.defaults || {};
  const required = capability.required || [];
  const parameters = {};
  const notes = [];
  const problems = [];

  const unknown = required.filter((key) => !KNOWN_PARAMETERS.includes(key));
  if (unknown.length) {
    problems.push(`Model ini mewajibkan parameter yang belum didukung aplikasi: ${unknown.join(', ')}.`);
  }

  const ratio = panel.aspectRatio || settings.aspectRatio;
  if (enums.aspectRatio) {
    if (enums.aspectRatio.includes(ratio)) parameters.aspectRatio = ratio;
    else if (enums.aspectRatio.includes(defaults.aspectRatio)) {
      // Model per panel (G1, KV1): rasio proyek yang tidak ada di model panel diganti default model itu, dan disebut.
      parameters.aspectRatio = defaults.aspectRatio;
      notes.push(`Rasio ${ratio} tidak tersedia di ${capability.displayName}, dipakai ${defaults.aspectRatio}.`);
    } else problems.push(`Rasio ${ratio} tidak tersedia di ${capability.displayName}. Pilihan: ${enums.aspectRatio.join(', ')}.`);
  } else if (required.includes('aspectRatio')) {
    parameters.aspectRatio = ratio;
  }

  for (const key of ['resolution', 'quality']) {
    const options = enums[key];
    if (!options) continue;
    const wanted = settings[key];
    if (wanted && options.includes(wanted)) {
      parameters[key] = wanted;
      continue;
    }
    const fallback = defaults[key] ?? (required.includes(key) ? pickMiddle(options) : undefined);
    if (fallback === undefined) continue;
    parameters[key] = fallback;
    if (wanted) {
      const label = key === 'resolution' ? 'Resolusi' : 'Kualitas';
      notes.push(`${label} ${wanted} tidak tersedia di ${capability.displayName}, dipakai ${fallback}.`);
    }
  }

  return { parameters, notes, problems };
}

// Untuk parameter wajib tanpa default dari Topview: ambil "medium" kalau ada,
// selain itu nilai pertama (yang paling murah di daftar Topview).
function pickMiddle(options) {
  return options.includes('medium') ? 'medium' : options[0];
}

export function validatePrompt(panel, prompt, assetChars = 0) {
  if (!panel.prompt.trim()) return 'Prompt panel masih kosong.';
  if (prompt.length > PROMPT_MAX) {
    if (assetChars) {
      return `Prompt akhir ${prompt.length} karakter, batas Topview ${PROMPT_MAX}. Deskripsi aset menyumbang ${assetChars} karakter. Pendekkan prompt panel, gaya visual, atau deskripsi aset, atau kurangi aset di panel ini.`;
    }
    return `Prompt akhir ${prompt.length} karakter, batas Topview ${PROMPT_MAX}. Pendekkan prompt panel atau gaya visual.`;
  }
  return null;
}

// --- Penempatan kartu di Canvas Topview ---

const CARD_MAX = 480;
const COLUMN_PITCH = CARD_MAX + 32; // jarak antarkartu 32px (aturan layout plugin)
const ROW_PITCH = CARD_MAX + 150; // jarak antarbaris 150px
const COLLISION_BUFFER = 24;
const MAX_COLUMNS = 200;

// Kartu aset ditaruh di baris sendiri di atas baris scene. Tinggi kartu dihitung
// server Topview, jadi pencarian slot memakai ruang cadangan persegi; ukuran
// sebenarnya dibaca dari jawaban create dan disimpan di pemetaan.
export const ASSET_ROW = -1;
export const ASSET_CARD_RESERVE = { width: CARD_MAX, height: CARD_MAX };

export function cardSize(aspectRatio) {
  const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(aspectRatio || '');
  if (!match) return { width: CARD_MAX, height: 270 };
  const w = Number(match[1]);
  const h = Number(match[2]);
  if (!(w > 0 && h > 0)) return { width: CARD_MAX, height: 270 };
  return w >= h
    ? { width: CARD_MAX, height: Math.max(20, Math.round((CARD_MAX * h) / w)) }
    : { width: Math.max(20, Math.round((CARD_MAX * w) / h)), height: CARD_MAX };
}

function overlaps(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/**
 * Satu baris per scene, kartu baru mengisi kolom kosong pertama dari kiri.
 * Server Topview tidak menghindari tumpang tindih sendiri, jadi dicek di sini
 * terhadap semua node yang sudah ada.
 */
export function findFreeSlot(boxes, rowIndex, size) {
  const padded = boxes.map((box) => ({
    x: box.x - COLLISION_BUFFER,
    y: box.y - COLLISION_BUFFER,
    width: box.width + COLLISION_BUFFER * 2,
    height: box.height + COLLISION_BUFFER * 2,
  }));
  const y = rowIndex * ROW_PITCH;
  for (let column = 0; column < MAX_COLUMNS; column += 1) {
    const candidate = { x: column * COLUMN_PITCH, y, ...size };
    if (!padded.some((box) => overlaps(box, candidate))) return { x: candidate.x, y };
  }
  const bottom = boxes.reduce((max, box) => Math.max(max, box.y + box.height), 0);
  return { x: 0, y: bottom + 150 };
}
