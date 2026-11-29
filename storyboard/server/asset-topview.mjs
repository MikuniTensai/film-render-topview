// B1: memasang aset NiteMovie ke kartu aset di canvas Topview proyek
// (docs/kontrak-aset.md bagian 7). Semua tulis ke canvas hanya dari rute yang
// dipanggil tombol; tidak ada yang berjalan di latar belakang, dan tidak ada
// node yang dihapus (KA2).
import fsp from 'node:fs/promises';
import path from 'node:path';
import { assetsDir } from './config.mjs';
import { log } from './bus.mjs';
import * as store from './store.mjs';
import * as topview from './topview.mjs';
import { ASSET_CARD_RESERVE, ASSET_ROW, findFreeSlot } from './plan.mjs';

// Prop di NiteMovie = object di API Topview.
export const TOPVIEW_KIND = { style: 'style', character: 'character', prop: 'object', environment: 'environment', custom: 'custom' };
const UPLOADABLE = ['image/png', 'image/jpeg'];
// Slot gambar 16:9 di dalam kartu aset, koordinat relatif terhadap kartu (dokumen plugin, Tier C).
const CARD_SLOT = { x: 12, y: 80 };

const busy = new Set();

/** Nama sebutan untuk `@` di Topview: nama aset tanpa spasi dan tanda baca, 1 sampai 120 karakter. */
export function mentionName(name) {
  const cleaned = name.trim().replace(/\s+/g, '_').replace(/[^\p{L}\p{N}_-]/gu, '');
  return cleaned.slice(0, 120) || 'aset';
}

function requireCanvas(project) {
  const { canvasId } = project.settings;
  if (!canvasId) throw new store.InputError('Canvas tujuan belum dipilih. Pilih atau buat canvas di tab Pengaturan.');
  return canvasId;
}

const activeImage = (owner) => owner.images.find((image) => image.id === owner.activeImageId) || null;

/**
 * Kartu di canvas untuk aset atau setelan (kontrak-busana.md bagian 5): teks kartu, gambar slotnya, dan tempat
 * pemetaannya disimpan. Setelan = kartu Karakter sendiri, supaya `<<@kode>>` menunjuk setelan yang tepat.
 */
function assetCard(projectId, asset, canvasId) {
  return {
    kind: asset.kind,
    title: asset.name,
    description: asset.description,
    mentionName: mentionName(asset.name),
    image: activeImage(asset),
    save: (patch) => store.setAssetTopview(projectId, asset.id, canvasId, patch),
  };
}

function outfitCard(projectId, asset, outfit, canvasId) {
  return {
    kind: 'character',
    title: `${asset.name} · ${outfit.name}`,
    description: [asset.description, outfit.description].map((text) => text.trim()).filter(Boolean).join('\n\n'),
    mentionName: mentionName(`${asset.name}_${outfit.name}`),
    image: activeImage(outfit),
    save: (patch) => store.setOutfitTopview(projectId, asset.id, outfit.id, canvasId, patch),
  };
}

function needsPrimary(card, mapping) {
  const { image } = card;
  return card.kind !== 'style' && image && UPLOADABLE.includes(image.mime) && mapping.primaryImageId !== image.id;
}

async function createCard(card, canvasId) {
  const boxes = await topview.getCanvasNodeBoxes(canvasId);
  const slot = findFreeSlot(boxes, ASSET_ROW, ASSET_CARD_RESERVE);
  const created = await topview.createAssetNode({
    canvasId,
    assetKind: TOPVIEW_KIND[card.kind],
    title: card.title,
    description: card.description,
    mentionName: card.mentionName,
    ...slot,
  });
  // Disimpan segera: kalau langkah berikutnya gagal, coba lagi tidak membuat kartu kedua.
  const mapping = {
    nodeId: created.nodeId,
    shortCode: created.shortCode,
    mentionToken: created.mentionToken,
    consistencyStatus: created.consistencyStatus,
    x: created.x ?? slot.x,
    y: created.y ?? slot.y,
    width: created.width,
    height: created.height,
    primaryImageId: null,
    mediaNodeId: null,
    pendingMedia: null,
    textStale: false,
    error: null,
  };
  card.save(mapping);
  return mapping;
}

/**
 * Gambar utama aset ke kartu: prepare, PUT, media node, lekatkan ke kartu, lalu
 * `primaryReferenceIds`/`coverReferenceId`. Urutan dari deskripsi tool
 * `update_topview_canvas_asset_node` ("Attach media children first with set_topview_canvas_node_parent").
 */
