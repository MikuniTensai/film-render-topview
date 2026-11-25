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

// Sebutan aset di prompt panel (skema v6, docs/kontrak-mention-wajah.md): menyimpan
// id aset, bukan nama, supaya sebutan tidak rusak saat aset diganti nama.
// Skema v8 (docs/kontrak-busana.md bagian 2): `@{as_…/os_…}` menyebut karakter dengan setelan tertentu.
// Sama persis dengan public/js/mention.js.
export const MENTION_PATTERN = /@\{(as_[0-9a-f]{12})(?:\/(os_[0-9a-f]{12}))?\}/g;
export const mentionToken = (assetId) => `@{${assetId}}`;
export const outfitToken = (assetId, outfitId) => `@{${assetId}/${outfitId}}`;

/** Id aset yang disebut di teks, urut kemunculan pertama, tanpa duplikat. */
export function parseMentions(text) {
  return [...new Set([...(text || '').matchAll(MENTION_PATTERN)].map((match) => match[1]))];
}

/** Sebutan dengan setelan khusus, urut kemunculan, termasuk yang berulang: [{ assetId, outfitId }]. */
export function outfitMentions(text) {
  return [...(text || '').matchAll(MENTION_PATTERN)].filter((match) => match[2]).map((match) => ({ assetId: match[1], outfitId: match[2] }));
}

/**
 * Sebutan di prompt panel untuk dikirim ke Topview. Sebutan pertama aset yang
 * dikirim sebagai acuan (`mentions`: id aset -> shortCode) menjadi `<<@shortCode>>`;
 * sebutan berikutnya dan aset yang belum jadi acuan menjadi nama aset. Satu token
 * per acuan, supaya jumlah token sama dengan jumlah input bermention.
 */
export function renderMentions(project, text, mentions = null) {
  const used = new Set();
  return text.replace(MENTION_PATTERN, (_, id) => {
    const asset = (project.assets || []).find((item) => item.id === id);
    if (!asset) return '';
    const code = asset.kind !== 'style' ? mentions?.get(id) : undefined;
    if (code && !used.has(id)) {
      used.add(id);
      return `<<@${code}>>`;
    }
    return asset.name;
  });
}

const faceCount = (asset) => (asset.kind === 'character' ? (asset.faceImages || []).length : 0);

/**
 * Setelan yang dipakai tiap Karakter panel (kontrak-busana.md bagian 4): setelan dari token, lain dari itu setelan
 * utama aset saat ini. Peta id aset -> { outfit, source: 'token' | 'main' }; Karakter tanpa setelan tidak masuk.
 */
export function panelOutfits(project, panel) {
  const fromTokens = new Map();
  for (const { assetId, outfitId } of outfitMentions(panel.prompt)) if (!fromTokens.has(assetId)) fromTokens.set(assetId, outfitId);
  const worn = new Map();
  for (const id of panel.assetIds || []) {
    const asset = (project.assets || []).find((item) => item.id === id);
    if (asset?.kind !== 'character') continue;
    const outfitId = fromTokens.get(id) ?? asset.mainOutfitId;
    const outfit = (asset.outfits || []).find((item) => item.id === outfitId);
    if (outfit) worn.set(id, { outfit, source: fromTokens.has(id) ? 'token' : 'main' });
  }
  return worn;
}

/** Rekaman gambar panel: setelan tiap Karakter panel saat generate (null = tanpa setelan). */
export function outfitIdsOf(project, panel) {
  const worn = panelOutfits(project, panel);
  const ids = (panel.assetIds || []).filter((id) => (project.assets || []).find((item) => item.id === id)?.kind === 'character');
  return Object.fromEntries(ids.map((id) => [id, worn.get(id)?.outfit.id ?? null]));
}

/** Isian acuan untuk rencana; kosong untuk Karakter tanpa setelan supaya rencana v7 tidak berubah (tolok ukur 1). */
export const outfitFields = (worn) => (worn ? { outfitId: worn.outfit.id, outfitName: worn.outfit.name, outfitSource: worn.source } : {});

