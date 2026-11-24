import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  DELETED_PROJECTS_DIR,
  LEGACY_IMAGES_DIR,
  LEGACY_PROJECT_FILE,
  LEGACY_TRASH_DIR,
  PROJECTS_DIR,
  PROJECT_ID_PATTERN,
  imagesDir,
  projectDir,
  projectFile,
  trashDir,
} from './config.mjs';
import { buildGreatToGrowContent } from './seed.mjs';
import { emit, log } from './bus.mjs';

export function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export class NotFoundError extends Error {
  constructor(what) {
    super(`${what} tidak ditemukan.`);
    this.status = 404;
  }
}

export class InputError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

/** Isi awal yang bisa dipilih saat membuat proyek. */
export const TEMPLATES = {
  kosong: { label: 'Kosong', build: () => ({ stylePrompt: '', scenes: [] }) },
  'great-to-grow': { label: '10 scene dari Konsep Great To Grow', build: buildGreatToGrowContent },
};

const projects = new Map(); // id -> proyek
const writeChains = new Map(); // id -> Promise penulisan terakhir

// ---------- Muat dan simpan ----------

export function loadProjects() {
  fs.mkdirSync(PROJECTS_DIR, { recursive: true });
  migrateLegacyLayout();
  for (const entry of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory() || !PROJECT_ID_PATTERN.test(entry.name)) continue;
    const file = projectFile(entry.name);
    if (!fs.existsSync(file)) continue;
    let project;
    try {
      project = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      // Berkas rusak dibiarkan di tempatnya supaya bisa diperiksa, tidak ditimpa.
      log('error', `Proyek di folder ${entry.name} tidak bisa dibaca: ${err.message}`);
      continue;
    }
    const upgraded = upgradeProject(project, entry.name, fs.statSync(file).mtime);
    fs.mkdirSync(imagesDir(project.id), { recursive: true });
    fs.mkdirSync(trashDir(project.id), { recursive: true });
    projects.set(project.id, project);
    const recovered = recoverInterruptedJobs(project);
    if (upgraded || recovered) persist(project);
  }
}

// Versi pertama aplikasi menyimpan satu proyek langsung di data/. Isinya
// dipindah (bukan disalin atau dibuat ulang) ke foldernya sendiri.
function migrateLegacyLayout() {
  if (!fs.existsSync(LEGACY_PROJECT_FILE)) return;
  const id = newId('pr');
  fs.mkdirSync(projectDir(id), { recursive: true });
  fs.renameSync(LEGACY_PROJECT_FILE, projectFile(id));
  if (fs.existsSync(LEGACY_IMAGES_DIR)) fs.renameSync(LEGACY_IMAGES_DIR, imagesDir(id));
  if (fs.existsSync(LEGACY_TRASH_DIR)) fs.renameSync(LEGACY_TRASH_DIR, trashDir(id));
  log('info', 'Proyek dari versi sebelumnya dipindahkan ke folder proyeknya sendiri.', { projectId: id });
}

function upgradeProject(project, id, modifiedAt) {
  if (project.version === 2 && project.id === id) return false;
  project.id = id;
  project.version = 2;
  project.createdAt ??= modifiedAt.toISOString();
  project.updatedAt ??= modifiedAt.toISOString();
  return true;
}

// Job yang sudah punya nodeId dan taskId bisa dilanjutkan polling-nya setelah
// server hidup lagi. Job yang terhenti sebelum itu tidak diketahui nasibnya:
// submit ulang otomatis bisa memotong kredit dua kali, jadi ditandai gagal.
function recoverInterruptedJobs(project) {
  let changed = false;
  for (const scene of project.scenes) {
    for (const panel of scene.panels) {
      const job = panel.job;
      if (!job) continue;
      if (job.status === 'queued') {
        panel.job = null;
        changed = true;
      } else if (job.status === 'submitting') {
        panel.job = {
          ...job,
          status: 'failed',
          stage: 'submit',
          error:
            'Server berhenti saat mengirim ke Topview. Cek Canvas dulu sebelum generate ulang, supaya kredit tidak terpotong dua kali.',
        };
        changed = true;
      }
    }
  }
  return changed;
}

function persist(project) {
  const { id } = project;
  const snapshot = JSON.stringify(project, null, 2);
  // Tulis ke berkas sementara lalu rename, supaya project.json tidak pernah
  // terbaca setengah jadi kalau proses mati di tengah penulisan.
  const next = (writeChains.get(id) || Promise.resolve())
    .then(async () => {
      if (!projects.has(id)) return; // proyek dihapus selagi antre tulis
      await fsp.mkdir(projectDir(id), { recursive: true });
      const tmp = `${projectFile(id)}.tmp`;
      await fsp.writeFile(tmp, snapshot);
      await fsp.rename(tmp, projectFile(id));
    })
    .catch((err) => log('error', `Gagal menyimpan project.json: ${err.message}`, { projectId: id }));
  writeChains.set(id, next);
  return next;
}

function save(project) {
  project.updatedAt = new Date().toISOString();
  return persist(project);
}

export function flushWrites() {
  return Promise.all(writeChains.values());
}