async function sendPrimary(projectId, card, canvasId, mapping) {
  const { image } = card;
  let mediaNodeId = mapping.pendingMedia?.imageId === image.id ? mapping.pendingMedia.nodeId : null;
  if (!mediaNodeId) {
    const bytes = await fsp.readFile(path.join(assetsDir(projectId), image.file));
    const objectKey = await topview.uploadImage({ canvasId, fileName: image.file, bytes, mime: image.mime });
    const media = await topview.createMediaNode({
      canvasId,
      url: objectKey,
      mimeType: image.mime,
      title: card.title,
      x: (mapping.x ?? 0) + CARD_SLOT.x,
      y: (mapping.y ?? 0) + CARD_SLOT.y,
    });
    mediaNodeId = media.nodeId;
    // Media node sudah ada di canvas: coba lagi setelah ini memakai node yang sama, tidak mengunggah ulang.
    card.save({ pendingMedia: { imageId: image.id, nodeId: mediaNodeId } });
  }
  await topview.setNodeParent({ canvasId, nodeId: mediaNodeId, parentId: mapping.nodeId, ...CARD_SLOT });
  await topview.updateAssetNode({
    canvasId,
    nodeId: mapping.nodeId,
    patch: { primaryReferenceIds: [mediaNodeId], coverReferenceId: mediaNodeId },
  });
  const patch = { primaryImageId: image.id, mediaNodeId, pendingMedia: null };
  card.save(patch);
  return { ...mapping, ...patch };
}

/**
 * Detail wajah Character yang belum ada di canvas ini: unggah, lalu media node
 * sendiri di baris aset (tidak dilekatkan ke kartu: kartu aset punya satu slot
 * gambar). Pemetaan disimpan per gambar, jadi coba lagi melanjutkan dari yang belum.
 * needs-verification: bentuk kirim ini dijelaskan di plan.mjs `referenceInputs`.
 */
async function sendFaces(projectId, asset, canvasId, mapping) {
  const missing = asset.faceImages.filter((face) => !mapping.faceNodes?.[face.id]);
  if (!missing.length) return mapping;
  const boxes = await topview.getCanvasNodeBoxes(canvasId);
  let faceNodes = { ...mapping.faceNodes };
  // shortCode node wajah ikut disimpan: klip video_edit memakai wajah aset sebagai acuan bermention (kontrak-video.md 14).
  let faceCodes = { ...mapping.faceCodes };
  for (const face of missing) {
    const bytes = await fsp.readFile(path.join(assetsDir(projectId), face.file));
    const objectKey = await topview.uploadImage({ canvasId, fileName: face.file, bytes, mime: face.mime });
    const slot = findFreeSlot(boxes, ASSET_ROW, ASSET_CARD_RESERVE);
    const number = asset.faceImages.indexOf(face) + 1;
    const media = await topview.createMediaNode({ canvasId, url: objectKey, mimeType: face.mime, title: `${asset.name}, detail wajah ${number}`, ...slot });
    boxes.push({ ...slot, ...ASSET_CARD_RESERVE });
    faceNodes = { ...faceNodes, [face.id]: media.nodeId };
    if (media.shortCode) faceCodes = { ...faceCodes, [media.nodeId]: media.shortCode };
    store.setAssetTopview(projectId, asset.id, canvasId, { faceNodes, faceCodes });
  }
  return { ...mapping, faceNodes, faceCodes };
}

/**
 * Gambar wajah aset untuk klip `video_edit` yang shortCode-nya belum diketahui (`targets`: `{ assetId, faceId }` dari
 * planClip, sumber `face_upload`): diunggah dari berkas lokal ke canvas proyek (tanpa kredit), lalu nodeId dan shortCode
 * dicatat di `faceNodes`/`faceCodes`, jadi kiriman berikutnya tidak mengunggah ulang. Dipanggil hanya saat klip dikirim.
 * Unggahan yang sudah berhasil tetap tersimpan bila unggahan berikutnya gagal. Hasil: Map nodeId -> identitas.
 */
