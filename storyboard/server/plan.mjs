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
 * `used`: id aset yang tokennya sudah keluar di bagian prompt lain (prompt klip menggabungkan beberapa teks).
 */
export function renderMentions(project, text, mentions = null, used = new Set()) {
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

// --- Tinggi dan berat badan Karakter (docs/kontrak-aset.md bagian 11). Salinan di public/js/versi.js. ---

const heightOf = (asset) => (asset.kind === 'character' && asset.heightCm) || null;

/** "Vinka: about 158 cm tall, about 50 kg." atau '' bila Karakter itu tidak punya isian. Angka apa adanya, tanpa menafsir bentuk tubuh. */
export function bodyText(asset) {
  if (asset.kind !== 'character') return '';
  const parts = [asset.heightCm && `about ${asset.heightCm} cm tall`, asset.weightKg && `about ${asset.weightKg} kg`].filter(Boolean);
  return parts.length ? `${asset.name}: ${parts.join(', ')}.` : '';
}

/**
 * Kalimat urutan tinggi untuk dua Karakter atau lebih yang punya tinggi, atau '': model gambar lebih patuh pada
 * perbandingan daripada angka mutlak. Yang sama tinggi disebut sama tinggi.
 */
export function heightOrderText(assets) {
  const steps = new Map();
  for (const asset of assets) if (heightOf(asset)) steps.set(asset.heightCm, [...(steps.get(asset.heightCm) || []), asset.name]);
  const sorted = [...steps].sort((a, b) => b[0] - a[0]);
  if (sorted.reduce((sum, [, names]) => sum + names.length, 0) < 2) return '';
  const list = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);
  if (sorted.length === 1) return `Height when they stand together: ${list(sorted[0][1])} are the same height (${sorted[0][0]} cm).`;
  const parts = sorted.map(([cm, names], index) => {
    if (index) return `then ${list(names)}${names.length > 1 ? ' at the same height' : ''} (${cm} cm)`;
    return names.length > 1 ? `${list(names)} are the tallest, at the same height (${cm} cm)` : `${names[0]} is the tallest (${cm} cm)`;
  });
  return `Height order when they stand together: ${parts.join(', ')}.`;
}

/**
 * Deskripsi aset terpilih panel, urut `panel.assetIds`. Aset Style masuk ke
 * bagian gaya, sisanya sesudah prompt panel. Aset tanpa deskripsi dilewati,
 * kecuali aset yang dikirim sebagai acuan (`mentions`: id aset -> shortCode):
 * paragrafnya diawali kalimat peran dengan token `<<@shortCode>>`, atau dengan
 * nama aset bila tokennya sudah muncul di prompt panel lewat sebutan @.
 * `faces` (id aset -> jumlah): detail wajah yang benar-benar dikirim, bila sebagian dibuang karena batas acuan.
 * `outfits` (hasil panelOutfits): Karakter bersetelan mendapat kalimat Wardrobe, juga bila dikirim sebagai teks saja.
 * Karakter yang punya tinggi atau berat badan mendapat frasa bodyText di akhir paragrafnya (dengan nama, bukan token,
 * supaya token Topview tetap satu per acuan); dua Karakter bertinggi atau lebih menambah satu kalimat urutan tinggi.
 */
export function assetTexts(project, panel, mentions = null, faces = null, outfits = null) {
  const subject = [];
  const style = [];
  const inline = new Set(parseMentions(panel.prompt));
  const picked = [];
  for (const id of panel.assetIds || []) {
    const asset = (project.assets || []).find((item) => item.id === id);
    if (!asset) continue;
    picked.push(asset);
    const text = asset.description.trim();
    const body = bodyText(asset);
    const code = asset.kind !== 'style' ? mentions?.get(id) : undefined;
    const outfit = outfits?.get(id)?.outfit;
    if (code) {
      const who = inline.has(id) ? asset.name : `<<@${code}>>`;
      const sent = faces?.get(id) ?? faceCount(asset);
      const faceText = sent ? ` Face close-up references for ${asset.name}: ${sent} image${sent > 1 ? 's' : ''}.` : '';
      const role = outfit ? 'Identity and wardrobe reference' : ROLE_SENTENCE[asset.kind];
      subject.push(`${role} ${who}${text ? `: ${text}` : '.'}${outfit ? ` ${wardrobeText(outfit)}` : ''}${faceText}${body ? ` ${body}` : ''}`);
    } else if (outfit) subject.push([text, wardrobeText(outfit), body].filter(Boolean).join(' '));
    else if (text || body) (asset.kind === 'style' ? style : subject).push([text, body].filter(Boolean).join(' '));
  }
  const order = heightOrderText(picked);
  if (order) subject.push(order);
  return { subject, style };
}

