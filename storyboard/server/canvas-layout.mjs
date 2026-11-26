// KN2: perencana Rapikan canvas (docs/kontrak-kanvas.md bagian 4). Fungsi murni: masukan proyek, buku node, dan
// node dari state canvas; keluaran golongan tiap node, posisi tujuan, unggahan, dan kartu yang diperbarui.
// Tanpa jaringan dan tanpa berkas.
import crypto from 'node:crypto';

// Kisi sama dengan findFreeSlot di plan.mjs (KK4), supaya hasil generate berikutnya jatuh di baris scene yang benar.
export const COLUMN = 512;
export const ROW = 630;
export const GAP = 24;
const CARD_MAX = 480;
const IN_GROUP = 32;
const BETWEEN = 150;
const ARCHIVE_COLUMNS = 8;
const RESERVE_ROWS = 3;
// Ukuran bawaan server hidup (KN1): label teks 360 x 180, gambar tanpa ukuran 480 x 270, kartu Karakter 480 x 688.
export const LABEL_SIZE = { width: 360, height: 180 };
export const LABEL_X = -(LABEL_SIZE.width + 32);
const DEFAULT_SIZE = {
  text: LABEL_SIZE,
  image: { width: 480, height: 270 },
  video: { width: 480, height: 270 },
  asset: { width: 480, height: 688 },
};
const OTHER_SIZE = { width: 480, height: 480 };
// Baris aset dari yang paling dekat ke scene (bawah) ke atas.
const KIND_ORDER = ['character', 'environment', 'prop', 'style', 'custom'];
const UPLOADABLE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };

export const two = (number) => String(number).padStart(2, '0');
export const sceneLabelTitle = (scene, index) => `${two(index + 1)} ${scene.title || 'Tanpa judul'}`.slice(0, 120);
export const ARCHIVE_TITLE = 'Arsip NiteMovie';
export const sceneKey = (projectId, sceneId) => `scene:${projectId}:${sceneId}`;
export const archiveKey = (projectId) => `archive:${projectId}`;
export const ASSETS_TITLE = 'Aset';
export const assetsKey = (projectId) => `assets:${projectId}`;

/** PNG dan JPEG saja yang diterima unggah canvas; WebP dan lainnya null. */
export function uploadMime(image) {
  if (['image/png', 'image/jpeg'].includes(image?.mime)) return image.mime;
  const ext = /\.([a-z0-9]+)$/i.exec(image?.file || '')?.[1]?.toLowerCase();
  return UPLOADABLE[ext] || null;
}

/**
 * Semua nodeId di canvas `canvasId` yang dicatat sebuah objek proyek (proyek sekarang atau cadangan versi lama).
 * Acuan klip (`references`) dilewati: node itu ditaruh Ay di canvas, bukan buatan NiteMovie.
 */
export function collectNodeIds(value, canvasId, out = new Set()) {
  if (!value || typeof value !== 'object') return out;
  if (Array.isArray(value)) {
    for (const item of value) collectNodeIds(item, canvasId, out);
    return out;
  }
  if (value.canvasId === canvasId && typeof value.nodeId === 'string') out.add(value.nodeId);
  const mapping = value.topview?.[canvasId];
  if (mapping && typeof mapping === 'object') {
    for (const id of [mapping.nodeId, mapping.mediaNodeId, mapping.pendingMedia?.nodeId, ...Object.values(mapping.faceNodes || {})]) {
      if (typeof id === 'string') out.add(id);
    }
  }
  for (const [key, item] of Object.entries(value)) {
    if (key === 'references' || key === 'topview') continue;
    if (item && typeof item === 'object') collectNodeIds(item, canvasId, out);
  }
  return out;
}

const sizeOf = (node, notes) => {
  const fallback = DEFAULT_SIZE[node.type] || OTHER_SIZE;
  const width = Number(node.width);
  const height = Number(node.height);
  const known = width > 0 && height > 0;
  if (!known) notes.push(`Ukuran node ${node.id} (${node.type || 'tanpa jenis'}) tidak terbaca; dipakai ukuran bawaan ${fallback.width} x ${fallback.height}.`);
  return known ? { width, height } : { ...fallback };
};