export async function placeFaceRefs(project, targets) {
  const canvasId = project.settings.canvasId;
  const created = new Map();
  const done = new Set();
  let boxes = null;
  for (const { assetId, faceId } of targets) {
    if (done.has(faceId)) continue;
    done.add(faceId);
    const asset = project.assets.find((item) => item.id === assetId);
    const face = asset?.faceImages.find((item) => item.id === faceId);
    if (!face) continue;
    try {
      boxes ??= await topview.getCanvasNodeBoxes(canvasId);
      const bytes = await fsp.readFile(path.join(assetsDir(project.id), face.file));
      const objectKey = await topview.uploadImage({ canvasId, fileName: face.file, bytes, mime: face.mime });
      const slot = findFreeSlot(boxes, ASSET_ROW, ASSET_CARD_RESERVE);
      const number = asset.faceImages.indexOf(face) + 1;
      const media = await topview.createMediaNode({ canvasId, url: objectKey, mimeType: face.mime, title: `${asset.name}, detail wajah ${number}`, ...slot });
      boxes.push({ ...slot, ...ASSET_CARD_RESERVE });
      const mapping = asset.topview?.[canvasId] || {};
      store.setAssetTopview(project.id, asset.id, canvasId, {
        faceNodes: { ...mapping.faceNodes, [face.id]: media.nodeId },
        // null = Topview tidak memberi shortCode untuk node ini; planClip lalu mengirimnya tanpa mention, tidak mengunggah
        // ulang (BUG-W1 Vinka 29 Nov 2026).
        faceCodes: { ...mapping.faceCodes, [media.nodeId]: media.shortCode || null },
      });
      created.set(media.nodeId, media);
      log('info', `Wajah aset ${asset.name} diunggah ke canvas sebagai acuan wajah klip (tanpa kredit).`, { projectId: project.id });
    } catch (err) {
      const saved = created.size ? ` ${created.size} wajah lain sudah terunggah dan tersimpan, jadi tidak diunggah ulang.` : '';
      throw new topview.TopviewError(
        `Wajah aset ${asset.name} gagal diunggah ke canvas Topview: ${err.message}. Belum ada klip yang dikirim dan tidak ada kredit terpakai.${saved}`,
        { code: err.code, status: err.status || 502 },
      );
    }
  }
  return created;
}

function textPatch(card) {
  return { title: card.title, description: card.description, mentionName: card.mentionName };
}

/** Membaca shortCode dan status proyeksi kartu aset dan kartu setelannya yang belum `projected`. Hanya baca, gratis. */
export async function refreshProjection(projectId, assetIds, canvasId) {
  const project = store.getProject(projectId);
  const waiting = [];
  for (const asset of project.assets.filter((item) => assetIds.includes(item.id))) {
    for (const owner of [asset, ...asset.outfits]) {
      const mapping = owner.topview?.[canvasId];
      if (!mapping?.nodeId || (mapping.consistencyStatus === 'projected' && mapping.shortCode)) continue;
      const save = owner === asset
        ? (patch) => store.setAssetTopview(projectId, asset.id, canvasId, patch)
        : (patch) => store.setOutfitTopview(projectId, asset.id, owner.id, canvasId, patch);
      waiting.push({ nodeId: mapping.nodeId, save });
    }
  }
  if (!waiting.length) return;
  const identities = await topview.getNodeIdentities(canvasId, waiting.map((item) => item.nodeId));
  for (const { nodeId, save } of waiting) {
    const found = identities.get(nodeId);
    if (!found) continue;
    const patch = {};
    for (const key of ['shortCode', 'mentionToken', 'consistencyStatus']) if (found[key]) patch[key] = found[key];
    if (Object.keys(patch).length) save(patch);
  }
}

/** Kartu satu setelan bergambar: dibuat bila belum ada, teks yang tertinggal diperbarui, gambar aktif dikirim bila berubah. */
async function placeOutfit(projectId, assetId, outfitId, canvasId) {
  const fresh = () => {
    const { asset, outfit } = store.findOutfit(projectId, assetId, outfitId);
    return { outfit, card: outfitCard(projectId, asset, outfit, canvasId) };
  };
  let { outfit, card } = fresh();
  let mapping = outfit.topview[canvasId];
  if (!mapping?.nodeId) mapping = await createCard(card, canvasId);
  else if (mapping.textStale) {
    await topview.updateAssetNode({ canvasId, nodeId: mapping.nodeId, patch: textPatch(card) });
    card.save({ textStale: false });
  }
  ({ card } = fresh());
  if (needsPrimary(card, mapping)) await sendPrimary(projectId, card, canvasId, mapping);
}

/**
 * "Pasang ke canvas": membuat kartu bila belum ada di canvas proyek, memperbarui
 * teks kartu yang tertinggal, mengirim gambar utama bila berubah, lalu membaca
 * status proyeksi. Pemasangan ulang ke canvas yang sama tidak membuat kartu baru.
 */
