// Tanpa impor browser supaya bisa diuji dengan node --test.
import { MENTION_PATTERN, outfitMentions, parseMentions } from './mention.js';
import { CODEX_MODEL } from './model-groups.js';
import { sheetSource } from './pohon.js';
import { bodyText, cinemaBand, cinemaCharsText, cinemaSentence, heightOrderText, ratioValue } from './versi.js';

/** Salinan server/plan.mjs renderMentions: sebutan pertama aset acuan jadi `<<@shortCode>>`, sisanya nama aset. */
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

// Urutan dan label dari mockup aset v1 (usulan Uci no. 2). "Produk" di mockup tidak ada di server
// (kontrak-aset.md bagian 1), jadi tidak ditampilkan.
export const ASSET_KINDS = [
  { kind: 'character', label: 'Karakter' },
  { kind: 'prop', label: 'Prop' },
  { kind: 'environment', label: 'Lokasi' },
  { kind: 'style', label: 'Gaya' },
  { kind: 'custom', label: 'Lainnya' },
];

export const kindLabel = (kind) => ASSET_KINDS.find((item) => item.kind === kind)?.label || kind;

// Batas dari kontrak-aset.md bagian 1, 2.2, dan 2.4.
export const ASSET_NAME_MAX = 80;
export const ASSET_DESCRIPTION_MAX = 600;
export const PANEL_ASSETS_MAX = 8;
export const UPLOAD_MAX_BYTES = 20 * 1024 * 1024;
export const UPLOAD_TYPES = ['image/png', 'image/jpeg'];
export const FINAL_PROMPT_MAX = 4000;

const UPLOADABLE_MIME = ['image/png', 'image/jpeg'];

/** Salinan server/plan.mjs referenceStatus (kontrak-aset.md 7.4). */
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

// Detail wajah Karakter (docs/kontrak-mention-wajah.md bagian 1): hanya dipakai aset Karakter.
export const MAX_FACE_IMAGES = 4;
export const faceImagesOf = (asset) => (asset.kind === 'character' ? asset.faceImages || [] : []);

/** Node detail wajah di satu canvas, urut `faceImages`; `undefined` = belum dikirim (salinan server). */
export function faceNodeIds(asset, mapping) {
  return faceImagesOf(asset).map((face) => mapping?.faceNodes?.[face.id]);
}

// ---------- Busana (docs/kontrak-busana.md) ----------
// Batas dari kontrak bagian 1 dan 6.1.
export const MAX_OUTFITS = 6;
export const MAX_OUTFIT_IMAGES = 8;
export const OUTFIT_NAME_MAX = 60;
export const OUTFIT_DESCRIPTION_MAX = 600;
export const MAX_STYLE_IMAGES = 2;
export const WARDROBE_KINDS = ['style', 'prop', 'custom'];
// Sama dengan server/codex-image.mjs CODEX_REFERENCE_MAX (uji nyata 25 Nov 2026).
export const CODEX_REFERENCE_MAX = 5;
// Salinan CODEX_CANVASES di server/codex-image.mjs: ukuran image_gen untuk susunan lembar Codex.
export const CODEX_CANVASES = [
  { ratio: '1:1', width: 1024, height: 1024 },
  { ratio: '3:2', width: 1536, height: 1024 },
  { ratio: '2:3', width: 1024, height: 1536 },
];

export const activeOutfitImage = (outfit) => outfit?.images.find((image) => image.id === outfit.activeImageId) || null;
export const outfitsOf = (asset) => (asset.kind === 'character' ? asset.outfits || [] : []);
export const mainOutfit = (asset) => outfitsOf(asset).find((outfit) => outfit.id === asset.mainOutfitId) || null;

/** Salinan server/plan.mjs panelOutfits: id aset -> { outfit, source: 'token' | 'main' }. */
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

/** Salinan server/plan.mjs outfitStatus. */
export function outfitStatus(asset, outfit, canvasId) {
  if (!outfit.images.some((image) => image.id === outfit.activeImageId)) return 'outfit-no-image';
  const mapping = outfit.topview?.[canvasId];
  if (!mapping?.nodeId) return 'outfit-not-mounted';
  if (mapping.consistencyStatus !== 'projected' || !mapping.shortCode) return 'outfit-pending';
  if (mapping.primaryImageId !== outfit.activeImageId) return 'outfit-no-primary';
  if (faceNodeIds(asset, asset.topview?.[canvasId]).includes(undefined)) return 'no-faces';
  return 'ready';
}

/**
 * Tombol generate di baris setelan, juga judul dialognya. Setelan tanpa gambar memakai tombol utama (kuning) karena
 * Ay tidak mengenali "Desain ulang busana" sebagai tombol generate. Nonaktif saat job antre atau berjalan.
 */