/**
 * Prompt panel, kalimat bar sinema, deskripsi aset, gaya visual, deskripsi aset Style, lalu paragraf kunci wajah. Satu
 * baris kosong di antaranya. `cinema`: hasil cinemaSentence untuk panel tunggal; lembar membawa kalimatnya sendiri di sheetPanel.
 */
export function composePrompt(project, scene, panel, mentions = null, faces = null, outfits = null, cinema = '') {
  const style = (scene.styleOverride || '').trim() || (project.settings.stylePrompt || '').trim();
  const assets = assetTexts(project, panel, mentions, faces, outfits);
  return [renderMentions(project, panel.prompt.trim(), mentions), cinema, ...assets.subject, style, ...assets.style, faceLockText(project, panel, mentions)]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Jenis gambar panel yang dibuat di PC ini, bukan di canvas Topview: Codex, hasil tandai, lembar gabungan dari gambar
 * sub (`taskType: 'compose'`), dan potongan lembar (`cropOf`). Gambar seperti ini baru diunggah ke canvas saat dipakai
 * sebagai frame klip (codex-image.mjs placeCodexFrames). null untuk gambar Topview biasa.
 */
export function localImageKind(image) {
  if (image.model === 'codex') return 'buatan Codex';
  if (image.mark) return 'hasil tandai';
  if (image.taskType === 'compose') return 'lembar gabungan';
  if (image.cropOf) return 'potongan lembar';
  return null;
}

// --- Kunci struktur wajah (docs/kontrak-kunci-wajah.md). Salinan di public/js/aset.js. ---

/** Setelan kunci wajah proyek. Tanpa isian berarti menyala, jadi proyek lama ikut bawaan. */
export const faceLockOn = (settings) => settings.faceLock ?? true;

// Paling akhir di prompt dan menyebut dirinya menang atas arahan kamera dan "Alternate take" (variantPrompt di
// store.mjs), yang ditaruh paling depan. Ekspresi tetap boleh berubah: varian 4 meminta ekspresi baru.
const FACE_RULE = 'Do not change skull or jaw shape, eyes, nose, lips, brows, ears, hairline, proportions, skin tone or age.';
const FACE_SIDES = 'The face matches the references from every angle; the left and right profiles of a 3-in-1 face sheet, when given, set the side view.';
const FACE_END = 'Expressions may change, face structure may not.';
export const FACE_LOCK_TEXT = `Face lock, overriding any camera, pose, light or alternate-take direction: every referenced character keeps the exact face structure of their reference images. ${FACE_RULE} ${FACE_SIDES} ${FACE_END}`;

/**
 * Paragraf kunci wajah klip video (kontrak-video.md butir 10), dari bagian kalimat yang sama dengan FACE_LOCK_TEXT.
 * `frame`: nama gambar panel di prompt klip ('start frame' atau 'visual reference') sebagai patokan wajah bila tidak ada
 * gambar acuan Karakter yang ikut terkirim (`referenced` false). `assetFaces`: gambar wajah aset terkirim sebagai acuan
 * utama (kontrak-video.md butir 14), jadi wajah di frame storyboard disebut bukan patokan.
 */
export function videoFaceLockText(referenced, frame, assetFaces = false) {
  const anchor = assetFaces
    ? "every character keeps the exact face structure of their own character face reference, not the faces drawn in the scene or storyboard frames,"
    : referenced
      ? 'every referenced character keeps the exact face structure of their reference images'
      : `every character keeps the exact face structure shown in the ${frame}`;
  return `Face lock, overriding any camera, motion or light direction: ${anchor} in every frame of the video, including head turns and fast motion. ${FACE_RULE} ${referenced ? `${FACE_SIDES} ` : ''}${FACE_END}`;
}

/** Paragraf kunci wajah, atau '' bila setelannya mati atau tidak ada Karakter panel yang dikirim sebagai gambar acuan (`mentions`). */
export function faceLockText(project, panel, mentions) {
  if (!faceLockOn(project.settings) || !mentions?.size) return '';
  const referenced = (panel.assetIds || []).some((id) => mentions.has(id) && (project.assets || []).find((item) => item.id === id)?.kind === 'character');
  return referenced ? FACE_LOCK_TEXT : '';
}

/** Tambahan pesan batas prompt Topview, seperti cinemaCharsText. */
export const faceLockCharsText = (text) => `Aturan kunci wajah menyumbang ${text.length + 2} karakter; sakelarnya ada di Pengaturan.`;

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

const TEXT_ONLY_REASON = {
  style: 'Aset Gaya hanya dikirim sebagai teks.',
  'no-image': 'Aset belum punya gambar, dikirim sebagai teks.',
  webp: 'Gambar WebP tidak bisa diunggah ke Topview, aset dikirim sebagai teks.',
};
// [sebab, jalan keluar]: klip video memakai sebabnya saja, karena jalan keluar "kirim tanpa acuan" milik dialog gambar.
const ISSUE_TEXT = {
  'not-mounted': ['belum terpasang di canvas', 'Pasang ke canvas dulu, atau kirim tanpa acuan.'],
  'no-primary': ['gambar utamanya belum dikirim ke kartu di canvas', 'Pasang ke canvas lagi, atau kirim tanpa acuan.'],
  pending: ['menunggu Topview selesai memproses kartunya', 'Coba lagi sebentar, atau kirim tanpa acuan.'],
  'no-faces': ['punya detail wajah yang belum dikirim ke canvas', 'Pasang ke canvas lagi, atau kirim tanpa acuan.'],
};
// Sesudah `Setelan "<setelan>" milik <nama>` (kontrak-busana.md bagian 4).
const OUTFIT_ISSUE_TEXT = {
  'outfit-not-mounted': ['belum dipasang ke canvas', 'Pasang ke canvas lagi, atau kirim tanpa acuan.'],
  'outfit-pending': ['menunggu Topview selesai memproses kartunya', 'Coba lagi sebentar, atau kirim tanpa acuan.'],
  'outfit-no-primary': ['gambarnya belum dikirim ke kartu di canvas', 'Pasang ke canvas lagi, atau kirim tanpa acuan.'],
  'outfit-no-image': ['belum punya gambar', 'Buat atau unggah gambarnya, atau sebut karakternya tanpa setelan.'],
};

/**
 * Aset panel dipilah: acuan yang siap dikirim, aset teks saja, dan aset yang
 * seharusnya jadi acuan tapi belum siap (kontrak-aset.md bagian 7.4). Karakter
 * bersetelan memakai kartu setelan; detail wajahnya tetap dari kartu aset.
 * Masalah membawa `message` (dialog gambar) dan `reason` (sebab saja, kalimat lengkap dengan subjek).
 */
export function sortAssets(project, panel, canvasId, outfits) {
  const references = [];
  const textOnly = [];
  const issues = [];
  for (const id of panel.assetIds) {
    const asset = project.assets.find((item) => item.id === id);
    const worn = outfits.get(id);
    const status = worn ? outfitStatus(asset, worn.outfit, canvasId) : referenceStatus(asset, canvasId);
    const label = { assetId: asset.id, name: asset.name, kind: asset.kind, ...outfitFields(worn) };
    if (status === 'ready') {
      const mapping = (worn ? worn.outfit : asset).topview[canvasId];
      references.push({ ...label, nodeId: mapping.nodeId, shortCode: mapping.shortCode, faceNodeIds: faceNodeIds(asset, asset.topview[canvasId]) });
    } else if (TEXT_ONLY_REASON[status]) textOnly.push({ ...label, code: status, reason: TEXT_ONLY_REASON[status] });
    else {
      const outfitIssue = OUTFIT_ISSUE_TEXT[status];
      const subject = outfitIssue ? `Setelan "${worn.outfit.name}" milik ${asset.name}` : `Aset "${asset.name}"`;
      const [reason, fix] = outfitIssue || ISSUE_TEXT[status];
      issues.push({ ...label, code: status, message: `${subject} ${reason}. ${fix}`, reason: `${subject} ${reason}.` });
    }
  }
  return { references, textOnly, issues };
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

// --- Lembar storyboard per scene (docs/kontrak-aset.md bagian 10) ---

export const SHEET_FRAMES_MAX = 9;
export const SHEET_FRAMES_MIN = 2;
// Kolom x baris per jumlah frame: paling banyak 3 kolom supaya tiap frame tetap cukup besar di satu gambar.
const SHEET_GRID = { 2: [2, 1], 3: [3, 1], 4: [2, 2], 5: [3, 2], 6: [3, 2], 7: [3, 3], 8: [3, 3], 9: [3, 3] };

export const ratioValue = (ratio) => {
  const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(ratio || '');
  return match && Number(match[1]) > 0 && Number(match[2]) > 0 ? Number(match[1]) / Number(match[2]) : null;
};

// --- Bar hitam sinema (docs/kontrak-bar-sinema.md). Salinan di public/js/versi.js. ---

export const CINEMA_RATIOS = ['2.39:1', '2:1', '1.85:1'];

/** Setelan bar sinema proyek. Tanpa isian berarti bawaan: tercentang, 2.39:1. Proyek lama tidak punya isiannya. */
export const cinemaSettings = (settings) => ({
  enabled: settings.cinemaBars ?? true,
  ratio: CINEMA_RATIOS.includes(settings.cinemaBarsRatio) ? settings.cinemaBarsRatio : CINEMA_RATIOS[0],
});

/**
 * Pita terlihat untuk frame berasio `frameRatio`: `{ ratio, band, frame, percent }`, atau null bila bar tidak berlaku.
 * Bar hanya untuk frame landscape yang lebih tinggi daripada pita: frame tegak atau persegi akan tertutup hampir
 * seluruhnya, dan frame yang sudah selebar pita tidak butuh bar. `percent`: tinggi tiap bar terhadap tinggi frame,
 * satu angka di belakang koma (16:9: 12.8 untuk 2.39:1, 5.6 untuk 2:1, 2 untuk 1.85:1).
 */
export function cinemaBand(settings, frameRatio) {
  const { enabled, ratio } = cinemaSettings(settings);
  const frame = ratioValue(frameRatio);
  const band = ratioValue(ratio);
  if (!enabled || !frame || frame <= 1 || frame >= band) return null;
  return { ratio, band, frame, percent: Math.round((1 - frame / band) * 500) / 10 };
}

/**
 * Kalimat komposisi untuk prompt panel tunggal (`sheet` false) atau lembar (`sheet` true), atau '' tanpa pita. Gambar
 * tetap diminta penuh; bar ditempel aplikasi sesudah gambar jadi (letterbox.mjs), bukan digambar model.
 */
export function cinemaSentence(band, sheet = false) {
  if (!band) return '';
  return sheet
    ? `Compose every frame for a ${band.ratio} cinema crop: the top and bottom ${band.percent}% of each frame will be covered by black bars afterwards, so keep every face, eye line, hand action and key prop inside the central horizontal band of its frame, and fill the whole frame with the scene without drawing the bars.`
    : `Compose for a ${band.ratio} cinema crop: the top and bottom ${band.percent}% of the image will be covered by black bars afterwards, so keep every face, eye line, hand action and key prop inside the central horizontal band, and fill the whole image with the scene without drawing the bars.`;
}

/** Tambahan pesan batas prompt: kalimat bar sinema ikut dihitung (dengan pemisahnya), dan bisa dimatikan Ay. */
export const cinemaCharsText = (sentence) => `Kalimat bar sinema menyumbang ${sentence.length + 2} karakter; centangnya ada di Pengaturan.`;

// --- Pohon sub adegan (docs/kontrak-sub-adegan.md) ---
// Panel tetap rata di scene.panels; `parentId` opsional menunjuk panel induk di scene yang sama. Urutan simpan selalu
// urutan pohon (induk lalu sub-subnya), jadi pemakai lama yang membaca scene.panels melihat sub tepat sesudah induknya.

/** Kedalaman paling dalam: panel di tingkat ini tidak bisa punya sub lagi (indentasi daftar scene dan konteks Claude). */
export const SUB_DEPTH_MAX = 5;

export const childrenOf = (panels, id) => panels.filter((panel) => (panel.parentId ?? null) === id);

/** Tingkat panel: 1 untuk panel tanpa induk. */
export function depthOf(panels, panel) {
  let depth = 1;
  const seen = new Set([panel.id]);
  for (let at = panel; at.parentId; depth += 1) {
    at = panels.find((item) => item.id === at.parentId);
    if (!at || seen.has(at.id)) break;
    seen.add(at.id);
  }
  return depth;
}

/** Nomor panel di pohon scene: 01, 01.2, 01.2.1. Sama dengan panelTree di public/js/pohon.js. */
export function panelCode(panels, panel) {
  const chain = [];
  const seen = new Set();
  for (let at = panel; at && !seen.has(at.id); at = panels.find((item) => item.id === at.parentId)) {
    seen.add(at.id);
    chain.unshift(childrenOf(panels, at.parentId ?? null).indexOf(at) + 1);
  }
  return [String(chain[0]).padStart(2, '0'), ...chain.slice(1)].join('.');
}

/** Id semua turunan panel (sub, sub dari sub, dan seterusnya). */
export function descendantIds(panels, id) {
  const out = [];
  for (const child of childrenOf(panels, id)) out.push(child.id, ...descendantIds(panels, child.id));
  return out;
}

/**
 * Urutan pohon dari urutan sekarang: sesama saudara tetap berurutan, sub tepat sesudah induknya. `parentId` yang
 * menunjuk panel yang tidak ada, dirinya sendiri, atau membentuk lingkaran dihapus (panel itu jadi panel utama).
 */
export function treeOrder(panels) {
  const ids = new Set(panels.map((panel) => panel.id));
  for (const panel of panels) if (panel.parentId && (!ids.has(panel.parentId) || panel.parentId === panel.id)) delete panel.parentId;
  const out = [];
  const placed = new Set();
  const visit = (parentId) => {
    for (const panel of panels) {
      if ((panel.parentId ?? null) !== parentId || placed.has(panel.id)) continue;
      placed.add(panel.id);
      out.push(panel);
      visit(panel.id);
    }
  };
  visit(null);
  // Sisa hanya bisa berupa lingkaran induk; diputus di panel pertamanya.
  for (const panel of panels) {
    if (placed.has(panel.id)) continue;
    delete panel.parentId;
    placed.add(panel.id);
    out.push(panel);
    visit(panel.id);
  }
  return out;
}

/**
 * Frame lembar untuk panel ini. Panel yang punya sub: sub langsungnya (lembar induk, kontrak-sub-adegan.md bagian 3).
 * Tanpa sub: panel sejajarnya (induk yang sama), yang untuk data tanpa sub berarti semua panel scene seperti dulu.
 * Panel tanpa Prompt visual dilewati; lebih dari SHEET_FRAMES_MAX dipotong dari belakang.
 * `skipped`: [{ panelId, title, reason: 'empty' | 'over' }]. `subs`: true bila frame berasal dari sub.
 */
export function sheetFrames(scene, owner = null) {
  const kids = owner ? childrenOf(scene.panels, owner.id) : [];
  const source = kids.length ? kids : owner ? childrenOf(scene.panels, owner.parentId ?? null) : scene.panels;
  const frames = [];
  const skipped = [];
  for (const panel of source) {
    if (!panel.prompt.trim()) skipped.push({ panelId: panel.id, title: panel.title, reason: 'empty' });
    else if (frames.length >= SHEET_FRAMES_MAX) skipped.push({ panelId: panel.id, title: panel.title, reason: 'over' });
    else frames.push(panel);
  }
  return { frames, skipped, subs: kids.length > 0 };
}

export const sheetGrid = (count) => {
  const [columns, rows] = SHEET_GRID[count] || [1, 1];
  return { columns, rows };
};

// Sel dianggap cocok dengan frame bila rasionya berbeda paling banyak 1,2 kali: frame mengisi paling sedikit 83% sel.
const SHEET_FIT_MAX = 1.2;

/**
 * Susunan lembar untuk mesin yang hanya punya beberapa ukuran kanvas (Codex): grid dan kanvas dipilih bersama supaya
 * sel berbentuk frame. Laporan Ay 28 Nov 2026: 6 frame 16:9 di tabel SHEET_GRID (3 x 2) dan kanvas 1536 x 1024 menjadi
 * sel persegi. `canvases`: [{ ratio, width, height }]. Calon: 1 sampai 3 kolom, baris secukupnya (tanpa baris kosong),
 * di tiap kanvas. Dari calon yang rasio selnya paling jauh SHEET_FIT_MAX dari rasio frame dipilih yang frame-nya paling
 * besar (persegi panjang berasio frame terbesar yang muat di sel); bila tidak ada, dari calon yang rasionya terdekat.
 * Seri: sel kosong paling sedikit, rasio terdekat, lalu kolom terbanyak (seperti SHEET_GRID).
 * Hasil: `{ columns, rows, ratio }` dengan `ratio` rasio kanvas terpilih.
 */
export function sheetLayout(count, frameRatio, canvases) {
  const frame = ratioValue(frameRatio) ?? 16 / 9;
  const frames = Math.max(1, count);
  const options = [];
  for (const canvas of canvases) {
    for (let columns = 1; columns <= Math.min(3, frames); columns += 1) {
      const rows = Math.ceil(frames / columns);
      const width = canvas.width / columns;
      const height = canvas.height / rows;
      options.push({
        columns,
        rows,
        ratio: canvas.ratio,
        // Dibulatkan supaya dua susunan yang sama besar benar-benar seri, bukan beda di angka pecahan terakhir.
        off: Math.round(Math.abs(Math.log(width / height / frame)) * 1e6),
        used: Math.round(Math.min(width, height * frame) ** 2 / frame),
        empty: columns * rows - frames,
      });
    }
  }
  const limit = Math.round(Math.log(SHEET_FIT_MAX) * 1e6);
  const nearest = Math.min(...options.map((item) => item.off));
  const [best] = options
    .filter((item) => item.off <= Math.max(limit, nearest))
    .sort((a, b) => b.used - a.used || a.empty - b.empty || a.off - b.off || b.columns - a.columns);
  return { columns: best.columns, rows: best.rows, ratio: best.ratio };
}

/** Rasio dari `options` (enum model) yang paling dekat dengan grid frame `frameRatio`, atau null bila tidak ada yang cocok. */
export function sheetRatio(options, frameRatio, { columns, rows }) {
  const frame = ratioValue(frameRatio) ?? 16 / 9;
  const wanted = (columns * frame) / rows;
  let best = null;
  for (const option of options || []) {
    const value = ratioValue(option);
    if (!value) continue; // "auto" dan sejenisnya tidak bisa dibandingkan
    const distance = Math.abs(Math.log(value / wanted));
    if (!best || distance < best.distance) best = { option, distance };
  }
  return best?.option ?? null;
}

const oneLine = (text) => text.trim().replace(/\s+/g, ' ');

/**
 * Panel semu untuk composePrompt dan aturan acuan yang sudah ada: prompt berisi permintaan grid dan satu baris per
 * frame (sebutan @ tetap berupa token), `assetIds` gabungan aset panel-panel frame urut kemunculan. `frameRatio`
 * (rasio panel atau proyek) menyebut bentuk tiap frame; rasio yang tidak terbaca ("auto") tidak disebut. `cinema`:
 * kalimat bar sinema untuk lembar (cinemaSentence), sesudah kalimat bentuk frame: frame tetap berasio `frameRatio`.
 */
export function sheetPanel(frames, grid, frameRatio = null, cinema = '') {
  const value = ratioValue(frameRatio);
  const shape = value && `${value > 1 ? 'landscape' : value < 1 ? 'portrait' : 'square'} ${frameRatio}`;
  const head = [
    `One storyboard sheet image: a grid of ${frames.length} numbered frames, ${grid.columns} columns by ${grid.rows} rows, read left to right and top to bottom.`,
    // Laporan Ay 28 Nov 2026: frame jadi persegi karena model mengisi sel. Bentuk frame disebut dari rasionya, dan sisa
    // sel yang tidak serasio dibiarkan putih (dulu "thin even white gutters", yang menyuruh frame mengisi sel).
    shape
      ? `Every frame is a separate shot of the same scene and one ${shape} picture; all frames are the same size. White gutters separate the frames: where a grid cell is not ${frameRatio}, the frame keeps its ${frameRatio} shape and the rest of the cell stays white.`
      : 'Every frame is a separate shot of the same scene; all frames are the same size and shape, separated by white gutters.',
    cinema,
    'Each frame has its frame number small in its top-left corner. Keep the same characters, wardrobe, and visual style in every frame.',
    // Laporan Ay 27 Nov 2026: wajah di lembar bergeser dari acuan. Tanpa nama aset supaya token Topview tetap satu per acuan.
    'Every referenced character keeps exactly the face of their reference images in every frame, also in side views and small or blurred figures. Do not add extra people who look like a referenced character; a person without a reference image must look clearly different from every referenced character.',
    'No captions, titles, or any other text besides the frame numbers. No watermark.',
  ].filter(Boolean).join(' ');
  const lines = frames.map((panel, index) => `Frame ${index + 1}${panel.title.trim() ? ` (${oneLine(panel.title)})` : ''}: ${oneLine(panel.prompt)}`);
  return {
    prompt: [head, ...lines].join('\n'),
    assetIds: [...new Set(frames.flatMap((panel) => panel.assetIds || []))],
  };
}

/**
 * Panel semu lembar dari frame-frame scene untuk aturan prompt dan acuan yang sudah ada (Topview dan Codex), atau null
 * bila centang panel ini mati. `info` ikut di rencana; tanpa `skipped` ia disimpan di job dan gambar.
 * `frameRatio`: rasio satu frame untuk prompt. `canvases` (hanya Codex): grid dan kanvas dipilih bersama lewat
 * sheetLayout dan `ratio` hasilnya rasio kanvas itu; tanpa `canvases` grid dari tabel SHEET_GRID (Topview).
 * `cinema`: kalimat bar sinema untuk lembar, diteruskan ke sheetPanel.
 */
export function sheetOf(scene, panel, { frameRatio = null, canvases = null, cinema = '' } = {}) {
  if (!panel.storyboardSheet) return null;
  const { frames, skipped, subs } = sheetFrames(scene, panel);
  const { ratio = null, ...grid } = canvases ? sheetLayout(frames.length, frameRatio, canvases) : sheetGrid(frames.length);
  return {
    panel: { ...panel, ...sheetPanel(frames, grid, frameRatio, cinema) },
    grid,
    ratio,
    info: { panelIds: frames.map((item) => item.id), frames: frames.length, columns: grid.columns, rows: grid.rows, ...(subs ? { subs: true } : {}), skipped },
  };
}

const titleList = (items) => items.map((item) => item.title.trim() || 'Tanpa judul').join(', ');

export function sheetNotes(info) {
  const empty = info.skipped.filter((item) => item.reason === 'empty');
  const over = info.skipped.filter((item) => item.reason === 'over');
  return [
    ...(empty.length ? [`Lembar storyboard melewati panel tanpa Prompt visual: ${titleList(empty)}.`] : []),
    ...(over.length ? [`Lembar storyboard memuat ${SHEET_FRAMES_MAX} frame pertama. Panel sesudahnya tidak ikut: ${titleList(over)}.`] : []),
  ];
}

export const sheetFramesProblem = (info) =>
  info.frames < SHEET_FRAMES_MIN && info.subs
    ? `Lembar storyboard butuh paling sedikit ${SHEET_FRAMES_MIN} sub adegan berisi Prompt visual di panel ini, sekarang ${info.frames}. Isi Prompt visual sub adegannya, tambah sub adegan, atau matikan centang lembar storyboard.`
    : info.frames < SHEET_FRAMES_MIN
    ? `Lembar storyboard butuh paling sedikit ${SHEET_FRAMES_MIN} panel berisi Prompt visual di scene ini, sekarang ${info.frames}. Isi Prompt visual panel lain, pakai "Tambah adegan dengan Claude" di scene ini, atau matikan centang lembar storyboard.`
    : null;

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
