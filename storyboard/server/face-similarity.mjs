// Cek kemiripan wajah gambar panel terhadap detail wajah Karakter (docs/kontrak-kemiripan-wajah.md). Antrean satu per
// satu di latar: gambar tampil dulu, hasil ukur menyusul lewat event `panel`. Cek ini tidak pernah menahan, menolak,
// atau membatalkan gambar; gagal ukur hanya menjadi catatan di gambar itu dan bisa diulang.
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { bus, emit, log } from './bus.mjs';
import { FACE_MODELS_DIR, assetsDir, imagesDir } from './config.mjs';
import { InputError, NotFoundError, findPanel, getProject, setImageSimilarity } from './store.mjs';
import { FACE_MODEL_VERSION } from './face-models.mjs';
import { SCORE_VERSION, scoreImage, similarityTargets } from './face-score.mjs';

// Worker dimatikan sesudah menganggur selama ini: model dan wasm memakai sekitar 250 MB selama hidup.
const IDLE_MS = 60_000;

let worker = null;
let idleTimer = null;
let nextId = 0;
const waiting = new Map(); // id pesan -> { resolve, reject }

function stopWorker(reason = null) {
  clearTimeout(idleTimer);
  const old = worker;
  worker = null;
  for (const { reject } of waiting.values()) reject(reason || new Error('Mesin ukur wajah dihentikan.'));
  waiting.clear();
  return old ? old.terminate() : Promise.resolve();
}

function workerMeasure(job) {
  if (!worker) {
    worker = new Worker(new URL('./face-worker.mjs', import.meta.url), { workerData: { modelsDir: FACE_MODELS_DIR } });
    const mine = worker;
    const lost = (err) => mine === worker && stopWorker(err);
    worker.on('message', ({ id, result, error }) => {
      const entry = waiting.get(id);
      waiting.delete(id);
      if (error) entry?.reject(Object.assign(new Error(error.message), { code: error.code }));
      else entry?.resolve(result);
    });
    worker.on('error', lost);
    worker.on('exit', () => lost(new Error('Mesin ukur wajah berhenti sebelum selesai.')));
    worker.unref(); // antrean ukur tidak boleh menahan server yang sedang ditutup
  }
  clearTimeout(idleTimer);
  return new Promise((resolve, reject) => {
    nextId += 1;
    waiting.set(nextId, { resolve, reject });
    worker.postMessage({ id: nextId, job });
  }).finally(() => {
    if (!worker || waiting.size) return;
    idleTimer = setTimeout(stopWorker, IDLE_MS);
    idleTimer.unref();
  });
}

let measure = workerMeasure;

/** Tes mengganti mesin ukur dengan tiruan `(job) => hasil`; tanpa argumen kembali ke worker. */
export function setFaceMeasurer(fake = null) {
  measure = fake || workerMeasure;
}

const queue = []; // { projectId, panelId, imageId }
let running = null;

const sameImage = (a, b) => a.panelId === b.panelId && a.imageId === b.imageId;
const pending = () => (running ? [running, ...queue] : queue);

/** Id gambar yang sedang atau menunggu diukur di satu proyek, untuk keterangan "mengukur" di layar. */
export const measuringIds = (projectId) => pending().filter((item) => item.projectId === projectId).map((item) => item.imageId);

const announce = (projectId) => emit('similarity', { projectId, imageIds: measuringIds(projectId) });

/** Gambar yang masih ada beserta Karakter yang diukur, atau null bila gambar hilang atau tidak punya yang diukur. */
function locate({ projectId, panelId, imageId }) {
  let found;
  try {
    found = findPanel(projectId, panelId);
  } catch {
    return null; // panel atau proyeknya sudah dihapus
  }
  const image = found.panel.images.find((item) => item.id === imageId);
  const targets = image && similarityTargets(found.project, found.panel, image);
  return targets ? { ...found, image, targets } : null;
}

function enqueue(item) {
  if (pending().some((other) => sameImage(other, item)) || !locate(item)) return false;
  queue.push(item);
  announce(item.projectId);
  pump();
  return true;
}

async function pump() {
  if (running) return;
  while (queue.length) {
    running = queue.shift();
    const { projectId } = running;
    try {
      await measureOne(running);
    } catch (err) {
      log('error', `Cek kemiripan wajah berhenti di luar dugaan: ${err.message}`, { projectId });
    }
    running = null;
    announce(projectId);
  }
}