/** " (2 di antaranya setelan)" untuk pesan batas acuan; kosong tanpa setelan, jadi pesan v7 tidak berubah. */
export function outfitCountText(references) {
  const count = references.filter((item) => item.outfitId).length;
  return count ? ` (${count} di antaranya setelan)` : '';
}

function wardrobeText(outfit) {
  const text = outfit.description.trim();
  return `Wardrobe "${outfit.name}"${text ? `: ${text}` : '.'}`;
}

/**
 * Deskripsi aset terpilih panel, urut `panel.assetIds`. Aset Style masuk ke
 * bagian gaya, sisanya sesudah prompt panel. Aset tanpa deskripsi dilewati,
 * kecuali aset yang dikirim sebagai acuan (`mentions`: id aset -> shortCode):
 * paragrafnya diawali kalimat peran dengan token `<<@shortCode>>`, atau dengan
 * nama aset bila tokennya sudah muncul di prompt panel lewat sebutan @.
 * `faces` (id aset -> jumlah): detail wajah yang benar-benar dikirim, bila sebagian dibuang karena batas acuan.
 * `outfits` (hasil panelOutfits): Karakter bersetelan mendapat kalimat Wardrobe, juga bila dikirim sebagai teks saja.
 */
export function assetTexts(project, panel, mentions = null, faces = null, outfits = null) {
  const subject = [];
  const style = [];
  const inline = new Set(parseMentions(panel.prompt));
  for (const id of panel.assetIds || []) {
    const asset = (project.assets || []).find((item) => item.id === id);
    if (!asset) continue;
    const text = asset.description.trim();
    const code = asset.kind !== 'style' ? mentions?.get(id) : undefined;
    const outfit = outfits?.get(id)?.outfit;
    if (code) {
      const who = inline.has(id) ? asset.name : `<<@${code}>>`;
      const sent = faces?.get(id) ?? faceCount(asset);
      const faceText = sent ? ` Face close-up references for ${asset.name}: ${sent} image${sent > 1 ? 's' : ''}.` : '';
      const role = outfit ? 'Identity and wardrobe reference' : ROLE_SENTENCE[asset.kind];
      subject.push(`${role} ${who}${text ? `: ${text}` : '.'}${outfit ? ` ${wardrobeText(outfit)}` : ''}${faceText}`);
    } else if (outfit) subject.push([text, wardrobeText(outfit)].filter(Boolean).join(' '));
    else if (text) (asset.kind === 'style' ? style : subject).push(text);
  }
  return { subject, style };
}

/** Prompt panel, deskripsi aset, gaya visual, lalu deskripsi aset Style. Satu baris kosong di antaranya. */
export function composePrompt(project, scene, panel, mentions = null, faces = null, outfits = null) {
  const style = (scene.styleOverride || '').trim() || (project.settings.stylePrompt || '').trim();
  const assets = assetTexts(project, panel, mentions, faces, outfits);
  return [renderMentions(project, panel.prompt.trim(), mentions), ...assets.subject, style, ...assets.style].filter(Boolean).join('\n\n');
}

/**
 * Input `reference_image` untuk acuan yang siap: kartu aset dengan mention, lalu
 * detail wajah Character sebagai media node terpisah tanpa mention.
 * needs-verification: detail wajah dikirim sebagai media node sendiri (jalur
 * terdokumentasi reference-resolution.md, "image node"); alternatifnya kartu dengan
 * banyak `primaryReferenceIds` dan selection `all_enabled`/`reference_ids` belum
 * terbukti di Topview asli. Ganti hanya di fungsi ini dan di asset-topview.mjs.
 */
export function referenceInputs(references) {
  return references.flatMap((item) => [
    {
      role: 'reference_image',
      source: { kind: 'canvas_node', nodeId: item.nodeId, ...(REFERENCE_SELECTION[item.kind] ? { selection: REFERENCE_SELECTION[item.kind] } : {}) },
      mention: { shortCode: item.shortCode },
    },
    ...(item.faceNodeIds || []).map((nodeId) => ({ role: 'reference_image', source: { kind: 'canvas_node', nodeId } })),
  ]);
}