export async function mountAsset(projectId, assetId) {
  const { project } = store.findAsset(projectId, assetId);
  if (!topview.isConnected()) throw new topview.NotConnectedError();
  const canvasId = requireCanvas(project);
  const key = `${projectId}/${assetId}`;
  if (busy.has(key)) throw new store.ConflictError('busy', 'Aset ini sedang dipasang ke canvas.');
  busy.add(key);
  try {
    let { asset } = store.findAsset(projectId, assetId);
    let mapping = asset.topview[canvasId];
    if (!mapping?.nodeId) mapping = await createCard(assetCard(projectId, asset, canvasId), canvasId);
    else if (mapping.textStale) {
      await topview.updateAssetNode({ canvasId, nodeId: mapping.nodeId, patch: textPatch(assetCard(projectId, asset, canvasId)) });
      store.setAssetTopview(projectId, assetId, canvasId, { textStale: false });
    }
    ({ asset } = store.findAsset(projectId, assetId));
    const card = assetCard(projectId, asset, canvasId);
    if (needsPrimary(card, mapping)) mapping = await sendPrimary(projectId, card, canvasId, mapping);
    if (asset.kind === 'character') {
      ({ asset } = store.findAsset(projectId, assetId));
      mapping = await sendFaces(projectId, asset, canvasId, mapping);
      // Perluasan v8: setelan bergambar ikut dipasang sebagai kartunya sendiri.
      for (const outfit of asset.outfits.filter((item) => item.activeImageId)) await placeOutfit(projectId, assetId, outfit.id, canvasId);
    }
    await refreshProjection(projectId, [assetId], canvasId);
    log('info', `Aset "${asset.name}" terpasang di canvas.`, { projectId });
    return store.setAssetTopview(projectId, assetId, canvasId, { error: null });
  } catch (err) {
    try {
      store.setAssetTopview(projectId, assetId, canvasId, { error: err.message });
    } catch {
      // aset dihapus selama dipasang: tidak ada pemetaan untuk ditandai
    }
    log('error', `Gagal memasang aset ke canvas: ${err.message}`, { projectId });
    throw err;
  } finally {
    busy.delete(key);
  }
}

/**
 * "Pasang ke canvas" untuk satu setelan (kontrak-busana.md bagian 5): kartu Karakter setelan, gambar aktifnya, dan
 * detail wajah aset yang belum ada di canvas. Pasang ulang memakai kartu yang sama; tidak ada node yang dihapus.
 */
export async function mountOutfit(projectId, assetId, outfitId) {
  const { project, asset, outfit } = store.findOutfit(projectId, assetId, outfitId);
  if (!topview.isConnected()) throw new topview.NotConnectedError();
  const canvasId = requireCanvas(project);
  if (!outfit.activeImageId) throw new store.InputError(`Setelan "${outfit.name}" belum punya gambar. Buat atau unggah gambarnya dulu.`);
  const key = `${projectId}/${outfitId}`;
  if (busy.has(key)) throw new store.ConflictError('busy', 'Setelan ini sedang dipasang ke canvas.');
  busy.add(key);
  try {
    await placeOutfit(projectId, assetId, outfitId, canvasId);
    const current = store.findAsset(projectId, assetId).asset;
    await sendFaces(projectId, current, canvasId, current.topview[canvasId] ?? {});
    await refreshProjection(projectId, [assetId], canvasId);
    log('info', `Setelan "${outfit.name}" milik ${asset.name} terpasang di canvas.`, { projectId });
    return store.setOutfitTopview(projectId, assetId, outfitId, canvasId, { error: null });
  } catch (err) {
    try {
      store.setOutfitTopview(projectId, assetId, outfitId, canvasId, { error: err.message });
    } catch {
      // setelan dihapus selama dipasang: tidak ada pemetaan untuk ditandai
    }
    log('error', `Gagal memasang setelan ke canvas: ${err.message}`, { projectId });
    throw err;
  } finally {
    busy.delete(key);
  }
}

/**
 * Nama atau deskripsi aset berubah: kartu di canvas proyek diperbarui; kartu di
 * canvas lain ditandai `textStale` dan diperbarui saat dipasang lagi. Gagal tidak
 * membatalkan simpanan lokal: pemetaan mendapat `textStale` dan `error`.
 */
export async function syncAssetText(projectId, assetId) {
  const { project, asset } = store.findAsset(projectId, assetId);
  const current = project.settings.canvasId;
  // Judul dan deskripsi kartu setelan memuat teks aset; diperbarui saat setelan dipasang lagi.
  for (const outfit of asset.outfits) {
    for (const [canvasId, mapping] of Object.entries(outfit.topview)) {
      if (mapping.nodeId) store.setOutfitTopview(projectId, assetId, outfit.id, canvasId, { textStale: true });
    }
  }
  for (const [canvasId, mapping] of Object.entries(asset.topview)) {
    if (!mapping.nodeId) continue;
    if (canvasId !== current || !topview.isConnected()) {
      store.setAssetTopview(projectId, assetId, canvasId, { textStale: true });
      continue;
    }
    try {
      await topview.updateAssetNode({ canvasId, nodeId: mapping.nodeId, patch: textPatch(assetCard(projectId, asset, canvasId)) });
      store.setAssetTopview(projectId, assetId, canvasId, { textStale: false, error: null });
    } catch (err) {
      store.setAssetTopview(projectId, assetId, canvasId, { textStale: true, error: `Teks kartu di Topview belum diperbarui: ${err.message}` });
    }
  }
  return store.findAsset(projectId, assetId).asset;
}