async function measureOne(item) {
  const found = locate(item);
  if (!found) return;
  const { project, scene, panel, image, targets } = found;
  const stamp = { measuredAt: new Date().toISOString(), model: FACE_MODEL_VERSION, scoring: SCORE_VERSION };
  let record;
  try {
    const result = await measure({
      file: path.join(imagesDir(project.id), image.file),
      characters: targets.characterIds.map((id) => ({
        id,
        files: project.assets.find((asset) => asset.id === id).faceImages.map((face) => path.join(assetsDir(project.id), face.file)),
      })),
      sheet: targets.frames ? { frames: image.storyboard.frames, columns: image.storyboard.columns, rows: image.storyboard.rows } : null,
    });
    record = { status: 'done', ...stamp, ms: result.ms, ...scoreImage(result, targets) };
  } catch (err) {
    const error = err.code === 'ENOENT' ? 'Berkas gambarnya tidak ada di folder proyek.' : err.message;
    record = { status: 'failed', ...stamp, error };
    log('warn', `${scene.title} / ${panel.title}: cek kemiripan wajah ${image.file} gagal. ${error}`, { projectId: project.id });
  }
  try {
    setImageSimilarity(item.panelId, item.imageId, record);
  } catch (err) {
    if (!(err instanceof NotFoundError)) throw err; // gambar dihapus selagi diukur: hasilnya dibuang
  }
}

/** Ukur (ulang) satu gambar atas permintaan Ay. Melempar InputError bila gambar itu tidak punya yang diukur. */
export function measureImage(projectId, panelId, imageId) {
  const { panel } = findPanel(projectId, panelId);
  if (!panel.images.some((item) => item.id === imageId)) throw new NotFoundError('Gambar');
  const item = { projectId, panelId, imageId };
  if (!locate(item)) throw new InputError('Gambar ini tidak diukur: panelnya tidak memakai Karakter yang punya detail wajah.');
  enqueue(item);
  return { queued: 1 };
}

const isCurrent = (similarity) => similarity?.status === 'done' && similarity.model === FACE_MODEL_VERSION && similarity.scoring === SCORE_VERSION;

/**
 * Semua gambar proyek yang belum punya hasil ukur yang berlaku masuk antrean: belum pernah diukur, gagal diukur, atau
 * diukur dengan model atau aturan nilai versi lama. Tanpa kredit. Hasil `{ queued }`.
 */
export function measureMissing(projectId) {
  let queued = 0;
  for (const scene of getProject(projectId).scenes) {
    for (const panel of scene.panels) {
      for (const image of panel.images) {
        if (!isCurrent(image.similarity) && enqueue({ projectId, panelId: panel.id, imageId: image.id })) queued += 1;
      }
    }
  }
  return { queued };
}

/**
 * Ukur otomatis: tiap kali panel berubah (gambar baru dari Topview, Codex, Tandai, atau potongan lembar), gambar yang
 * belum punya rekaman ukur masuk antrean. Gambar yang gagal diukur tidak dicoba lagi sendiri; itu lewat measureImage
 * atau measureMissing.
 */
function onEvent({ type, data }) {
  if (type !== 'panel' || !data?.images) return;
  // Pendengar bus dipanggil di dalam simpan gambar: galat di sini tidak boleh menggagalkan job generate.
  try {
    for (const image of data.images) if (!image.similarity) enqueue({ projectId: data.projectId, panelId: data.id, imageId: image.id });
  } catch (err) {
    log('error', `Cek kemiripan wajah tidak bisa masuk antrean: ${err.message}`, { projectId: data.projectId });
  }
}

/** Menyalakan ukur otomatis. STORYBOARD_FACE_CHECK=off mematikannya (dipakai `npm test`); ukur manual tetap bisa. */
export function startFaceCheck() {
  if (process.env.STORYBOARD_FACE_CHECK !== 'off') bus.on('event', onEvent);
}

/** Saat server berhenti: antrean dikosongkan dan worker dimatikan. Gambar yang belum terukur diukur lain kali. */
export function stopFaceCheck() {
  bus.off('event', onEvent);
  queue.length = 0;
  return stopWorker();
}
