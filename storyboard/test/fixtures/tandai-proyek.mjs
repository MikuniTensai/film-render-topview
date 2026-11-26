// Proyek skema 9 berbentuk data Ay untuk tes Tandai, ditulis ke disk sebelum server mulai. Isinya buatan tes.
import fs from 'node:fs';
import path from 'node:path';
import { encodePng } from '../../server/png.mjs';
import { greatToGrowFiles, greatToGrowV7 } from './proyek-gtg.mjs';
import { UNSUPPORTED } from './png-uji.mjs';

const AT = '2026-11-26T02:00:00.000Z';
export const STYLE = 'Semua member berkerudung dan berpakaian tertutup. Set soundstage putih mutiara.';
export const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

/** Gambar dengan piksel acak yang bisa diulang: satu byte yang tersentuh pun ketahuan. */
export function noise(width, height, channels = 3, seed = 11) {
  const data = Buffer.alloc(width * height * channels);
  let state = seed;
  for (let i = 0; i < data.length; i += 1) {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    data[i] = state >> 16;
  }
  return { width, height, channels, data };
}

export function solid(width, height, color) {
  const data = Buffer.alloc(width * height * color.length);
  for (let i = 0; i < width * height; i += 1) data.set(color, i * color.length);
  return { width, height, channels: color.length, data };
}

/** Jumlah byte piksel yang berbeda di luar kotak. */
export function changedOutside(before, after, box) {
  let count = 0;
  for (let y = 0; y < before.height; y += 1) {
    for (let x = 0; x < before.width; x += 1) {
      if (x >= box.x && x < box.x + box.side && y >= box.y && y < box.y + box.side) continue;
      const offset = (y * before.width + x) * before.channels;
      for (let c = 0; c < before.channels; c += 1) if (before.data[offset + c] !== after.data[offset + c]) count += 1;
    }
  }
  return count;
}

/** Proyek berbentuk data Ay 26 Nov (skema 9), belum pernah ditandai. */
export function ayLikeV9(id) {
  const v7 = greatToGrowV7(id);
  return {
    ...v7,
    version: 9,
    assets: v7.assets.map((asset) => ({ ...asset, outfits: [], mainOutfitId: null })),
    music: { ...v7.music, timing: { tempo: null, bars: {} } },
  };
}

export function writeProject(dataDir, project) {
  const dir = path.join(dataDir, 'projects', project.id);
  for (const sub of ['images', 'assets', 'videos', 'trash', 'music']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
  for (const file of greatToGrowFiles(project)) fs.writeFileSync(path.join(dir, file), 'isi');
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify(project, null, 2));
  return dir;
}

const outfit = (id, name, description, imageId) => ({
  id,
  name,
  description,
  images: imageId ? [{ id: imageId, file: `${imageId}.png`, mime: 'image/png', bytes: 3, source: 'upload', from: null, model: null, inputs: [], originalName: `${name}.png`, createdAt: AT }] : [],
  activeImageId: imageId,
  job: null,
  topview: {},
  createdAt: AT,
  updatedAt: AT,
});

/**
 * Proyek untuk tes Tandai. Panel Intro (model codex) punya gambar PNG sungguhan dan gambar yang tidak bisa
 * ditandai; panel Chorus punya gambar buatan Topview (bernode). Lima Karakter mewakili tiap keadaan acuan:
 * Afris lengkap dengan setelan yang tercatat di gambar, Vinka setelan utama, lila hanya gambar utama,
 * Fara hanya detail wajah, Kay tanpa gambar.
 */
export function seedMarkProject(dataDir, id) {
  const project = ayLikeV9(id);
  project.settings.stylePrompt = STYLE;
  const [afris, vinka, lila, fara, kay] = project.assets.filter((asset) => asset.kind === 'character');
  const style = project.assets.find((asset) => asset.kind === 'style');
  afris.outfits = [outfit('os_aaaaaaaaaaaa', 'Glam Hitam', 'Jaket kulit hitam berpayet, kerudung hitam.', 'ai_aaaaaaaaaaaa'), outfit('os_bbbbbbbbbbbb', 'Belum bergambar', '', null)];
  afris.mainOutfitId = 'os_aaaaaaaaaaaa';
  vinka.outfits = [outfit('os_cccccccccccc', 'Rock', '', 'ai_cccccccccccc')];
  vinka.mainOutfitId = 'os_cccccccccccc';
  lila.faceImages = [];
  Object.assign(fara, { images: [], activeImageId: null });
  Object.assign(kay, { images: [], activeImageId: null, faceImages: [] });

  const intro = project.scenes.find((scene) => scene.title === 'Intro').panels[0];
  const [source, jpeg, deep, small, missing, text, spare1, spare2] = intro.images;
  Object.assign(source, {
    taskType: 'image_edit',
    parameters: { aspectRatio: '16:9' },
    prompt: 'Lima member berjalan di koridor.',
    // Fara ada di gambar tapi lila tidak (urutan proyek: lila dulu); setelan Vinka yang tercatat sudah dihapus.
    assetIds: [fara.id, afris.id, vinka.id],
    outfitIds: { [afris.id]: 'os_aaaaaaaaaaaa', [vinka.id]: 'os_dddddddddddd', [fara.id]: null },
    referenceNodeIds: [],
    taskId: null,
  });
  intro.activeImageId = source.id;
  const chorus = project.scenes.find((scene) => scene.title === 'Chorus').panels[0];
  const [topview] = chorus.images;

  const dir = writeProject(dataDir, project);
  const put = (folder, file, bytes) => fs.writeFileSync(path.join(dir, folder, file), bytes);
  for (const item of [...afris.outfits, ...vinka.outfits].flatMap((item) => item.images)) put('assets', item.file, 'isi');
  put('images', source.file, encodePng(noise(400, 300)));
  put('images', jpeg.file, JPEG);
  put('images', deep.file, UNSUPPORTED['16-bit']);
  put('images', small.file, encodePng(noise(200, 220)));
  fs.rmSync(path.join(dir, 'images', missing.file));
  // Dua gambar cadangan untuk tes yang menghapus gambar asal.
  put('images', spare1.file, encodePng(noise(400, 300, 3, 31)));
  put('images', spare2.file, encodePng(noise(400, 300, 3, 37)));
  put('images', topview.file, encodePng(noise(480, 270, 3, 23)));
  return { project, dir, intro, chorus, style, members: { afris, vinka, lila, fara, kay }, images: { source, jpeg, deep, small, missing, text, spare1, spare2, topview } };
}

/** Daftar berkas di bawah `dir` beserta ukuran dan mtime, untuk membuktikan "tidak ada yang ditulis". */
export function listing(dir) {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .map((entry) => {
      const full = path.join(entry.parentPath ?? entry.path, entry.name); // parentPath baru ada di Node 20.12
      const stat = fs.statSync(full);
      return `${path.relative(dir, full)}${entry.isDirectory() ? '/' : ` ${stat.size} ${stat.mtimeMs}`}`;
    })
    .sort();
}