/** Dua kotak bersinggungan bila jaraknya kurang dari GAP (kotak pertama diperbesar GAP ke segala arah). */
export function touches(a, b) {
  return a.x - GAP < b.x + b.width && a.x + a.width + GAP > b.x && a.y - GAP < b.y + b.height && a.y + a.height + GAP > b.y;
}

const activeImage = (owner) => owner.images?.find((image) => image.id === owner.activeImageId) || null;

function cardStale(owner, mapping, kind) {
  const image = activeImage(owner);
  return Boolean(kind !== 'style' && image && uploadMime(image) && mapping.primaryImageId !== image.id);
}

/**
 * Rencana Rapikan untuk satu proyek di satu canvas.
 * - `nodes`: node dari `get_topview_canvas_state` (id, type, label, x, y, width, height, parentId).
 * - `flags`: Map nodeId ke { locked, hidden } dari node details.
 * - `ledger`: buku node canvas ini ({ nodes: { [nodeId]: { kind, key, title } } }).
 * - `otherNodeIds`: node yang dicatat proyek lain di canvas yang sama; tidak pernah disentuh.
 * - `busyNodeIds`: node yang sedang dipakai job.
 * - `unavailableImageIds`: gambar yang berkasnya tidak ada di disk.
 */
export function planTidy({ project, canvasId, nodes, flags = new Map(), ledger = { nodes: {} }, otherNodeIds = new Set(), busyNodeIds = new Set(), unavailableImageIds = new Set() }) {
  const notes = [];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const ledgerNodes = ledger.nodes || {};
  const own = collectNodeIds(project, canvasId);
  const protectedIds = new Set(project.scenes.flatMap((scene) => scene.clips.flatMap((clip) => (clip.references || []).map((item) => item.nodeId))));
  // Label proyek lain di canvas yang sama bukan milik proyek ini.
  const foreignLabel = (entry) => entry.kind === 'label' && !String(entry.key || '').includes(`:${project.id}`);
  const mine = (id) => !protectedIds.has(id) && (own.has(id) || Boolean(ledgerNodes[id] && !otherNodeIds.has(id) && !foreignLabel(ledgerNodes[id])));

  const skipped = [];
  const role = new Map(); // nodeId -> { group, reason, ... }
  const claim = (id, info) => {
    if (!role.has(id)) role.set(id, info);
  };

  // --- yang dipakai di baris scene ---
  const uploads = [];
  const rows = project.scenes.map((scene, sceneIndex) => {
    const items = [];
    const seen = new Set();
    const addImage = (panel, image, why) => {
      if (!image || seen.has(image.id)) return;
      seen.add(image.id);
      const where = `${sceneLabelTitle(scene, sceneIndex)} / ${panel.title || 'Tanpa judul'}`;
      if (image.nodeId && image.canvasId === canvasId) {
        items.push({ nodeId: image.nodeId, ref: { panelId: panel.id, imageId: image.id }, why });
        claim(image.nodeId, { group: 'scene', sceneId: scene.id });
        return;
      }
      if (image.nodeId && image.canvasId && image.canvasId !== canvasId) {
        skipped.push({ imageId: image.id, title: where, reason: 'Gambar ini sudah punya node di canvas lain; tidak diunggah ulang.' });
        return;
      }
      const mime = uploadMime(image);
      if (!mime) return skipped.push({ imageId: image.id, title: where, reason: 'Format gambar tidak bisa diunggah ke canvas (hanya PNG dan JPEG).' });
      if (unavailableImageIds.has(image.id)) return skipped.push({ imageId: image.id, title: where, reason: 'Berkas gambar tidak ditemukan di komputer.' });
      const upload = { panelId: panel.id, imageId: image.id, sceneId: scene.id, file: image.file, mime, title: where, why };
      uploads.push(upload);
      items.push({ upload });
    };
    for (const panel of scene.panels) addImage(panel, activeImage(panel), 'active');
    for (const clip of scene.clips) {
      for (const frame of [clip.startFrame, clip.endFrame].filter(Boolean)) {
        const panel = scene.panels.find((item) => item.id === frame.panelId);
        addImage(panel, panel?.images.find((item) => item.id === frame.imageId), 'frame');
      }
    }
    for (const clip of scene.clips) {
      const video = clip.videos?.find((item) => item.id === clip.activeVideoId);
      if (!video) continue;
      if (video.nodeId && video.canvasId === canvasId) {
        items.push({ nodeId: video.nodeId, ref: { clipId: clip.id, videoId: video.id }, why: 'video' });
        claim(video.nodeId, { group: 'scene', sceneId: scene.id });
      } else {
        skipped.push({ videoId: video.id, title: `${sceneLabelTitle(scene, sceneIndex)} / ${clip.title || 'Klip'}`, reason: 'Video klip belum ada di canvas; versi ini tidak mengunggah video.' });
      }
    }
    return { scene, sceneIndex, items };
  });

  // --- area aset ---
  const cardUpdates = [];
  const notMounted = [];
  const assetGroups = [];
  for (const asset of project.assets) {
    const mapping = asset.topview?.[canvasId];
    if (!mapping?.nodeId) {
      notMounted.push({ assetId: asset.id, title: asset.name, reason: 'Aset belum pernah dipasang ke canvas ini; pasang lewat "Pasang ke canvas".' });
      continue;
    }
    const members = [mapping.nodeId];
    claim(mapping.nodeId, { group: 'asset' });
    if (mapping.mediaNodeId) claim(mapping.mediaNodeId, mapping.primaryImageId === asset.activeImageId ? { group: 'asset', inCard: true } : { group: 'archive', inCard: true, reason: 'Gambar lama kartu aset' });
    const assetStale = cardStale(asset, mapping, asset.kind);
    const outfits = asset.kind === 'character' ? asset.outfits || [] : [];
    const facesMissing = (asset.faceImages || []).filter((face) => !mapping.faceNodes?.[face.id]).length;
    if (assetStale) {
      const also = [];
      const unmountedOutfits = outfits.filter((outfit) => outfit.activeImageId && !outfit.topview?.[canvasId]?.nodeId);
      if (unmountedOutfits.length) also.push(`${unmountedOutfits.length} kartu setelan dibuat (${unmountedOutfits.map((item) => item.name).join(', ')})`);
      if (facesMissing) also.push(`${facesMissing} detail wajah diunggah`);
      cardUpdates.push({ type: 'asset', assetId: asset.id, title: asset.name, reason: mapping.primaryImageId ? 'Gambar kartu tertinggal dari gambar aktif.' : 'Kartu belum bergambar.', also });
    }
    for (const outfit of outfits) {
      const outfitMapping = outfit.topview?.[canvasId];
      if (!outfitMapping?.nodeId) continue;
      members.push(outfitMapping.nodeId);
      claim(outfitMapping.nodeId, { group: 'asset' });
      if (outfitMapping.mediaNodeId) {
        claim(outfitMapping.mediaNodeId, outfitMapping.primaryImageId === outfit.activeImageId ? { group: 'asset', inCard: true } : { group: 'archive', inCard: true, reason: 'Gambar lama kartu setelan' });
      }
      if (!assetStale && cardStale(outfit, outfitMapping, 'character')) {
        cardUpdates.push({
          type: 'outfit',
          assetId: asset.id,
          outfitId: outfit.id,
          title: `${asset.name} · ${outfit.name}`,
          reason: outfitMapping.primaryImageId ? 'Gambar kartu tertinggal dari gambar aktif.' : 'Kartu belum bergambar.',
          also: facesMissing ? [`${facesMissing} detail wajah diunggah`] : [],
        });
      }
    }
    const alive = new Set((asset.faceImages || []).map((face) => face.id));
    for (const face of asset.faceImages || []) {
      const id = mapping.faceNodes?.[face.id];
      if (id) {
        members.push(id);
        claim(id, { group: 'asset' });
      }
    }
    for (const [faceId, id] of Object.entries(mapping.faceNodes || {})) {
      if (!alive.has(faceId)) claim(id, { group: 'archive', reason: 'Detail wajah yang sudah dihapus di NiteMovie' });
    }
    // Gambar utama yang keluar dari kartu (bukan anak kartu) ditaruh tepat di sebelah kartunya.
    const current = mapping.primaryImageId === asset.activeImageId;
    if (current && mapping.mediaNodeId && byId.has(mapping.mediaNodeId) && !byId.get(mapping.mediaNodeId).parentId) members.splice(1, 0, mapping.mediaNodeId);
    assetGroups.push({ asset, kind: asset.kind, members });
  }

  // --- versi lain dan sisa: arsip ---
  const archiveOrder = [];
  project.scenes.forEach((scene, sceneIndex) => {
    scene.panels.forEach((panel, panelIndex) => {
      panel.images.forEach((image, imageIndex) => {
        if (image.nodeId && image.canvasId === canvasId && !role.has(image.nodeId)) {
          claim(image.nodeId, { group: 'archive', reason: 'Versi lama gambar panel' });
          archiveOrder.push([image.nodeId, sceneIndex, panelIndex, imageIndex]);
        }
      });
    });
    scene.clips.forEach((clip, clipIndex) => {
      (clip.videos || []).forEach((video, videoIndex) => {
        if (video.nodeId && video.canvasId === canvasId && !role.has(video.nodeId)) {
          claim(video.nodeId, { group: 'archive', reason: 'Versi lama video klip' });
          archiveOrder.push([video.nodeId, sceneIndex, 1000 + clipIndex, videoIndex]);
        }
      });
    });
  });
  const sceneIds = new Set(project.scenes.map((scene) => sceneKey(project.id, scene.id)));
  const labelNodes = new Map(); // key -> nodeId
  const hasAssetArea = assetGroups.length > 0;
  for (const [id, entry] of Object.entries(ledgerNodes)) {
    if (entry.kind !== 'label' || foreignLabel(entry) || !byId.has(id)) continue;
    if (entry.key === archiveKey(project.id) || sceneIds.has(entry.key) || (hasAssetArea && entry.key === assetsKey(project.id))) {
      if (!labelNodes.has(entry.key)) {
        labelNodes.set(entry.key, id);
        claim(id, { group: 'label' });
        continue;
      }
    }
    claim(id, { group: 'archive', reason: entry.key?.startsWith('scene:') ? 'Label scene yang sudah dihapus' : entry.key?.startsWith('assets:') && !hasAssetArea ? 'Label area aset yang tidak dipakai lagi' : 'Label ganda' });
  }
  for (const id of Object.keys(ledgerNodes)) {
    if (mine(id) && !own.has(id) && !role.has(id)) claim(id, { group: 'archive', reason: 'Pemiliknya sudah dihapus di NiteMovie' });
  }

  // --- penggolongan node di canvas ---
  const top = nodes.filter((node) => !node.parentId);
  const movable = new Set();
  const unknown = [];
  const groups = { scene: [], asset: [], archive: [], label: [], inCard: [], unknown: [], otherProject: [] };
  for (const node of nodes) {
    const info = role.get(node.id);
    if (!info || !mine(node.id)) {
      if (node.parentId) continue;
      if (otherNodeIds.has(node.id)) groups.otherProject.push(node.id);
      else {
        groups.unknown.push(node.id);
        unknown.push(node);
      }
      continue;
    }
    if (node.parentId) {
      const parent = byId.get(node.parentId);
      if (parent && mine(parent.id) && parent.type === 'asset') {
        groups.inCard.push({ nodeId: node.id, used: info.group !== 'archive', reason: info.reason || null });
      } else {
        skipped.push({ nodeId: node.id, title: node.label || null, reason: 'Berada di dalam kelompok yang bukan buatan NiteMovie; tidak dipindah.' });
      }
      continue;
    }
    if (flags.get(node.id)?.locked) {
      skipped.push({ nodeId: node.id, title: node.label || null, reason: 'Node dikunci di canvas; tidak dipindah.' });
      continue;
    }
    if (busyNodeIds.has(node.id)) {
      skipped.push({ nodeId: node.id, title: node.label || null, reason: 'Sedang dipakai job; tidak dipindah.' });
      continue;
    }
    movable.add(node.id);
    groups[info.group].push(node.id);
  }
  const missing = [...role.entries()]
    .filter(([id, info]) => !byId.has(id) && info.group !== 'archive' && mine(id))
    .map(([nodeId, info]) => ({ nodeId, group: info.group }));
  for (const item of missing) skipped.push({ nodeId: item.nodeId, reason: 'Tercatat di NiteMovie tapi tidak ada di canvas.' });

  // --- tata letak ---
  const obstacles = top.filter((node) => !movable.has(node.id)).map((node) => ({ x: Number(node.x) || 0, y: Number(node.y) || 0, ...sizeOf(node, notes) }));
  const placed = [];
  const free = (box) => !obstacles.some((other) => touches(box, other)) && !placed.some((other) => touches(box, other));
  const targets = new Map(); // nodeId atau "upload:<imageId>" -> { x, y }
  const place = (key, box) => {
    placed.push(box);
    targets.set(key, { x: box.x, y: box.y });
  };
  const sizeFor = (id) => (byId.has(id) ? sizeOf(byId.get(id), notes) : { ...DEFAULT_SIZE.image });

  const labels = [];
  const placeLabel = (key, title, y) => {
    let x = LABEL_X;
    let guard = 0;
    while (!free({ x, y, ...LABEL_SIZE }) && guard++ < 1000) x -= LABEL_SIZE.width + 32;
    const box = { x, y, ...LABEL_SIZE };
    placed.push(box);
    const nodeId = labelNodes.get(key) || null;
    const node = nodeId ? byId.get(nodeId) : null;
    const movableLabel = nodeId && movable.has(nodeId);
    labels.push({
      key,
      title,
      nodeId,
      x,
      y,
      action: !nodeId ? 'create' : !movableLabel ? 'none' : node.label !== title ? 'update' : 'none',
    });
    if (movableLabel) targets.set(nodeId, { x, y });
  };

  // Baris scene: kolom kisi seperti findFreeSlot; node lebih lebar dari 480 memakan kolom tambahan.
  const sceneRows = rows.map(({ scene, sceneIndex, items }) => {
    const y = sceneIndex * ROW;
    placeLabel(sceneKey(project.id, scene.id), sceneLabelTitle(scene, sceneIndex), y);
    let column = 0;
    const entries = [];
    for (const item of items) {
      if (item.nodeId && !movable.has(item.nodeId)) continue;
      const key = item.nodeId || `upload:${item.upload.imageId}`;
      const size = sizeFor(item.nodeId);
      const span = Math.max(1, Math.ceil((size.width + GAP) / COLUMN));
      let guard = 0;
      while (!free({ x: column * COLUMN, y, ...size }) && guard++ < 10_000) column += 1;
      place(key, { x: column * COLUMN, y, ...size });
      entries.push(key);
      column += span;
    }
    return { sceneId: scene.id, title: sceneLabelTitle(scene, sceneIndex), y, items: entries };
  });

  // Area aset (mockup M8 keputusan 7): satu baris per Karakter berisi kartu aset, kartu setelan, dan detail wajah,
  // urut proyek dari atas, jadi Karakter terakhir paling dekat baris scene. Jenis lain satu baris per jenis di atasnya,
  // membungkus tiap 8 node. Tepi bawah baris terbawah di y = -150, antarbaris 150.
  const assetRows = [];
  const movableOf = (group) => group.members.filter((id) => movable.has(id));
  for (const group of assetGroups.filter((item) => item.kind === 'character').reverse()) {
    if (movableOf(group).length) assetRows.push(movableOf(group));
  }
  for (const kind of KIND_ORDER.filter((item) => item !== 'character')) {
    const members = assetGroups.filter((group) => group.kind === kind).flatMap(movableOf);
    for (let start = 0; start < members.length; start += ARCHIVE_COLUMNS) assetRows.push(members.slice(start, start + ARCHIVE_COLUMNS));
  }
  let bottom = -BETWEEN;
  for (const members of assetRows) {
    const y = bottom - Math.max(...members.map((id) => sizeFor(id).height));
    let x = 0;
    for (const id of members) {
      const size = sizeFor(id);
      let guard = 0;
      while (!free({ x, y, ...size }) && guard++ < 10_000) {
        const blocking = [...obstacles, ...placed].filter((other) => touches({ x, y, ...size }, other));
        x = Math.max(x + 1, ...blocking.map((other) => other.x + other.width + GAP));
      }
      place(id, { x, y, ...size });
      x += size.width + IN_GROUP;
    }
    bottom = y - BETWEEN;
  }
  if (assetRows.length) placeLabel(assetsKey(project.id), ASSETS_TITLE, bottom + BETWEEN);

  // Area arsip: di bawah baris scene dengan cadangan 3 baris kosong, kisi 8 kolom.
  const archiveY = (project.scenes.length + RESERVE_ROWS) * ROW;
  placeLabel(archiveKey(project.id), ARCHIVE_TITLE, archiveY);
  const rank = new Map(archiveOrder.map(([id, ...order]) => [id, order]));
  const archiveIds = groups.archive.slice().sort((a, b) => {
    const ra = rank.get(a) || [1e9, 1e9, 1e9];
    const rb = rank.get(b) || [1e9, 1e9, 1e9];
    for (let i = 0; i < 3; i += 1) if (ra[i] !== rb[i]) return ra[i] - rb[i];
    const ca = ledgerNodes[a]?.createdAt || '';
    const cb = ledgerNodes[b]?.createdAt || '';
    return ca < cb ? -1 : ca > cb ? 1 : a < b ? -1 : 1;
  });
  let rowTop = archiveY;
  let rowHeight = 0;
  let column = 0;
  for (const id of archiveIds) {
    const size = sizeFor(id);
    const span = Math.max(1, Math.ceil((size.width + GAP) / COLUMN));
    let guard = 0;
    for (;;) {
      if (column + span > ARCHIVE_COLUMNS && column > 0) {
        rowTop += Math.max(rowHeight, CARD_MAX) + BETWEEN;
        rowHeight = 0;
        column = 0;
      }
      if (free({ x: column * COLUMN, y: rowTop, ...size }) || guard++ > 10_000) break;
      column += 1;
    }
    place(id, { x: column * COLUMN, y: rowTop, ...size });
    rowHeight = Math.max(rowHeight, size.height);
    column += span;
  }

  // --- tindakan ---
  const moves = [];
  for (const [key, to] of targets) {
    const node = byId.get(key);
    if (!node) continue;
    if (Number(node.x) !== to.x || Number(node.y) !== to.y) moves.push({ nodeId: key, from: { x: Number(node.x) || 0, y: Number(node.y) || 0 }, to });
  }
  const uploadTargets = uploads.map((item) => ({ ...item, ...targets.get(`upload:${item.imageId}`) }));
  // Lebar tiap area = sampai tepi kanan node terjauh yang ditaruh di area itu, paling sedikit selebar kisi arsip (8 kolom).
  const rightEdge = (keys) => Math.max(ARCHIVE_COLUMNS * COLUMN, ...keys.map((key) => (targets.get(key)?.x ?? 0) + sizeFor(byId.has(key) ? key : null).width));
  const sceneBand = { x: LABEL_X, y: 0, width: rightEdge(sceneRows.flatMap((row) => row.items)) - LABEL_X, height: Math.max(1, project.scenes.length) * ROW };
  const assetBand = { x: 0, y: bottom, width: rightEdge(groups.asset), height: -BETWEEN - bottom };
  const inside = (node, band) =>
    band.height > 0 && node.y + (node.height || 0) > band.y && node.y < band.y + band.height && node.x + (node.width || 0) > band.x && node.x < band.x + band.width;
  const unknownInside = unknown.filter((node) => inside(node, sceneBand) || inside(node, assetBand)).map((node) => ({ nodeId: node.id, type: node.type || null, title: node.label || null }));
  const byType = {};
  for (const node of unknown) byType[node.type || 'lainnya'] = (byType[node.type || 'lainnya'] || 0) + 1;

  const plan = {
    canvasId,
    counts: {
      scene: groups.scene.length,
      asset: groups.asset.length,
      inCardUsed: groups.inCard.filter((item) => item.used).length,
      used: groups.scene.length + groups.asset.length + groups.inCard.filter((item) => item.used).length,
      archive: groups.archive.length + groups.inCard.filter((item) => !item.used).length,
      archiveMoved: groups.archive.length,
      uploads: uploads.length,
      cardUpdates: cardUpdates.length,
      labelsCreate: labels.filter((item) => item.action === 'create').length,
      labelsUpdate: labels.filter((item) => item.action === 'update').length,
      moves: moves.length,
      unknown: groups.unknown.length,
      otherProject: groups.otherProject.length,
      skipped: skipped.length,
    },
    rows: sceneRows,
    asset: groups.asset,
    archive: groups.archive.map((id) => ({ nodeId: id, title: byId.get(id)?.label || ledgerNodes[id]?.title || null, reason: role.get(id).reason })),
    inCard: groups.inCard,
    uploads: uploadTargets,
    cardUpdates,
    labels,
    moves,
    unknown: { count: unknown.length, byType, inside: unknownInside },
    otherProject: groups.otherProject,
    // Untuk skema di pratinjau (KN5): satu baris per aset, urut proyek; `fresh` = kartu yang gambarnya diperbarui.
    assetRows: assetGroups.map(({ asset, kind, members }) => {
      const faces = new Set(Object.values(asset.topview[canvasId].faceNodes || {}));
      const fresh = new Set(
        cardUpdates
          .filter((card) => card.assetId === asset.id)
          .map((card) => (card.outfitId ? asset.outfits.find((outfit) => outfit.id === card.outfitId)?.topview?.[canvasId]?.nodeId : asset.topview[canvasId].nodeId)),
      );
      return {
        assetId: asset.id,
        title: asset.name,
        kind,
        items: members.map((id) => ({ shape: byId.get(id)?.type === 'asset' ? 'kartu' : faces.has(id) ? 'wajah' : 'gambar', fresh: fresh.has(id) })),
      };
    }),
    notMounted,
    skipped,
    notes: [...new Set(notes)],
  };
  plan.empty = !moves.length && !uploads.length && !cardUpdates.length && !labels.some((item) => item.action !== 'none');
  plan.planSha = planSha(plan);
  return plan;
}