/**
 * Detail wajah yang ikut dikirim per aset acuan (id aset -> jumlah) bila batas `max` tidak cukup untuk semuanya.
 * `counts`: id aset -> jumlah detail wajahnya, urut `panel.assetIds`. Gambar utama tiap aset dihitung dulu; sisa
 * tempat dibagi bergilir, satu detail wajah per aset tiap putaran (urut `faceImages`), supaya tiap karakter punya
 * acuan wajah sebelum ada yang dapat dua. Giliran: aset yang disebut @ lebih dulu di prompt panel, lalu sisanya
 * urut `counts`. Disalin di public/js/aset.js (sentFaces); aturannya di docs/kontrak-mention-wajah.md 6.3.
 */
export function shareFaces(counts, prompt, max) {
  const order = parseMentions(prompt).filter((id) => counts.has(id));
  for (const id of counts.keys()) if (!order.includes(id)) order.push(id);
  const sent = new Map([...counts.keys()].map((id) => [id, 0]));
  let room = (max ?? Infinity) - counts.size;
  const rounds = Math.max(0, ...counts.values());
  for (let round = 0; round < rounds; round += 1) {
    for (const id of order) {
      if (room > 0 && counts.get(id) > round) {
        sent.set(id, round + 1);
        room -= 1;
      }
    }
  }
  return sent;
}

/** Jumlah karakter yang ditambahkan deskripsi aset (dan token acuan) ke prompt akhir, termasuk pemisahnya. */
export function assetCharCount(project, panel, mentions = null, faces = null, outfits = null) {
  const { subject, style } = assetTexts(project, panel, mentions, faces, outfits);
  return [...subject, ...style].reduce((sum, text) => sum + text.length + 2, 0);
}

const UPLOADABLE_MIME = ['image/png', 'image/jpeg'];

/**
 * Status satu aset sebagai acuan gambar di canvas tertentu (kontrak-aset.md bagian 7.4).
 * `style`, `no-image`, `webp`: hanya teks, tidak pernah jadi input.
 * `not-mounted`, `no-primary`, `pending`, `no-faces`: seharusnya jadi acuan tapi belum siap, generate ditahan.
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
  if (faceNodeIds(asset, mapping).includes(undefined)) return 'no-faces';
  return 'ready';
}

/**
 * Status kartu setelan sebagai acuan di canvas (kontrak-busana.md bagian 4). Detail wajah tetap media node aset.
 * Semua status selain `ready` menahan generate Topview kecuali Ay memilih kirim tanpa acuan.
 */
export function outfitStatus(asset, outfit, canvasId) {
  if (!outfit.images.some((image) => image.id === outfit.activeImageId)) return 'outfit-no-image';
  const mapping = outfit.topview?.[canvasId];
  if (!mapping?.nodeId) return 'outfit-not-mounted';
  if (mapping.consistencyStatus !== 'projected' || !mapping.shortCode) return 'outfit-pending';
  if (mapping.primaryImageId !== outfit.activeImageId) return 'outfit-no-primary';
  if (faceNodeIds(asset, asset.topview?.[canvasId]).includes(undefined)) return 'no-faces';
  return 'ready';
}

/** Node detail wajah aset di satu canvas, urut `faceImages`; `undefined` = belum dikirim ke canvas itu. */
export function faceNodeIds(asset, mapping) {
  if (asset.kind !== 'character') return [];
  return (asset.faceImages || []).map((face) => mapping?.faceNodes?.[face.id]);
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

/** `outfitChars`: bagian `assetChars` yang berasal dari kalimat setelan, disebut terpisah di pesan. */
export function validatePrompt(panel, prompt, assetChars = 0, outfitChars = 0) {
  if (!panel.prompt.trim()) return 'Prompt panel masih kosong.';
  if (prompt.length > PROMPT_MAX) {
    if (outfitChars) {
      return `Prompt akhir ${prompt.length} karakter, batas Topview ${PROMPT_MAX}. Deskripsi aset menyumbang ${assetChars - outfitChars} karakter, deskripsi setelan ${outfitChars}. Pendekkan prompt panel, gaya visual, deskripsi aset atau setelan, atau kurangi aset di panel ini.`;
    }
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