export function outfitGenerateButton(outfit) {
  const first = !outfit.images.length;
  return {
    label: first ? 'Generate gambar setelan' : 'Generate versi baru',
    primary: first,
    disabled: ['queued', 'running'].includes(outfit.job?.status),
  };
}

/**
 * Status kartu setelan di canvas untuk bagian Busana (mockup layar 1): tone, kalimat, dan aksi `mount`.
 * Ganti versi tidak memasang ulang otomatis (keputusan Ay no. 38 butir 4), jadi `outfit-no-primary` meminta Pasang lagi.
 */
export function outfitRefState(asset, outfit, { connected, canvasId, mounting = false }) {
  const code = outfitStatus(asset, outfit, canvasId);
  if (code === 'outfit-no-image') {
    return { tone: 'info', short: 'Belum ada gambar, jadi belum bisa jadi setelan utama, dipilih di menu @, atau dipasang ke canvas. Tekan Generate gambar setelan untuk membuat versi pertamanya.' };
  }
  const label = `"${asset.name} · ${outfit.name}"`;
  if (!connected || !canvasId) {
    return { tone: 'info', short: 'Belum dikirim ke Topview. Panel bermodel Codex tetap bisa memakai setelan ini.' };
  }
  if (mounting) return { tone: 'info', short: `Memasang kartu ${label} ke canvas Topview…` };
  const mapping = outfit.topview?.[canvasId];
  if (mapping?.error) return { tone: 'error', short: `Pemasangan ke canvas Topview gagal. Pesan dari Topview: ${mapping.error}`, action: 'mount' };
  if (code === 'outfit-not-mounted') {
    return { tone: 'info', short: 'Belum terpasang di canvas Topview: panel Topview yang memakai setelan ini ditahan. Codex tetap bisa memakainya.', action: 'mount' };
  }
  if (code === 'outfit-pending') return { tone: 'info', short: 'Menunggu indeks Topview. Panel Topview yang memakai setelan ini ditahan sampai selesai.' };
  if (code === 'outfit-no-primary') {
    return { tone: 'info', short: 'Versi aktif berganti sejak terakhir dipasang. Pasang lagi supaya kartu di canvas memakai versi ini; sampai itu panel Topview ditahan.', action: 'mount' };
  }
  if (code === 'no-faces') return { tone: 'info', short: `Detail wajah ${asset.name} yang baru belum dikirim ke canvas Topview.`, action: 'mount' };
  if (mapping?.textStale) return { tone: 'info', short: `Nama atau deskripsi berubah sejak dipasang. Pasang lagi supaya kartu ${label} ikut berubah.`, action: 'mount' };
  return { tone: 'ready', short: `Kartu ${label} siap di canvas Topview` };
}

const CODEX_ROLE = { character: 'main character reference', environment: 'main environment reference', prop: 'main object reference', custom: 'main reference image' };
const CODEX_KEY_RULE = "Wherever this prompt names a referenced person or object, draw exactly the one in its reference images. A face close-up decides that person's face.";
/** Salinan guideText di server/codex-image.mjs: baris pola tata letak lembar di daftar lampiran. */
export const codexGuideText = (number) =>
  `<<@image${number}>> is the layout guide for this sheet, not a picture to draw: each grey box marks where one frame goes, numbered left to right and top to bottom. Draw every frame exactly inside its box, at the box's shape and size, and keep everything outside the boxes plain white. Do not copy the guide's grey fill or outlines.`;

/**
 * Lampiran Codex untuk panel, salinan server/codex-image.mjs attachmentsFor tanpa cek berkas (klien tidak bisa
 * membacanya): token `image<n>` per aset bergambar, setelan menggantikan gambar utama, detail wajah dipangkas ke 5.
 * `blocked`: Karakter yang setelannya belum bergambar (server menahan Generate). `key`: daftar acuan bernama di awal
 * prompt gambar, salinan referenceKey server (kontrak-aset.md 10.7). `guide` (lembar Codex berasio frame terbaca):
 * pola tata letak dilampirkan terakhir bila acuan aset menyisakan tempat; pola tidak menggeser detail wajah
 * (kontrak-aset.md 10.10).
 */