// ---------- Daftar proyek ----------

function summarize(project) {
  const panels = project.scenes.flatMap((scene) => scene.panels);
  const cover = panels.map((panel) => panel.images.find((image) => image.id === panel.activeImageId)).find(Boolean);
  return {
    id: project.id,
    title: project.title,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    sceneCount: project.scenes.length,
    panelCount: panels.length,
    imageCount: panels.reduce((sum, panel) => sum + panel.images.length, 0),
    busyCount: panels.filter(hasActiveJob).length,
    coverFile: cover ? cover.file : null,
  };
}

export function listProjects() {
  return [...projects.values()].map(summarize).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function allProjects() {
  return [...projects.values()];
}

function checkTitle(title) {
  if (typeof title !== 'string' || !title.trim()) throw new InputError('Nama proyek tidak boleh kosong.');
  if (title.trim().length > 120) throw new InputError('Nama proyek maksimal 120 karakter.');
  return title.trim();
}

export function createProject({ title, template = 'kosong' }) {
  const name = checkTitle(title);
  if (!Object.hasOwn(TEMPLATES, template)) throw new InputError('Isi awal proyek tidak dikenal.');
  const content = TEMPLATES[template].build(newId);
  const now = new Date().toISOString();
  const project = {
    id: newId('pr'),
    version: 2,
    title: name,
    createdAt: now,
    updatedAt: now,
    settings: {
      canvasId: null,
      canvasName: null,
      model: 'seedream-5.5',
      aspectRatio: '16:9',
      resolution: '1K',
      quality: null,
      stylePrompt: content.stylePrompt,
    },
    scenes: content.scenes,
  };
  fs.mkdirSync(imagesDir(project.id), { recursive: true });
  fs.mkdirSync(trashDir(project.id), { recursive: true });
  projects.set(project.id, project);
  persist(project);
  log('info', `Proyek "${project.title}" dibuat (${TEMPLATES[template].label.toLowerCase()}).`, { projectId: project.id });
  emit('projects', null);
  return project;
}

export async function deleteProject(projectId) {
  const project = getProject(projectId);
  if (project.scenes.some((scene) => scene.panels.some(hasActiveJob))) {
    throw new InputError('Proyek ini masih punya gambar yang sedang dibuat. Tunggu sampai selesai.');
  }
  await writeChains.get(projectId);
  projects.delete(projectId);
  writeChains.delete(projectId);
  // Gambar dibuat dengan kredit, jadi folder proyek dipindah, tidak dimusnahkan.
  await fsp.mkdir(DELETED_PROJECTS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  await fsp.rename(projectDir(projectId), path.join(DELETED_PROJECTS_DIR, `${projectId}_${stamp}`));
  log('info', `Proyek "${project.title}" dihapus. Foldernya dipindah ke data/trash-projects.`);
  emit('projects', null);
}

// ---------- Pencarian ----------

export function getProject(projectId) {
  const project = PROJECT_ID_PATTERN.test(projectId || '') ? projects.get(projectId) : null;
  if (!project) throw new NotFoundError('Proyek');
  return project;
}

export function findScene(projectId, sceneId) {
  const project = getProject(projectId);
  const scene = project.scenes.find((item) => item.id === sceneId);
  if (!scene) throw new NotFoundError('Scene');
  return { project, scene };
}

export function findPanel(projectId, panelId) {
  const project = getProject(projectId);
  for (const scene of project.scenes) {
    const panel = scene.panels.find((item) => item.id === panelId);
    if (panel) return { project, scene, panel };
  }
  throw new NotFoundError('Panel');
}

/** Mencari panel di semua proyek. Dipakai antrean generate, yang hanya memegang id panel. */
export function locatePanel(panelId) {
  for (const project of projects.values()) {
    for (const scene of project.scenes) {
      const panel = scene.panels.find((item) => item.id === panelId);
      if (panel) return { project, scene, panel };
    }
  }
  throw new NotFoundError('Panel');
}

export function hasActiveJob(panel) {
  return Boolean(panel.job && panel.job.status !== 'failed');
}

function pickStrings(source, keys, limits) {
  const out = {};
  for (const key of keys) {
    if (!(key in source)) continue;
    const value = source[key];
    if (value !== null && typeof value !== 'string') {
      throw new InputError(`Isian "${key}" harus berupa teks.`);
    }
    const max = limits[key] ?? 4000;
    if (value && value.length > max) {
      throw new InputError(`Isian "${key}" terlalu panjang (maksimal ${max} karakter).`);
    }
    out[key] = value;
  }
  return out;
}

// ---------- Mutasi struktur: mengirim seluruh proyek ke klien ----------

function structureChanged(project) {
  save(project);
  emit('project', project);
  emit('projects', null);
  return project;
}

function emitSettings(project) {
  emit('settings', { projectId: project.id, title: project.title, settings: project.settings });
}

export function updateProjectTitle(projectId, title) {
  const project = getProject(projectId);
  project.title = checkTitle(title);
  save(project);
  emitSettings(project);
  emit('projects', null);
}

export function updateSettings(projectId, patch) {
  const project = getProject(projectId);
  const next = pickStrings(
    patch,
    ['canvasId', 'canvasName', 'model', 'aspectRatio', 'resolution', 'quality', 'stylePrompt'],
    { stylePrompt: 2000, canvasName: 200 },
  );
  Object.assign(project.settings, next);
  save(project);
  emitSettings(project);
  return project.settings;
}

export function addScene(projectId) {
  const project = getProject(projectId);
  const scene = {
    id: newId('sc'),
    title: 'Scene baru',
    lyrics: '',
    note: '',
    styleOverride: '',
    panels: [],
  };
  project.scenes.push(scene);
  structureChanged(project);
  return scene;
}

export function updateScene(projectId, sceneId, patch) {
  const { project, scene } = findScene(projectId, sceneId);
  Object.assign(
    scene,
    pickStrings(patch, ['title', 'lyrics', 'note', 'styleOverride'], {
      title: 120,
      lyrics: 4000,
      note: 2000,
      styleOverride: 2000,
    }),
  );
  save(project);
  return scene;
}

export function moveScene(projectId, sceneId, direction) {
  const { project, scene } = findScene(projectId, sceneId);
  const index = project.scenes.indexOf(scene);
  const target = index + (direction < 0 ? -1 : 1);
  if (target < 0 || target >= project.scenes.length) return project;
  project.scenes.splice(index, 1);
  project.scenes.splice(target, 0, scene);
  return structureChanged(project);
}

export async function deleteScene(projectId, sceneId) {
  const { project, scene } = findScene(projectId, sceneId);
  if (scene.panels.some(hasActiveJob)) {
    throw new InputError('Scene ini masih punya gambar yang sedang dibuat. Tunggu sampai selesai.');
  }
  for (const panel of scene.panels) await trashImages(project, panel.images);
  project.scenes = project.scenes.filter((item) => item.id !== sceneId);
  return structureChanged(project);
}

export function addPanel(projectId, sceneId) {
  const { project, scene } = findScene(projectId, sceneId);
  const panel = {
    id: newId('pn'),
    title: `Panel ${scene.panels.length + 1}`,
    prompt: '',
    aspectRatio: null,
    images: [],
    activeImageId: null,
    job: null,
  };
  scene.panels.push(panel);
  structureChanged(project);
  return panel;
}

export function updatePanel(projectId, panelId, patch) {
  const { project, panel } = findPanel(projectId, panelId);
  Object.assign(panel, pickStrings(patch, ['title', 'prompt', 'aspectRatio'], { title: 120, prompt: 3500 }));
  if ('activeImageId' in patch) {
    if (!panel.images.some((image) => image.id === patch.activeImageId)) throw new NotFoundError('Gambar');
    panel.activeImageId = patch.activeImageId;
    emitPanel(project, panel);
  }
  save(project);
  return panel;
}

export async function deletePanel(projectId, panelId) {
  const { project, scene, panel } = findPanel(projectId, panelId);
  if (hasActiveJob(panel)) throw new InputError('Panel ini sedang membuat gambar. Tunggu sampai selesai.');
  await trashImages(project, panel.images);
  scene.panels = scene.panels.filter((item) => item.id !== panelId);
  return structureChanged(project);
}

export async function deleteImage(projectId, panelId, imageId) {
  const { project, panel } = findPanel(projectId, panelId);
  const image = panel.images.find((item) => item.id === imageId);
  if (!image) throw new NotFoundError('Gambar');
  await trashImages(project, [image]);
  panel.images = panel.images.filter((item) => item.id !== imageId);
  if (panel.activeImageId === imageId) {
    panel.activeImageId = panel.images.length ? panel.images[panel.images.length - 1].id : null;
  }
  save(project);
  emitPanel(project, panel);
  emit('projects', null);
  return panel;
}

// Gambar dibuat dengan kredit, jadi "hapus" hanya memindahkannya ke folder trash proyek.
async function trashImages(project, images) {
  for (const image of images) {
    const from = path.join(imagesDir(project.id), image.file);
    const to = path.join(trashDir(project.id), image.file);
    try {
      await fsp.rename(from, to);
    } catch (err) {
      if (err.code !== 'ENOENT') {
        log('warn', `Gagal memindahkan ${image.file} ke trash: ${err.message}`, { projectId: project.id });
      }
    }
  }
}

// ---------- Mutasi dari antrean generate ----------
// Hanya bagian panel yang berubah yang dikirim ke klien, supaya teks yang
// sedang diketik di sana tidak tertimpa.

function emitPanel(project, panel) {
  emit('panel', {
    projectId: project.id,
    id: panel.id,
    job: panel.job,
    images: panel.images,
    activeImageId: panel.activeImageId,
  });
}

export function setPanelJob(panelId, job) {
  const { project, panel } = locatePanel(panelId);
  panel.job = job;
  save(project);
  emitPanel(project, panel);
  return panel;
}

export function addPanelImage(panelId, image) {
  const { project, panel } = locatePanel(panelId);
  panel.images.push(image);
  panel.activeImageId = image.id;
  panel.job = null;
  save(project);
  emitPanel(project, panel);
  emit('projects', null);
  return panel;
}