/** KN6: keadaan proyek yang dicatat saat Rapikan selesai, untuk penanda "canvas belum sesuai proyek". */
export function canvasSnapshot(project) {
  return {
    scenes: project.scenes.map((scene) => [scene.id, scene.title || '']),
    active: Object.fromEntries(project.scenes.flatMap((scene) => scene.panels.map((panel) => [panel.id, panel.activeImageId || null]))),
  };
}

/**
 * KN6: alasan canvas tidak lagi sesuai proyek sejak Rapikan terakhir, tanpa panggilan Topview. `snapshot` null berarti
 * belum pernah dirapikan. Kartu tertinggal dihitung dari proyek sekarang saja.
 */
export function canvasDrift(project, canvasId, snapshot) {
  const reasons = [];
  if (snapshot) {
    const now = canvasSnapshot(project);
    const ids = (list) => list.map(([id]) => id).join();
    if (ids(now.scenes) !== ids(snapshot.scenes)) reasons.push('Urutan atau jumlah scene berubah.');
    else if (JSON.stringify(now.scenes) !== JSON.stringify(snapshot.scenes)) reasons.push('Judul scene berubah.');
    const changed = Object.entries(now.active).filter(([panelId, imageId]) => imageId && snapshot.active[panelId] !== imageId).length;
    if (changed) reasons.push(`Gambar aktif berganti di ${changed} panel.`);
  }
  const stale = [];
  for (const asset of project.assets) {
    const mapping = asset.topview?.[canvasId];
    if (!mapping?.nodeId) continue;
    if (cardStale(asset, mapping, asset.kind)) stale.push(asset.name);
    for (const outfit of asset.kind === 'character' ? asset.outfits || [] : []) {
      const outfitMapping = outfit.topview?.[canvasId];
      if (outfitMapping?.nodeId && cardStale(outfit, outfitMapping, 'character')) stale.push(`${asset.name} · ${outfit.name}`);
    }
  }
  if (stale.length) reasons.push(`Gambar kartu tertinggal: ${stale.join(', ')}.`);
  return { tidiedBefore: Boolean(snapshot), stale: reasons.length > 0, reasons };
}

/** KK6: sidik dari himpunan tindakan, bukan koordinat. Koordinat dihitung ulang saat jalan. */
export function planSha(plan) {
  const sorted = (list) => [...list].sort();
  const action = {
    canvasId: plan.canvasId,
    rows: plan.rows.map((row) => [row.sceneId, row.title, row.items]),
    asset: sorted(plan.asset),
    archive: sorted(plan.archive.map((item) => item.nodeId)),
    uploads: plan.uploads.map((item) => item.imageId),
    cardUpdates: plan.cardUpdates.map((item) => `${item.type}:${item.assetId}:${item.outfitId || ''}`),
    labels: plan.labels.filter((item) => item.action !== 'none').map((item) => `${item.action}:${item.key}:${item.title}`),
  };
  return crypto.createHash('sha256').update(JSON.stringify(action), 'utf8').digest('hex');
}