export function codexMentions(project, panel, guide = false) {
  const outfits = panelOutfits(project, panel);
  const candidates = [];
  const blocked = [];
  for (const id of panel.assetIds || []) {
    const asset = (project.assets || []).find((item) => item.id === id);
    if (!asset || asset.kind === 'style') continue;
    const worn = outfits.get(id);
    const owner = worn ? worn.outfit : asset;
    if (!owner.images.some((image) => image.id === owner.activeImageId)) {
      if (worn) blocked.push(id);
      continue;
    }
    candidates.push(asset);
  }
  const sent = sentFaces(project, new Map(candidates.map((asset) => [asset.id, null])), CODEX_REFERENCE_MAX, panel.prompt);
  const mentions = new Map();
  const lines = [];
  for (const asset of candidates) {
    const token = `image${lines.length + 1}`;
    mentions.set(asset.id, token);
    const worn = outfits.get(asset.id);
    lines.push(`<<@${token}>> is ${asset.name}: ${CODEX_ROLE[asset.kind]}${worn ? `, wardrobe "${worn.outfit.name}"` : ''}.`);
    for (let n = 0; n < sent.get(asset.id); n += 1) {
      lines.push(`<<@image${lines.length + 1}>> is a face close-up of ${asset.name}, the same person as <<@${token}>>.`);
    }
  }
  if (guide && lines.length < CODEX_REFERENCE_MAX) lines.push(codexGuideText(lines.length + 1));
  const key = lines.length
    ? ['Reference images, in attachment order:', ...lines.map((line, index) => `${index + 1}. ${line}`), CODEX_KEY_RULE].join('\n')
    : '';
  return { mentions, faces: sent, blocked, key };
}

/** Kalimat aturan busana dari gaya proyek, dikutip apa adanya (mockup layar 2); seluruh gaya bila tidak ada yang cocok. */
const WARDROBE_WORDS = /kerudung|hijab|jilbab|busana|baju|pakaian|lengan|rok|celana|tertutup|wardrobe|cloth|outfit|dress|sleeve|skirt|trouser|modest|covered/i;
export function wardrobeRules(stylePrompt) {
  const text = (stylePrompt || '').trim();
  const sentences = text.match(/[^.!?]+[.!?]*/g) || [];
  const picked = sentences.filter((sentence) => WARDROBE_WORDS.test(sentence)).map((sentence) => sentence.trim());
  return picked.length ? picked.join(' ') : text;
}

// Kata yang bertentangan dengan aturan tertutup dan berkerudung (mockup layar 2, keputusan Ay no. 38 butir 5).
// Hanya diperiksa bila gaya proyek memang memuat aturan itu, karena proyek lain bisa punya aturan lain.
const MODEST_RULE = /kerudung|hijab|jilbab|tertutup|modest|long[- ]sleeve|lengan panjang/i;
const MODESTY_CONFLICTS = [/sleeveless/i, /crop(ped)?[ -]?top/i, /\bshorts\b/i, /mini[ -]?skirt/i, /\bbare\b/i, /off[ -]the[ -]shoulder/i, /tanpa lengan/i, /rok mini/i, /celana pendek/i, /perut terbuka/i, /without (a )?hijab/i, /no hijab/i, /tanpa kerudung/i];
export function modestyConflicts(text, stylePrompt) {
  if (!MODEST_RULE.test(stylePrompt || '')) return [];
  return MODESTY_CONFLICTS.map((pattern) => pattern.exec(text || '')?.[0]).filter(Boolean);
}

/** Batas gambar acuan model (`reference_image` di image_edit), atau null bila model tidak menerima acuan. */
export function referenceMax(model) {
  return model?.tasks?.image_edit?.roles?.find((role) => role.role === 'reference_image')?.max ?? null;
}

/**
 * Detail wajah yang ikut dikirim per aset acuan (id aset -> jumlah) setelah batas `max`, salinan shareFaces di
 * server/plan.mjs: gambar utama tidak pernah dibuang, sisa tempat dibagi bergilir satu detail wajah per aset tiap
 * putaran (urut `faceImages`). Giliran: aset yang disebut @ lebih dulu di `prompt` panel, lalu sisanya urut `mentions`.
 */
export function sentFaces(project, mentions, max, prompt) {
  const counts = new Map();
  for (const id of mentions.keys()) counts.set(id, faceImagesOf((project.assets || []).find((item) => item.id === id) || {}).length);
  const order = parseMentions(prompt).filter((id) => counts.has(id));
  for (const id of counts.keys()) if (!order.includes(id)) order.push(id);
  const faces = new Map([...counts.keys()].map((id) => [id, 0]));
  let room = (max ?? Infinity) - counts.size;
  const rounds = Math.max(0, ...counts.values());
  for (let round = 0; round < rounds; round += 1) {
    for (const id of order) {
      if (room > 0 && counts.get(id) > round) {
        faces.set(id, round + 1);
        room -= 1;
      }
    }
  }
  return faces;
}

