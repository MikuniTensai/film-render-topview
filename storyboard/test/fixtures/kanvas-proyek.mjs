// Proyek skema 9 berbentuk data Ay saat rencana Rapikan disusun (RENCANA-KANVAS bagian 0.2): 12 scene, 0 klip,
// 5 Karakter terpasang dengan 5 setelan, aset Gaya belum dipasang, 54 node dikenal (23 dipakai, 31 tidak), gambar
// aktif Intro buatan Codex tanpa node, kartu setelan lila tertinggal dan kartu Kay kosong. Isinya buatan tes.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ayLikeV9, writeProject } from './tandai-proyek.mjs';
import { encodePng } from '../../server/png.mjs';

export const CANVAS = 'canvas_ay';
const AT = '2026-11-25T03:00:00.000Z';
const hex = (prefix, n) => `${prefix}_${String(n).padStart(12, '0')}`;
const node = (name) => `node_${name}`;
const png = () => encodePng({ width: 4, height: 3, channels: 3, data: Buffer.alloc(36, 90) });

/**
 * `project`: proyek yang ditulis ke disk. `nodes`: node canvas tiruan dengan posisi seperti data Ay
 * (kartu di y -630, gambar panel lama di baris scene pertama, wajah di sela kartu).
 */
export function kanvasAyProject(id, canvasId = CANVAS) {
  const CANVAS = canvasId;
  const project = ayLikeV9(id);
  project.settings.canvasId = CANVAS;
  project.settings.canvasName = 'Great To Grow';
  const nodes = [];
  // Id panel unik per proyek: antrean dan setPanelImageNode mencari panel di semua proyek.
  let panelNumber = 0;
  for (const scene of project.scenes) {
    scene.clips = [];
    for (const panel of scene.panels) {
      const unique = crypto.createHash('sha256').update(`${id}/${(panelNumber += 1)}`).digest('hex').slice(0, 12);
      Object.assign(panel, { id: `pn_${unique}`, images: [], activeImageId: null, job: null });
    }
  }
  const intro = project.scenes[0].panels[0];
  intro.title = 'Koridor';
  for (let n = 1; n <= 10; n += 1) {
    const imageId = hex('img', 500 + n);
    intro.images.push({ id: imageId, file: `${imageId}.png`, mime: null, model: 'seedream-5.5', canvasId: CANVAS, nodeId: node(`gen_${n}`), taskId: `task_${n}`, createdAt: AT });
    nodes.push({ id: node(`gen_${n}`), type: 'image', x: (n - 1) * 512, y: 0, width: 480, height: 270, title: null, shortCode: `img_${n}` });
  }
  const active = hex('img', 600);
  intro.images.push({ id: active, file: `${active}.png`, mime: null, model: 'codex', canvasId: null, nodeId: null, createdAt: AT });
  intro.activeImageId = active;

  let x = 0;
  const characters = project.assets.filter((asset) => asset.kind === 'character');
  characters.forEach((asset, index) => {
    const i = index + 1;
    const card = node(`card_${i}`);
    const media = node(`cmedia_${i}`);
    const faces = Array.from({ length: 5 }, (_, k) => hex('ai', 700 + i * 10 + k));
    asset.faceImages = [{ id: faces[4], file: `${faces[4]}.png`, mime: 'image/png', bytes: 3, originalName: 'wajah.png', createdAt: AT }];
    asset.topview = {
      [CANVAS]: {
        nodeId: card,
        shortCode: `char_${i}`,
        mentionToken: `<<@char_${i}>>`,
        consistencyStatus: 'projected',
        x,
        y: -630,
        width: null,
        height: null,
        primaryImageId: asset.activeImageId,
        mediaNodeId: media,
        pendingMedia: null,
        textStale: false,
        error: null,
        syncedAt: AT,
        faceNodes: Object.fromEntries(faces.map((faceId, k) => [faceId, node(`face_${i}_${k}`)])),
      },
    };
    nodes.push({ id: card, type: 'asset', assetKind: 'character', x, y: -630, width: 480, height: 688, title: asset.name, shortCode: `char_${i}` });
    nodes.push({ id: media, type: 'image', parentId: card, x: 12, y: 80, width: 480, height: 270, title: asset.name });
    faces.forEach((faceId, k) => nodes.push({ id: node(`face_${i}_${k}`), type: 'image', x: x + 512 * (k + 1), y: -630, width: 480, height: 270, title: `${asset.name}, detail wajah ${k + 1}` }));
    x += 512 * 6 + 1024;

    const outfitImage = hex('ai', 900 + i);
    const outfit = {
      id: hex('os', 900 + i),
      name: ['Glam Hitam', 'Glam Hitam', 'style', 'style rock', 'rock hitam'][index],
      description: '',
      images: [{ id: outfitImage, file: `${outfitImage}.png`, mime: 'image/png', bytes: 3, source: 'upload', from: null, model: null, inputs: [], originalName: 'setelan.png', createdAt: AT }],
      activeImageId: outfitImage,
      job: null,
      createdAt: AT,
      updatedAt: AT,
    };
    const ocard = node(`ocard_${i}`);
    const omedia = node(`omedia_${i}`);
    // lila: kartu memuat versi yang berkasnya sudah dihapus. Kay: kartu kosong.
    const stale = asset.name === 'lila';
    const empty = asset.name === 'Kay';
    outfit.topview = {
      [CANVAS]: {
        nodeId: ocard,
        shortCode: `char_${5 + i}`,
        mentionToken: `<<@char_${5 + i}>>`,
        consistencyStatus: 'projected',
        x: 14848 + index * 512,
        y: -630,
        width: null,
        height: null,
        primaryImageId: empty ? null : stale ? hex('ai', 999) : outfitImage,
        mediaNodeId: empty ? null : omedia,
        pendingMedia: null,
        textStale: false,
        error: null,
        syncedAt: AT,
      },
    };
    asset.outfits = [outfit];
    asset.mainOutfitId = outfit.id;
    nodes.push({ id: ocard, type: 'asset', assetKind: 'character', x: 14848 + index * 512, y: -630, width: 480, height: 688, title: `${asset.name} · ${outfit.name}`, shortCode: `char_${5 + i}` });
    if (!empty) nodes.push({ id: omedia, type: 'image', parentId: ocard, x: 12, y: 80, width: 480, height: 270, title: outfit.name });
  });
  return { project, nodes, intro, active };
}

/** Menulis proyek ke folder data dengan berkas PNG yang bisa dibaca untuk unggah. */
export function writeKanvasProject(dataDir, project) {
  const dir = writeProject(dataDir, project);
  for (const scene of project.scenes) for (const panel of scene.panels) for (const image of panel.images) fs.writeFileSync(path.join(dir, 'images', image.file), png());
  for (const asset of project.assets) {
    for (const image of [...asset.images, ...asset.faceImages, ...(asset.outfits || []).flatMap((outfit) => outfit.images)]) {
      fs.writeFileSync(path.join(dir, 'assets', image.file), png());
    }
  }
  return dir;
}
