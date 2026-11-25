// Tanpa impor browser supaya bisa diuji dengan node --test.
import { MENTION_PATTERN, outfitMentions, parseMentions } from './mention.js';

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

/**
 * Lampiran Codex untuk panel, salinan server/codex-image.mjs attachmentsFor tanpa cek berkas (klien tidak bisa
 * membacanya): token `image<n>` per aset bergambar, setelan menggantikan gambar utama, detail wajah dipangkas ke 5.
 * `blocked`: Karakter yang setelannya belum bergambar (server menahan Generate).
 */
export function codexMentions(project, panel) {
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
  let count = 0;
  for (const asset of candidates) {
    mentions.set(asset.id, `image${count + 1}`);
    count += 1 + sent.get(asset.id);
  }
  return { mentions, faces: sent, blocked };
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
 * Peringatan saat acuan panel melebihi batas model (permintaan Ay 25 Nov 2026), dipakai panel Scene dan dialog
 * Generate. `total`: semua gambar utama dan detail wajah aset acuan; `assets`: jumlah gambar utamanya. null bila
 * semuanya muat. `blocked`: gambar utama saja sudah lewat batas, jadi server menolak Generate.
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
    title,
    lines: [
      outfits
        ? `${total - max} detail wajah tidak dikirim. Tiap karakter tetap mengirim gambar setelannya, yang sudah memuat wajah; detail wajah dibagi bergilir urut sebutan.`
        : `${total - max} detail wajah tidak dikirim. Tiap aset tetap mengirim gambar utamanya; detail wajah dibagi bergilir antar karakter.`,
      'Kurangi detail wajah, atau pilih model dengan batas acuan lebih besar.',
    ],
  };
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
 */
export function finalPrompt(project, scene, panel, mentions = null, sent = null) {
  const outfits = panelOutfits(project, panel);
  const texts = (withOutfits) => {
    const subject = [];
    const styleAssets = [];
    const inline = new Set(parseMentions(panel.prompt));
    for (const id of panel.assetIds || []) {
      const asset = (project.assets || []).find((item) => item.id === id);
      if (!asset) continue;
      const text = asset.description.trim();
      const code = asset.kind !== 'style' ? mentions?.get(id) : undefined;
      const outfit = withOutfits ? outfits.get(id)?.outfit : null;
      if (code) {
        const faces = sent?.get(id) ?? faceImagesOf(asset).length;
        const faceText = faces ? ` Face close-up references for ${asset.name}: ${faces} image${faces > 1 ? 's' : ''}.` : '';
        const who = inline.has(id) ? asset.name : `<<@${code}>>`;
        const role = outfit ? 'Identity and wardrobe reference' : ROLE_SENTENCE[asset.kind];
        subject.push(`${role} ${who}${text ? `: ${text}` : '.'}${outfit ? ` ${wardrobeText(outfit)}` : ''}${faceText}`);
      } else if (outfit) subject.push([text, wardrobeText(outfit)].filter(Boolean).join(' '));
      else if (text) (asset.kind === 'style' ? styleAssets : subject).push(text);
    }
    return { subject, styleAssets };
  };
  const chars = ({ subject, styleAssets }) => [...subject, ...styleAssets].reduce((sum, text) => sum + text.length + 2, 0);
  const { subject, styleAssets } = texts(true);
  const style = (scene.styleOverride || '').trim() || (project.settings.stylePrompt || '').trim();
  const prompt = [renderMentions(project, panel.prompt.trim(), mentions), ...subject, style, ...styleAssets].filter(Boolean).join('\n\n');
  const assetChars = chars({ subject, styleAssets });
  // Bagian dari deskripsi setelan, disebut terpisah di pesan batas (salinan validatePrompt server).
  const outfitChars = outfits.size ? assetChars - chars(texts(false)) : 0;
  return { prompt, assetChars, outfitChars };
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