/** Jumlah gambar acuan yang dikirim: kartu aset ditambah detail wajahnya (kontrak 6.3). */
export function referenceImageCount(project, mentions) {
  let count = 0;
  for (const id of mentions.keys()) {
    const asset = (project.assets || []).find((item) => item.id === id);
    if (asset) count += 1 + faceImagesOf(asset).length;
  }
  return count;
}

/**
 * Keterangan saat acuan panel melebihi batas model (permintaan Ay 25 Nov 2026), dipakai panel Scene dan dialog
 * Generate. `total`: semua gambar utama dan detail wajah aset acuan; `assets`: jumlah gambar utamanya. null bila
 * semuanya muat. `blocked`: gambar utama saja sudah lewat batas, jadi server menolak Generate. Tanpa `blocked` server
 * sudah membagi detail wajah sendiri, jadi teksnya catatan, bukan perintah memperbaiki (laporan Ay 27 Nov 2026).
 */
export function referenceNotice(modelName, total, assets, max, outfits = 0) {
  if (!max || total <= max) return null;
  const title = `Acuan melebihi batas ${modelName}: ${total} gambar, batasnya ${max}.`;
  // `outfits`: berapa dari `assets` yang berupa gambar setelan (mockup busana layar 4). Tanpa setelan, teks v7 tetap.
  if (assets > max) {
    return {
      blocked: true,
      title,
      lines: [
        outfits
          ? `${assets} gambar setelan dan gambar utama saja sudah tidak muat. Gambar itu tidak pernah dibuang, jadi Generate ditolak.`
          : `${assets} gambar utama aset saja sudah tidak muat, jadi Generate ditolak.`,
        'Kurangi aset yang di-@ atau dipilih di panel ini, atau pilih model dengan batas acuan lebih besar.',
      ],
    };
  }
  return {
    blocked: false,
    title: `Detail wajah dibagi otomatis, batas ${modelName} ${max} gambar acuan.`,
    lines: [
      outfits
        ? `${total - max} detail wajah tidak dikirim. Tiap karakter tetap mengirim gambar setelannya, yang sudah memuat wajah; detail wajah dibagi bergilir urut sebutan.`
        : `${total - max} detail wajah tidak dikirim. Tiap aset tetap mengirim gambar utamanya; detail wajah dibagi bergilir antar karakter.`,
      'Generate tetap jalan, tidak ada yang perlu diubah.',
    ],
  };
}

/** Lampiran rencana yang berasal dari aset: tanpa pola tata letak lembar Codex (`layout`, kontrak-aset.md 10.10). */
export const assetInputCount = (inputs) => inputs.filter((input) => !input.layout).length;

/**
 * Kalimat ringkas acuan di dialog Generate. `inputCount`: gambar aset yang benar-benar dikirim (gambar utama atau
 * setelan ditambah detail wajah, assetInputCount), bisa lebih banyak dari jumlah aset acuan. null bila tidak ada acuan.
 */
export function referenceSummary(references, inputCount) {
  if (!references.length) return null;
  const names = references.map((ref) => ref.name).join(', ');
  return inputCount > references.length
    ? `${inputCount} gambar acuan dari ${references.length} aset ikut dikirim: ${names}.`
    : `${references.length} gambar acuan ikut dikirim: ${names}.`;
}

/**
 * Pesan saat tidak ada panel yang bisa dikirim. Hanya baris "Dilewati" yang menahan; catatan dan keterangan acuan
 * cuma informasi, jadi pesan menunjuk penyebabnya langsung bila hanya satu.
 */
export function blockedText(items) {
  const problems = [...new Set(items.flatMap((item) => item.problems))];
  if (problems.length === 1) return `Belum bisa dikirim: ${problems[0]}`;
  return 'Tidak ada panel yang siap dikirim. Perbaiki yang bertanda "Dilewati" di atas; catatan lain hanya informasi.';
}

const TEXT_ONLY = 'Belum bisa jadi acuan gambar, deskripsinya tetap ikut prompt';

/**
 * Status acuan satu aset di canvas proyek (lima status mockup, kontrak-aset.md 7.2).
 * `mounting`: permintaan Pasang ke canvas sedang berjalan (status klien).
 * tone: 'ready' | 'info' | 'error'. `short` untuk kartu dan daftar, `detail` untuk kotak di detail aset.
 * `action`: 'mount' (Pasang ke canvas) atau 'refresh' (periksa status lagi).
 */
