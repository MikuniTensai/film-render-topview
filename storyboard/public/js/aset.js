// Tanpa impor browser supaya bisa diuji dengan node --test.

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
  return 'ready';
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
  if (code === 'no-primary') {
    return {
      tone: 'info',
      short: 'Gambar utama belum dikirim ke kartu Topview',
      detail: 'Gambar utama aset ini berganti sejak terakhir dipasang. Pasang lagi supaya Topview memakai gambar yang sama.',
      action: 'mount',
    };
  }
  return {
    tone: 'ready',
    short: 'Siap jadi gambar acuan',
    detail: 'Saat panel yang memakai aset ini di-generate, gambar ini ikut dikirim ke Topview sebagai acuan, dan deskripsinya ikut prompt.',
  };
}

const ROLE_SENTENCE = { character: 'Identity reference', environment: 'Environment reference', prop: 'Object reference', custom: 'Reference' };

/**
 * Prompt akhir, salinan server/plan.mjs composePrompt dan assetCharCount (kontrak-aset.md 4 dan 8.2).
 * `mentions`: id aset -> shortCode untuk aset yang dikirim sebagai acuan. Dialog Generate tetap memakai prompt
 * dari server; ini hanya pratinjau di panel.
 */
export function finalPrompt(project, scene, panel, mentions = null) {
  const subject = [];
  const styleAssets = [];
  for (const id of panel.assetIds || []) {
    const asset = (project.assets || []).find((item) => item.id === id);
    if (!asset) continue;
    const text = asset.description.trim();
    const code = asset.kind !== 'style' ? mentions?.get(id) : undefined;
    if (code) subject.push(`${ROLE_SENTENCE[asset.kind]} <<@${code}>>${text ? `: ${text}` : '.'}`);
    else if (text) (asset.kind === 'style' ? styleAssets : subject).push(text);
  }
  const style = (scene.styleOverride || '').trim() || (project.settings.stylePrompt || '').trim();
  const prompt = [panel.prompt.trim(), ...subject, style, ...styleAssets].filter(Boolean).join('\n\n');
  const assetChars = [...subject, ...styleAssets].reduce((sum, text) => sum + text.length + 2, 0);
  return { prompt, assetChars };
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
  for (const id of panel.assetIds || []) {
    const asset = (project.assets || []).find((item) => item.id === id);
    if (asset && referenceStatus(asset, canvasId) === 'ready') mentions.set(id, asset.topview[canvasId].shortCode);
  }
  return mentions;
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

/** Galat berkas sebelum dikirim; server tetap memeriksa byte awal. null bila boleh dikirim. */
export function uploadProblem(file) {
  // Berkas tanpa tipe dikirim saja: server yang memutuskan dari isinya.
  if (file.type && !UPLOAD_TYPES.includes(file.type)) return 'type';
  if (file.size > UPLOAD_MAX_BYTES) return 'size';
  if (!file.size) return 'empty';
  return null;
}
