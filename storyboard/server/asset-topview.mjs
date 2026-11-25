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

const activeImage = (asset) => asset.images.find((image) => image.id === asset.activeImageId) || null;

function needsPrimary(asset, mapping) {
  const image = activeImage(asset);
  return asset.kind !== 'style' && image && UPLOADABLE.includes(image.mime) && mapping.primaryImageId !== image.id;
}

async function createCard(projectId, asset, canvasId) {
  const boxes = await topview.getCanvasNodeBoxes(canvasId);
  const slot = findFreeSlot(boxes, ASSET_ROW, ASSET_CARD_RESERVE);
  const card = await topview.createAssetNode({
    canvasId,
    assetKind: TOPVIEW_KIND[asset.kind],
    title: asset.name,
    description: asset.description,
    mentionName: mentionName(asset.name),
    ...slot,
  });
  // Disimpan segera: kalau langkah berikutnya gagal, coba lagi tidak membuat kartu kedua.
  const mapping = {
    nodeId: card.nodeId,
    shortCode: card.shortCode,
    mentionToken: card.mentionToken,
    consistencyStatus: card.consistencyStatus,
    x: card.x ?? slot.x,
    y: card.y ?? slot.y,
    width: card.width,
    height: card.height,
    primaryImageId: null,
    mediaNodeId: null,
    pendingMedia: null,
    textStale: false,
    error: null,
  };
  store.setAssetTopview(projectId, asset.id, canvasId, mapping);
  return mapping;
}

/**
 * Gambar utama aset ke kartu: prepare, PUT, media node, lekatkan ke kartu, lalu
 * `primaryReferenceIds`/`coverReferenceId`. Urutan dari deskripsi tool
 * `update_topview_canvas_asset_node` ("Attach media children first with set_topview_canvas_node_parent").
 */
async function sendPrimary(projectId, asset, canvasId, mapping) {
  const image = activeImage(asset);
  let mediaNodeId = mapping.pendingMedia?.imageId === image.id ? mapping.pendingMedia.nodeId : null;
  if (!mediaNodeId) {
    const bytes = await fsp.readFile(path.join(assetsDir(projectId), image.file));
    const objectKey = await topview.uploadImage({ canvasId, fileName: image.file, bytes, mime: image.mime });
    const media = await topview.createMediaNode({
      canvasId,
      url: objectKey,
      mimeType: image.mime,
      title: asset.name,
      x: (mapping.x ?? 0) + CARD_SLOT.x,
      y: (mapping.y ?? 0) + CARD_SLOT.y,
    });
    mediaNodeId = media.nodeId;
    // Media node sudah ada di canvas: coba lagi setelah ini memakai node yang sama, tidak mengunggah ulang.
    store.setAssetTopview(projectId, asset.id, canvasId, { pendingMedia: { imageId: image.id, nodeId: mediaNodeId } });
  }
  await topview.setNodeParent({ canvasId, nodeId: mediaNodeId, parentId: mapping.nodeId, ...CARD_SLOT });
  await topview.updateAssetNode({
    canvasId,
    nodeId: mapping.nodeId,
    patch: { primaryReferenceIds: [mediaNodeId], coverReferenceId: mediaNodeId },
  });
  const patch = { primaryImageId: image.id, mediaNodeId, pendingMedia: null };
  store.setAssetTopview(projectId, asset.id, canvasId, patch);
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
  for (const face of missing) {
    const bytes = await fsp.readFile(path.join(assetsDir(projectId), face.file));
    const objectKey = await topview.uploadImage({ canvasId, fileName: face.file, bytes, mime: face.mime });
    const slot = findFreeSlot(boxes, ASSET_ROW, ASSET_CARD_RESERVE);
    const number = asset.faceImages.indexOf(face) + 1;
    const media = await topview.createMediaNode({ canvasId, url: objectKey, mimeType: face.mime, title: `${asset.name}, detail wajah ${number}`, ...slot });
    boxes.push({ ...slot, ...ASSET_CARD_RESERVE });
    faceNodes = { ...faceNodes, [face.id]: media.nodeId };
    store.setAssetTopview(projectId, asset.id, canvasId, { faceNodes });
  }
  return { ...mapping, faceNodes };
}

function textPatch(asset) {
  return { title: asset.name, description: asset.description, mentionName: mentionName(asset.name) };
}

/** Membaca shortCode dan status proyeksi kartu yang belum `projected`. Hanya baca, gratis. */
export async function refreshProjection(projectId, assetIds, canvasId) {
  const project = store.getProject(projectId);
  const waiting = project.assets.filter((asset) => {
    const mapping = asset.topview?.[canvasId];
    return assetIds.includes(asset.id) && mapping?.nodeId && (mapping.consistencyStatus !== 'projected' || !mapping.shortCode);
  });
  if (!waiting.length) return;
  const identities = await topview.getNodeIdentities(canvasId, waiting.map((asset) => asset.topview[canvasId].nodeId));
  for (const asset of waiting) {
    const found = identities.get(asset.topview[canvasId].nodeId);
    if (!found) continue;
    const patch = {};
    for (const key of ['shortCode', 'mentionToken', 'consistencyStatus']) if (found[key]) patch[key] = found[key];
    if (Object.keys(patch).length) store.setAssetTopview(projectId, asset.id, canvasId, patch);
  }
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
    if (!mapping?.nodeId) mapping = await createCard(projectId, asset, canvasId);
    else if (mapping.textStale) {
      await topview.updateAssetNode({ canvasId, nodeId: mapping.nodeId, patch: textPatch(asset) });
      store.setAssetTopview(projectId, assetId, canvasId, { textStale: false });
    }
    ({ asset } = store.findAsset(projectId, assetId));
    if (needsPrimary(asset, mapping)) mapping = await sendPrimary(projectId, asset, canvasId, mapping);
    if (asset.kind === 'character') {
      ({ asset } = store.findAsset(projectId, assetId));
      mapping = await sendFaces(projectId, asset, canvasId, mapping);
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
 * Nama atau deskripsi aset berubah: kartu di canvas proyek diperbarui; kartu di
 * canvas lain ditandai `textStale` dan diperbarui saat dipasang lagi. Gagal tidak
 * membatalkan simpanan lokal: pemetaan mendapat `textStale` dan `error`.
 */
export async function syncAssetText(projectId, assetId) {
  const { project, asset } = store.findAsset(projectId, assetId);
  const current = project.settings.canvasId;
  for (const [canvasId, mapping] of Object.entries(asset.topview)) {
    if (!mapping.nodeId) continue;
    if (canvasId !== current || !topview.isConnected()) {
      store.setAssetTopview(projectId, assetId, canvasId, { textStale: true });
      continue;
    }
    try {
      await topview.updateAssetNode({ canvasId, nodeId: mapping.nodeId, patch: textPatch(asset) });
      store.setAssetTopview(projectId, assetId, canvasId, { textStale: false, error: null });
    } catch (err) {
      store.setAssetTopview(projectId, assetId, canvasId, { textStale: true, error: `Teks kartu di Topview belum diperbarui: ${err.message}` });
    }
  }
  return store.findAsset(projectId, assetId).asset;
}