export function refState(asset, { connected, canvasId, mounting = false }) {
  const code = referenceStatus(asset, canvasId);
  if (code === 'style') {
    return { tone: 'info', short: TEXT_ONLY, detail: 'Aset Gaya selalu dikirim sebagai teks di bagian gaya prompt.' };
  }
  if (code === 'no-image') {
    return {
      tone: 'info',
      short: TEXT_ONLY,
      detail: 'Topview hanya memakai aset yang punya gambar utama sebagai acuan. Tambahkan gambar supaya tampilannya konsisten di tiap panel.',
      needsImage: true,
    };
  }
  if (code === 'webp') {
    return {
      tone: 'info',
      short: TEXT_ONLY,
      detail: 'Gambar utamanya WebP, dan Topview hanya menerima JPG atau PNG. Unggah versi JPG atau PNG supaya bisa jadi acuan.',
      needsImage: true,
    };
  }
  if (!connected) {
    return { tone: 'info', short: 'Aset tersimpan di komputer ini tapi belum dikirim ke Topview, jadi belum bisa jadi acuan.', detail: null, needsSetup: true };
  }
  if (!canvasId) {
    return { tone: 'info', short: 'Canvas Topview belum dipilih, jadi belum bisa jadi acuan.', detail: null, needsSetup: true };
  }
  if (mounting) {
    return { tone: 'info', short: 'Memasang ke canvas Topview…', detail: 'Kartu aset dan gambar utamanya sedang dikirim ke canvas proyek ini.' };
  }
  const mapping = asset.topview?.[canvasId];
  if (mapping?.error) {
    return { tone: 'error', short: 'Pemasangan ke canvas Topview gagal', detail: `Pesan dari Topview: ${mapping.error}`, action: 'mount', showLog: true };
  }
  if (code === 'not-mounted') {
    return {
      tone: 'info',
      short: 'Belum terpasang di canvas Topview, belum bisa jadi acuan',
      detail: 'Pasang ke canvas membuat kartu aset di canvas proyek ini dan mengirim gambar utamanya. Tidak memotong kredit menurut keterangan Topview.',
      action: 'mount',
    };
  }
  if (code === 'pending') {
    return {
      tone: 'info',
      short: 'Menunggu indeks Topview, belum bisa jadi acuan',
      detail: 'Gambar sudah terkirim ke canvas Topview dan sedang diindeks. Sampai selesai, panel yang memakai aset ini hanya bisa dikirim tanpa acuan.',
      action: 'refresh',
    };
  }
  if (code === 'no-faces') {
    return {
      tone: 'info',
      short: 'Detail wajah baru belum dikirim ke canvas Topview',
      detail: 'Pasang lagi supaya detail wajah yang baru ikut terkirim. Sampai itu, panel yang memakai aset ini hanya bisa dikirim tanpa acuan.',
      action: 'mount',
    };
  }
  if (code === 'no-primary') {
    return {
      tone: 'info',
      short: 'Gambar utama belum dikirim ke kartu Topview',
      detail: 'Gambar utama aset ini berganti sejak terakhir dipasang. Pasang lagi supaya Topview memakai gambar yang sama.',
      action: 'mount',
    };
  }
  const faces = faceImagesOf(asset).length;
  return {
    tone: 'ready',
    short: 'Siap jadi gambar acuan',
    detail: faces
      ? `Saat panel yang memakai ${asset.name} di-generate, gambar utama dan ${faces} detail wajah ikut dikirim ke Topview sebagai acuan (${faces + 1} gambar), dan deskripsinya ikut prompt.`
      : 'Saat panel yang memakai aset ini di-generate, gambar ini ikut dikirim ke Topview sebagai acuan, dan deskripsinya ikut prompt.',
  };
}

const ROLE_SENTENCE = { character: 'Identity reference', environment: 'Environment reference', prop: 'Object reference', custom: 'Reference' };

/**
 * Prompt akhir, salinan server/plan.mjs composePrompt dan assetCharCount (kontrak-aset.md 4 dan 8.2).
 * `mentions`: id aset -> shortCode untuk aset yang dikirim sebagai acuan. Dialog Generate tetap memakai prompt
 * dari server; ini hanya pratinjau di panel. `sent` (id aset -> jumlah, dari sentFaces): detail wajah yang ikut setelah batas acuan.
 * `cinema`: kalimat bar sinema sesudah prompt panel; bawaannya dari rasio panel. Pratinjau di panel memakai
 * panelFinalPrompt, yang memberi kalimat dari rasio yang diminta ke model, atau '' untuk lembar.
 */
export function finalPrompt(project, scene, panel, mentions = null, sent = null, key = '', cinema = cinemaSentence(cinemaBand(project.settings, panel.aspectRatio || project.settings.aspectRatio))) {
  const outfits = panelOutfits(project, panel);
  const texts = (withOutfits) => {
    const subject = [];
    const styleAssets = [];
    const inline = new Set(parseMentions(panel.prompt));
    const picked = [];
    for (const id of panel.assetIds || []) {
      const asset = (project.assets || []).find((item) => item.id === id);
      if (!asset) continue;
      picked.push(asset);
      const text = asset.description.trim();
      const body = bodyText(asset);
      const code = asset.kind !== 'style' ? mentions?.get(id) : undefined;
      const outfit = withOutfits ? outfits.get(id)?.outfit : null;
      if (code) {
        const faces = sent?.get(id) ?? faceImagesOf(asset).length;
        const faceText = faces ? ` Face close-up references for ${asset.name}: ${faces} image${faces > 1 ? 's' : ''}.` : '';
        const who = inline.has(id) ? asset.name : `<<@${code}>>`;
        const role = outfit ? 'Identity and wardrobe reference' : ROLE_SENTENCE[asset.kind];
        subject.push(`${role} ${who}${text ? `: ${text}` : '.'}${outfit ? ` ${wardrobeText(outfit)}` : ''}${faceText}${body ? ` ${body}` : ''}`);
      } else if (outfit) subject.push([text, wardrobeText(outfit), body].filter(Boolean).join(' '));
      else if (text || body) (asset.kind === 'style' ? styleAssets : subject).push([text, body].filter(Boolean).join(' '));
    }
    const order = heightOrderText(picked);
    if (order) subject.push(order);
    return { subject, styleAssets };
  };
  const chars = ({ subject, styleAssets }) => [...subject, ...styleAssets].reduce((sum, text) => sum + text.length + 2, 0);
  const { subject, styleAssets } = texts(true);
  const style = (scene.styleOverride || '').trim() || (project.settings.stylePrompt || '').trim();
  // `key`: daftar acuan panel Codex (codexMentions), paling depan seperti planCodexPanel.
  const faceLock = faceLockText(project, panel, mentions);
  const prompt = [key, renderMentions(project, panel.prompt.trim(), mentions), cinema, ...subject, style, ...styleAssets, faceLock].filter(Boolean).join('\n\n');
  const assetChars = chars({ subject, styleAssets });
  // Bagian dari deskripsi setelan, disebut terpisah di pesan batas (salinan validatePrompt server).
  const outfitChars = outfits.size ? assetChars - chars(texts(false)) : 0;
  return { prompt, assetChars, outfitChars, cinema, faceLock };
}

// Kunci struktur wajah, salinan faceLockOn, FACE_LOCK_TEXT, faceLockText, dan faceLockCharsText di server/plan.mjs.
export const faceLockOn = (settings) => settings.faceLock ?? true;

export const FACE_LOCK_TEXT =
  'Face lock, overriding any camera, pose, light or alternate-take direction: every referenced character keeps the exact face structure of their reference images. Do not change skull or jaw shape, eyes, nose, lips, brows, ears, hairline, proportions, skin tone or age. The face matches the references from every angle; the left and right profiles of a 3-in-1 face sheet, when given, set the side view. Expressions may change, face structure may not.';

export function faceLockText(project, panel, mentions) {
  if (!faceLockOn(project.settings) || !mentions?.size) return '';
  const referenced = (panel.assetIds || []).some((id) => mentions.has(id) && (project.assets || []).find((item) => item.id === id)?.kind === 'character');
  return referenced ? FACE_LOCK_TEXT : '';
}

export const faceLockCharsText = (text) => `Aturan kunci wajah menyumbang ${text.length + 2} karakter; sakelarnya ada di Pengaturan.`;

/**
 * Pesan prompt akhir (hasil finalPrompt atau panelFinalPrompt) yang lewat batas Topview, salinan validatePrompt server
 * ditambah kalimat bar sinema seperti planPanel. Tanpa teks aset (panel tanpa aset) pesannya tidak menyebut aset, sama
 * dengan server. `sheet`: pesan lembar storyboard dari planPanel.
 */
export function promptLimitText({ prompt, assetChars, outfitChars, cinema, faceLock = '', sheet = false }) {
  const head = `Prompt ${sheet ? 'lembar storyboard' : 'akhir'} ${prompt.length} karakter, batas Topview ${FINAL_PROMPT_MAX}.`;
  const text = sheet
    ? `${head} Pendekkan Prompt visual panel-panel scene ini, kurangi aset, atau matikan centang lembar storyboard.`
    : outfitChars
    ? `${head} Deskripsi aset menyumbang ${assetChars - outfitChars} karakter, deskripsi setelan ${outfitChars}. Pendekkan prompt panel, gaya visual, deskripsi aset atau setelan, atau kurangi aset di panel ini.`
    : assetChars
    ? `${head} Deskripsi aset menyumbang ${assetChars} karakter. Pendekkan prompt panel, gaya visual, atau deskripsi aset, atau kurangi aset di panel ini.`
    : `${head} Pendekkan prompt panel atau gaya visual.`;
  return [text, cinema && cinemaCharsText(cinema), faceLock && faceLockCharsText(faceLock)].filter(Boolean).join(' ');
}

// ---------- Lembar storyboard (docs/kontrak-aset.md bagian 10, kontrak-sub-adegan.md bagian 3) ----------
// Salinan sheetGrid, sheetLayout, sheetPanel, dan panel semu sheetOf di server/plan.mjs, untuk "Prompt akhir" panel
// bercentang lembar. Kesamaannya dengan server diuji di test/bar-sinema.test.mjs.

const SHEET_GRID = { 2: [2, 1], 3: [3, 1], 4: [2, 2], 5: [3, 2], 6: [3, 2], 7: [3, 3], 8: [3, 3], 9: [3, 3] };

export const sheetGrid = (count) => {
  const [columns, rows] = SHEET_GRID[count] || [1, 1];
  return { columns, rows };
};

const SHEET_FIT_MAX = 1.2;

/** Salinan sheetLayout server: grid dan kanvas lembar Codex dipilih bersama. */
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

const oneLine = (text) => text.trim().replace(/\s+/g, ' ');

/** Salinan sheetPanel server: prompt grid (sebutan @ tetap token) dan gabungan aset frame. */
export function sheetPanel(frames, grid, frameRatio = null, cinema = '') {
  const value = ratioValue(frameRatio);
  const shape = value && `${value > 1 ? 'landscape' : value < 1 ? 'portrait' : 'square'} ${frameRatio}`;
  const head = [
    `One storyboard sheet image: a grid of ${frames.length} numbered frames, ${grid.columns} columns by ${grid.rows} rows, read left to right and top to bottom.`,
    shape
      ? `Every frame is a separate shot of the same scene and one ${shape} picture; all frames are the same size. White gutters separate the frames: where a grid cell is not ${frameRatio}, the frame keeps its ${frameRatio} shape and the rest of the cell stays white.`
      : 'Every frame is a separate shot of the same scene; all frames are the same size and shape, separated by white gutters.',
    cinema,
    'Each frame has its frame number small in its top-left corner. Keep the same characters, wardrobe, and visual style in every frame.',
    'Every referenced character keeps exactly the face of their reference images in every frame, also in side views and small or blurred figures. Do not add extra people who look like a referenced character; a person without a reference image must look clearly different from every referenced character.',
    'No captions, titles, or any other text besides the frame numbers. No watermark.',
  ].filter(Boolean).join(' ');
  const lines = frames.map((panel, index) => `Frame ${index + 1}${panel.title.trim() ? ` (${oneLine(panel.title)})` : ''}: ${oneLine(panel.prompt)}`);
  return {
    prompt: [head, ...lines].join('\n'),
    assetIds: [...new Set(frames.flatMap((panel) => panel.assetIds || []))],
  };
}

/** Panel semu `sheetOf(...).panel` server, atau null bila centang lembar panel ini mati. Frame dari sheetSource (pohon.js). */
export function sheetPanelOf(scene, panel, { frameRatio = null, canvases = null, cinema = '' } = {}) {
  if (!panel.storyboardSheet) return null;
  const { frames } = sheetSource(scene.panels, panel);
  const grid = canvases ? sheetLayout(frames.length, frameRatio, canvases) : sheetGrid(frames.length);
  return { ...panel, ...sheetPanel(frames, grid, frameRatio, cinema) };
}

/**
 * Rasio yang diminta ke model Topview, salinan bagian rasio resolveParameters di server/plan.mjs: rasio panel yang tidak
 * ada di model diganti default model itu bila ada. `task`: `tasks[taskType]` entri GET models, atau null.
 */
export function requestedRatio(task, ratio) {
  const options = task?.enums?.aspectRatio;
  return options && !options.includes(ratio) && options.includes(task.defaults?.aspectRatio) ? task.defaults.aspectRatio : ratio;
}

/**
 * Prompt yang dikirim untuk panel ini, urutannya sama dengan planPanel (Topview) dan planCodexPanel (Codex): panel
 * bercentang lembar storyboard mengirim prompt grid dari panel semunya, dengan acuan gabungan frame-nya. `model`: entri
 * GET models untuk model panel atau proyek, atau null. Hasil finalPrompt ditambah `sheet`; `cinema` kalimat bar yang
 * terkirim (versi lembar untuk lembar), untuk pesan batas.
 */
export function panelFinalPrompt(project, scene, own, model) {
  const codex = own.model === CODEX_MODEL;
  const frameRatio = own.aspectRatio || project.settings.aspectRatio;
  const sheetCinema = cinemaSentence(cinemaBand(project.settings, frameRatio), true);
  const sheet = sheetPanelOf(scene, own, { frameRatio, canvases: codex ? CODEX_CANVASES : null, cinema: sheetCinema });
  const panel = sheet || own;
  const refs = codex ? codexMentions(project, panel, Boolean(sheet) && Boolean(ratioValue(frameRatio))) : null;
  const mentions = refs ? refs.mentions : panelMentions(project, panel, model);
  const faces = refs ? refs.faces : sentFaces(project, mentions, referenceMax(model), panel.prompt);
  // Panel tunggal Topview: pita dari rasio yang benar-benar diminta ke model, task mengikuti ada tidaknya acuan.
  const ratio = codex ? frameRatio : requestedRatio(model?.tasks?.[mentions.size ? 'image_edit' : 'text_to_image'], frameRatio);
  const cinema = sheet ? sheetCinema : cinemaSentence(cinemaBand(project.settings, ratio));
  return { ...finalPrompt(project, scene, panel, mentions, faces, refs?.key, sheet ? '' : cinema), cinema, sheet: Boolean(sheet) };
}

function wardrobeText(outfit) {
  const text = outfit.description.trim();
  return `Wardrobe "${outfit.name}"${text ? `: ${text}` : '.'}`;
}

/**
 * Acuan yang akan dikirim untuk panel, sama dengan planPanel di server: aset `ready`, dan hanya bila model
 * panel (atau proyek) punya role reference_image di task image_edit. `model` = entri GET models atau null.
 */
export function panelMentions(project, panel, model) {
  const mentions = new Map();
  const canRefer = Boolean(model?.tasks?.image_edit?.roles?.some((role) => role.role === 'reference_image'));
  if (!canRefer) return mentions;
  const canvasId = project.settings.canvasId;
  const outfits = panelOutfits(project, panel);
  for (const id of panel.assetIds || []) {
    const asset = (project.assets || []).find((item) => item.id === id);
    if (!asset) continue;
    // Karakter bersetelan memakai kartu setelan di canvas (kontrak-busana.md bagian 4), salinan sortAssets server.
    const worn = outfits.get(id)?.outfit;
    const status = worn ? outfitStatus(asset, worn, canvasId) : referenceStatus(asset, canvasId);
    if (status === 'ready') mentions.set(id, (worn || asset).topview[canvasId].shortCode);
  }
  return mentions;
}

/** Status acuan Topview satu aset panel: setelan yang dipakai bila Karakter bersetelan, selain itu aset (salinan server). */
export function panelRefStatus(project, panel, asset) {
  const worn = panelOutfits(project, panel).get(asset.id)?.outfit;
  return worn ? outfitStatus(asset, worn, project.settings.canvasId) : referenceStatus(asset, project.settings.canvasId);
}

/** Panel yang memakai aset, urut scene. */
export function assetUsers(scenes, assetId) {
  const out = [];
  scenes.forEach((scene, sceneIndex) => {
    for (const panel of scene.panels) {
      if ((panel.assetIds || []).includes(assetId)) out.push({ scene, panel, sceneIndex });
    }
  });
  return out;
}

/** Klip yang Prompt gerak atau Prompt adegannya menyebut aset ini, urut scene; sebutannya jadi nama biasa bila aset dihapus. */
export function clipUsers(scenes, assetId) {
  const token = `@{${assetId}`;
  return scenes.flatMap((scene, sceneIndex) =>
    (scene.clips || []).flatMap((clip, clipIndex) => (`${clip.prompt || ''}${clip.scenePrompt || ''}`.includes(token) ? [{ scene, clip, sceneIndex, clipIndex }] : [])),
  );
}

/** Panel yang menyebut setelan ini secara khusus (`@Afris · Glam hitam`), urut scene. */
export function outfitUsers(scenes, asset, outfit) {
  const token = `@{${asset.id}/${outfit.id}}`;
  return assetUsers(scenes, asset.id).filter(({ panel }) => (panel.prompt || '').includes(token));
}

/** Panel yang ikut setelan utama: memakai aset ini tanpa setelan khusus (salinan server panelsFollowingMain). */
export function mainFollowers(scenes, asset) {
  return assetUsers(scenes, asset.id).filter(({ panel }) => !(panel.prompt || '').includes(`@{${asset.id}/`));
}

/** Galat berkas sebelum dikirim; server tetap memeriksa byte awal. null bila boleh dikirim. */
export function uploadProblem(file) {
  // Berkas tanpa tipe dikirim saja: server yang memutuskan dari isinya.
  if (file.type && !UPLOAD_TYPES.includes(file.type)) return 'type';
  if (file.size > UPLOAD_MAX_BYTES) return 'size';
  if (!file.size) return 'empty';
  return null;
}
