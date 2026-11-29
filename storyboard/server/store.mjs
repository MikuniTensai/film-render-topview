import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  DELETED_PROJECTS_DIR,
  FALLBACK_IMAGE_SETTINGS,
  LEGACY_IMAGES_DIR,
  LEGACY_PROJECT_FILE,
  LEGACY_TRASH_DIR,
  PROJECTS_DIR,
  PROJECT_ID_PATTERN,
  assetsDir,
  imagesDir,
  marksDir,
  musicDir,
  projectDir,
  projectFile,
  trashDir,
  videosDir,
} from './config.mjs';
import { buildGreatToGrowContent } from './seed.mjs';
import { emit, log } from './bus.mjs';
import {
  CINEMA_RATIOS,
  MENTION_PATTERN,
  SHEET_FRAMES_MAX,
  SUB_DEPTH_MAX,
  childrenOf,
  cinemaBand,
  depthOf,
  descendantIds,
  mentionToken,
  outfitMentions,
  outfitToken,
  panelCode,
  parseMentions,
  ratioValue,
  sheetGrid,
  treeOrder,
} from './plan.mjs';
import { PngError, decodePng, encodePng, pngInfo } from './png.mjs';
import { letterboxPng } from './letterbox.mjs';
import { cutRect, sheetCells } from './sheet-crop.mjs';
import { SHEET_FIT, blankSheet, placeFrame, sheetSize } from './sheet-compose.mjs';
import { ALL_SINGERS, lyricsFingerprint } from './lyrics.mjs';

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

/** 409 dengan kode kontrak (docs/kontrak-claude.md bagian 3) dan isian tambahan untuk klien. */
export class ConflictError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.status = 409;
    this.code = code;
    this.extra = extra;
  }
}

/** 413 (berkas terlalu besar) dan 415 (jenis berkas ditolak) untuk unggah gambar aset. */
export class UploadError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const PROJECT_VERSION = 9;

/** Tempo dan bar per bagian untuk perkiraan waktu lirik (skema versi 9). null dan {} = bawaan dihitung di layar. */
const emptyTiming = () => ({ tempo: null, bars: {} });

/** Bagian Musik proyek yang masih kosong (skema versi 7 dan 9, docs/kontrak-musik.md bagian 1). */
const emptyMusic = () => ({
  lyrics: { sections: [], lockedAt: null, sha: null },
  // singerMarkers bawaan nyala: MQ6, diputus Ay no. 33.
  draft: { model: null, styles: '', instrumental: false, enhancePrompt: false, singerMarkers: true, reference: null },
  references: [],
  tracks: [],
  activeTrackId: null,
  job: null,
  timing: emptyTiming(),
});

// Isian teks scene yang bisa ditulis Claude, dengan batas panjangnya.
export const SCENE_LIMITS = { title: 120, concept: 2000, lyrics: 4000, note: 2000, styleOverride: 2000 };
export const SCENE_FIELDS = Object.keys(SCENE_LIMITS);
export const ASPECT_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4'];
export const VIDEO_TYPES = ['mv', 'cinema-studio', 'lainnya'];
export const MAX_CLAUDE_SCENES = 30;
export const SONG_MAX_SEC = 3600;

export const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');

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
    let upgraded;
    try {
      upgraded = upgradeProject(project, entry.name, file);
    } catch (err) {
      // Tanpa salinan versi lama, berkas tidak diubah dan proyek tidak dimuat.
      log('error', `Proyek di folder ${entry.name} tidak dinaikkan versinya: ${err.message}`);
      continue;
    }
    fs.mkdirSync(imagesDir(project.id), { recursive: true });
    fs.mkdirSync(trashDir(project.id), { recursive: true });
    fs.mkdirSync(assetsDir(project.id), { recursive: true });
    fs.mkdirSync(videosDir(project.id), { recursive: true });
    fs.mkdirSync(musicDir(project.id), { recursive: true });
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

function upgradeProject(project, id, file) {
  if (project.version === PROJECT_VERSION && project.id === id) return false;
  const oldVersion = project.version ?? 1;
  if (oldVersion < PROJECT_VERSION) {
    // Salinan sebelum upgrade pertama, tidak pernah ditimpa.
    try {
      fs.copyFileSync(file, path.join(projectDir(id), `project.v${oldVersion}.json`), fs.constants.COPYFILE_EXCL);
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
  const modifiedAt = fs.statSync(file).mtime.toISOString();
  project.id = id;
  project.version = PROJECT_VERSION;
  project.createdAt ??= modifiedAt;
  project.updatedAt ??= modifiedAt;
  project.brief ??= null;
  project.assets ??= [];
  // Versi 5 (RENCANA-VIDEO bagian 5): null = ikut default Topview / belum diisi.
  project.settings.songDurationSec ??= null;
  project.settings.videoModel ??= null;
  // Versi 6 (kontrak-mention-wajah.md): detail wajah aset Character.
  for (const asset of project.assets) asset.faceImages ??= [];
  // Versi 7 (kontrak-musik.md): musik proyek dan suara acuan aset. scene.lyrics tidak disentuh.
  project.music ??= emptyMusic();
  for (const asset of project.assets) asset.voice ??= null;
  // Versi 8 (kontrak-busana.md): setelan aset Karakter.
  for (const asset of project.assets) {
    asset.outfits ??= [];
    asset.mainOutfitId ??= null;
  }
  // Versi 9 (kontrak-musik.md bagian 12): perkiraan waktu lirik.
  project.music.timing ??= emptyTiming();
  for (const scene of project.scenes) normalizeScene(scene);
  return true;
}

// Field versi 3 (scene), 4 (panel), 5 (model panel, klip), dan 7 (lip sync) dari versi lama atau dari template.
function normalizeScene(scene) {
  scene.concept ??= '';
  scene.draft ??= null;
  scene.clips ??= [];
  scene.lipSync ??= {};
  for (const clip of scene.clips) clip.lipSync ??= null;
  for (const panel of scene.panels) {
    panel.assetIds ??= [];
    panel.model ??= null;
  }
  return scene;
}

// Job yang sudah punya nodeId dan taskId bisa dilanjutkan polling-nya setelah
// server hidup lagi. Job yang terhenti sebelum itu tidak diketahui nasibnya:
// submit ulang otomatis bisa memotong kredit dua kali, jadi ditandai gagal.
function recoverInterruptedJobs(project) {
  let changed = false;
  // Panel gambar dan klip video memakai bentuk job yang sama.
  for (const item of project.scenes.flatMap((scene) => [...scene.panels, ...scene.clips])) {
    const job = item.job;
    if (!job) continue;
    if (job.status === 'queued') {
      item.job = null;
      changed = true;
    } else if (job.status === 'submitting') {
      item.job = {
        ...job,
        status: 'failed',
        stage: 'submit',
        error:
          'Server berhenti saat mengirim ke Topview. Cek Canvas dulu sebelum generate ulang, supaya kredit tidak terpotong dua kali.',
      };
      changed = true;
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
    busyCount: panels.filter(hasActiveJob).length + project.scenes.flatMap((scene) => scene.clips).filter(hasActiveJob).length,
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

function checkText(value, label, max, { required = false } = {}) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw new InputError(`Isian "${label}" harus berupa teks.`);
  if (value.length > max) throw new InputError(`Isian "${label}" terlalu panjang (maksimal ${max} karakter).`);
  if (required && !value.trim()) throw new InputError(`Isian "${label}" tidak boleh kosong.`);
  return value;
}

function checkObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new InputError(`Isian "${label}" harus berupa objek.`);
  return value;
}

/** Jawaban survei yang disimpan sebagai brief proyek (kontrak 4.2 dan 4.3). */
export function checkBrief(input) {
  checkObject(input, 'brief');
  if (!VIDEO_TYPES.includes(input.videoType)) throw new InputError('Jenis video harus mv, cinema-studio, atau lainnya.');
  const videoTypeLabel = checkText(input.videoTypeLabel, 'videoTypeLabel', 200).trim();
  if (input.videoType === 'lainnya' && (!videoTypeLabel || videoTypeLabel.length > 60)) {
    throw new InputError('Sebutkan jenis videonya (1 sampai 60 karakter).');
  }
  if (input.videoType !== 'lainnya' && videoTypeLabel) throw new InputError('Label jenis video hanya untuk pilihan Lainnya.');
  const sceneCount = input.sceneCount ?? null;
  if (sceneCount !== null && !(Number.isInteger(sceneCount) && sceneCount >= 1 && sceneCount <= MAX_CLAUDE_SCENES)) {
    throw new InputError(`Perkiraan jumlah scene harus bilangan bulat 1 sampai ${MAX_CLAUDE_SCENES}, atau kosong.`);
  }
  return {
    videoType: input.videoType,
    videoTypeLabel,
    source: checkText(input.source, 'source', 8000),
    story: checkText(input.story, 'story', 2000),
    sceneCount,
  };
}

export function checkAspectRatio(value) {
  if (!ASPECT_RATIOS.includes(value)) throw new InputError(`Rasio gambar harus salah satu dari ${ASPECT_RATIOS.join(', ')}.`);
  return value;
}

export { checkTitle };

function checkClaudeScenes(scenes) {
  if (!Array.isArray(scenes) || scenes.length < 1 || scenes.length > MAX_CLAUDE_SCENES) {
    throw new InputError(`Daftar scene harus berisi 1 sampai ${MAX_CLAUDE_SCENES} scene.`);
  }
  return scenes.map((item) => {
    checkObject(item, 'scenes');
    const extra = Object.keys(item).filter((key) => !SCENE_FIELDS.includes(key));
    if (extra.length) throw new InputError(`Isian scene tidak dikenal: ${extra.join(', ')}.`);
    const fields = Object.fromEntries(SCENE_FIELDS.map((key) => [key, checkText(item[key], key, SCENE_LIMITS[key])]));
    fields.title = checkText(fields.title.trim(), 'title', SCENE_LIMITS.title, { required: true });
    return { id: newId('sc'), ...fields, panels: [], draft: null, clips: [] };
  });
}

/** `image`: model, resolusi, kualitas bawaan (rute memberi `topview.newProjectImageSettings()`). */
export function createProject({ title, template = 'kosong', brief, settings, scenes }, image = FALLBACK_IMAGE_SETTINGS) {
  const name = checkTitle(title);
  const fromClaude = template === 'claude';
  if (!fromClaude && !Object.hasOwn(TEMPLATES, template)) throw new InputError('Isi awal proyek tidak dikenal.');
  if (!fromClaude && scenes !== undefined) throw new InputError('Daftar scene hanya untuk isi awal dari Claude.');
  const savedBrief = brief === undefined || brief === null ? null : { ...checkBrief(brief), createdAt: new Date().toISOString() };
  const overrides = {};
  if (settings !== undefined) {
    checkObject(settings, 'settings');
    const extra = Object.keys(settings).filter((key) => key !== 'aspectRatio' && key !== 'stylePrompt');
    if (extra.length) throw new InputError(`Pengaturan tidak dikenal: ${extra.join(', ')}.`);
    if ('aspectRatio' in settings) overrides.aspectRatio = checkAspectRatio(settings.aspectRatio);
    if ('stylePrompt' in settings) overrides.stylePrompt = checkText(settings.stylePrompt, 'stylePrompt', 2000);
  }
  const content = fromClaude ? { stylePrompt: '', scenes: checkClaudeScenes(scenes) } : TEMPLATES[template].build(newId);
  const now = new Date().toISOString();
  const project = {
    id: newId('pr'),
    version: PROJECT_VERSION,
    title: name,
    createdAt: now,
    updatedAt: now,
    brief: savedBrief,
    settings: {
      canvasId: null,
      canvasName: null,
      model: image.model,
      aspectRatio: '16:9',
      resolution: image.resolution,
      quality: image.quality,
      stylePrompt: content.stylePrompt,
      songDurationSec: null,
      videoModel: null,
      ...overrides,
    },
    scenes: content.scenes.map(normalizeScene),
    assets: [],
    music: emptyMusic(),
  };
  fs.mkdirSync(imagesDir(project.id), { recursive: true });
  fs.mkdirSync(trashDir(project.id), { recursive: true });
  fs.mkdirSync(assetsDir(project.id), { recursive: true });
  fs.mkdirSync(videosDir(project.id), { recursive: true });
  fs.mkdirSync(musicDir(project.id), { recursive: true });
  projects.set(project.id, project);
  persist(project);
  const label = fromClaude ? 'daftar scene dari Claude' : TEMPLATES[template].label.toLowerCase();
  log('info', `Proyek "${project.title}" dibuat (${label}).`, { projectId: project.id });
  emit('projects', null);
  return project;
}

export async function deleteProject(projectId) {
  const project = getProject(projectId);
  if (project.scenes.some((scene) => scene.panels.some(hasActiveJob) || scene.clips.some(hasActiveJob))) {
    throw new InputError('Proyek ini masih punya gambar atau klip yang sedang dibuat. Tunggu sampai selesai.');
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
    ['canvasId', 'canvasName', 'model', 'aspectRatio', 'resolution', 'quality', 'stylePrompt', 'videoModel', 'markModel'],
    { stylePrompt: 2000, canvasName: 200, videoModel: 160, markModel: 160 },
  );
  if ('videoModel' in next) next.videoModel = next.videoModel?.trim() || null;
  // Pilihan terakhir di layar Tandai (kontrak-tandai.md 13.1): null atau "codex" berarti Codex, lainnya id model Topview.
  if ('markModel' in next) next.markModel = next.markModel?.trim() || null;
  if ('songDurationSec' in patch) {
    const value = patch.songDurationSec;
    // Diketik Ay di Pengaturan (KV3). Batas atas hanya penjaga salah ketik.
    if (value !== null && !(Number.isInteger(value) && value >= 1 && value <= SONG_MAX_SEC)) {
      throw new InputError(`Panjang lagu harus bilangan bulat 1 sampai ${SONG_MAX_SEC} detik, atau kosong.`);
    }
    next.songDurationSec = value;
  }
  // Bar hitam sinema (kontrak-bar-sinema.md): tanpa isian berarti tercentang 2.39:1, jadi proyek lama ikut bawaan.
  if ('cinemaBars' in patch) {
    if (typeof patch.cinemaBars !== 'boolean') throw new InputError('Isian "cinemaBars" harus true atau false.');
    next.cinemaBars = patch.cinemaBars;
  }
  if ('cinemaBarsRatio' in patch) {
    if (!CINEMA_RATIOS.includes(patch.cinemaBarsRatio)) throw new InputError(`Rasio bar sinema harus salah satu dari: ${CINEMA_RATIOS.join(', ')}.`);
    next.cinemaBarsRatio = patch.cinemaBarsRatio;
  }
  // Kunci struktur wajah (kontrak-kunci-wajah.md): tanpa isian berarti menyala.
  if ('faceLock' in patch) {
    if (typeof patch.faceLock !== 'boolean') throw new InputError('Isian "faceLock" harus true atau false.');
    next.faceLock = patch.faceLock;
  }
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
    concept: '',
    lyrics: '',
    note: '',
    styleOverride: '',
    panels: [],
    draft: null,
    clips: [],
    lipSync: {},
  };
  project.scenes.push(scene);
  structureChanged(project);
  return scene;
}

export function updateScene(projectId, sceneId, patch) {
  const { project, scene } = findScene(projectId, sceneId);
  const lipSync = 'lipSync' in patch ? checkLipSync(project, patch.lipSync) : null;
  Object.assign(
    scene,
    pickStrings(patch, SCENE_FIELDS, SCENE_LIMITS),
  );
  if (lipSync) scene.lipSync = lipSync;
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
  if (scene.panels.some(hasActiveJob) || scene.clips.some(hasActiveJob)) {
    throw new InputError('Scene ini masih punya gambar atau klip yang sedang dibuat. Tunggu sampai selesai.');
  }
  for (const panel of scene.panels) await trashPanelImages(project, panel.images);
  for (const clip of scene.clips) await trashImages(project, clip.videos, videosDir(project.id));
  project.scenes = project.scenes.filter((item) => item.id !== sceneId);
  return structureChanged(project);
}

/**
 * Induk untuk sub adegan baru (kontrak-sub-adegan.md bagian 2), atau null bila `parentId` kosong. Induk harus di scene
 * ini, belum di tingkat SUB_DEPTH_MAX, dan sub-nya sesudah ditambah `adding` tetap muat satu lembar (SHEET_FRAMES_MAX).
 */
function subParent(scene, parentId, adding) {
  if (parentId === undefined || parentId === null) return null;
  const parent = typeof parentId === 'string' ? scene.panels.find((panel) => panel.id === parentId) : null;
  if (!parent) throw new NotFoundError('Panel induk di scene ini');
  if (depthOf(scene.panels, parent) >= SUB_DEPTH_MAX) {
    throw new InputError(`Sub adegan paling dalam ${SUB_DEPTH_MAX} tingkat, dan panel ini sudah di tingkat ${SUB_DEPTH_MAX}.`);
  }
  const kids = childrenOf(scene.panels, parent.id).length;
  if (kids + adding > SHEET_FRAMES_MAX) {
    throw new InputError(`Satu panel paling banyak punya ${SHEET_FRAMES_MAX} sub adegan (satu lembar storyboard). Panel ini sudah punya ${kids}.`);
  }
  return parent;
}

/** Sub pertama menjadikan induknya lembar storyboard; sesudah itu centangnya milik Ay. */
function attachSubs(scene, parent, made) {
  if (!childrenOf(scene.panels, parent.id).length) parent.storyboardSheet = true;
  for (const panel of made) panel.parentId = parent.id;
}

/**
 * Judul bawaan panel baru dari letaknya di pohon sesudah ditaruh: panel utama ke-n "Panel n", sub ke-n dari induknya
 * "Sub n", sama dengan segmen terakhir nomornya (panelCode). Sub adegan tidak ikut menghitung nomor panel utama.
 */
function defaultTitle(panels, panel) {
  const n = childrenOf(panels, panel.parentId ?? null).indexOf(panel) + 1;
  return panel.parentId ? `Sub ${n}` : `Panel ${n}`;
}

export function addPanel(projectId, sceneId, parentId = null) {
  const { project, scene } = findScene(projectId, sceneId);
  const parent = subParent(scene, parentId, 1);
  const panel = {
    id: newId('pn'),
    title: '',
    prompt: '',
    aspectRatio: null,
    images: [],
    activeImageId: null,
    job: null,
    assetIds: [],
    model: null,
  };
  if (parent) attachSubs(scene, parent, [panel]);
  scene.panels = treeOrder([...scene.panels, panel]);
  panel.title = defaultTitle(scene.panels, panel);
  structureChanged(project);
  return panel;
}

export const MAX_NEW_PANELS = 8;

/**
 * Panel baru di akhir scene dari adegan yang dipilih Ay (kontrak-mention-wajah.md bagian 11). Semua item dicek dulu dengan
 * aturan PATCH panels/<pid> untuk panel kosong, lalu dibuat sekaligus; satu item salah berarti tidak ada yang dibuat.
 * Dengan `parentId` adegannya menjadi sub adegan panel itu, sesudah sub yang sudah ada (kontrak-sub-adegan.md bagian 2).
 */
export function addPanels(projectId, sceneId, items, parentId = null) {
  const { project, scene } = findScene(projectId, sceneId);
  const max = parentId === null || parentId === undefined ? MAX_NEW_PANELS : SHEET_FRAMES_MAX;
  if (!Array.isArray(items) || !items.length || items.length > max) {
    throw new InputError(`Daftar adegan harus berisi 1 sampai ${max} item.`);
  }
  const parent = subParent(scene, parentId, items.length);
  const made = items.map((item, index) => newPanelFromItem(project, item, index));
  if (parent) attachSubs(scene, parent, made);
  scene.panels = treeOrder([...scene.panels, ...made]);
  for (const panel of made) panel.title ||= defaultTitle(scene.panels, panel);
  structureChanged(project);
  return made;
}

/**
 * Satu adegan dari Claude menjadi panel baru (belum dimasukkan ke scene), dicek dengan aturan PATCH untuk panel kosong.
 * Judul kosong diisi pemanggil dengan defaultTitle sesudah panel ditaruh, karena nomornya baru pasti di sana.
 */
function newPanelFromItem(project, item, index, label = 'items') {
  checkObject(item, label);
  const fields = pickStrings(item, ['title', 'prompt'], { title: 120, prompt: 3500 });
  if (typeof fields.prompt !== 'string' || !fields.prompt.trim()) throw new InputError(`Adegan ${index + 1} belum punya Prompt visual.`);
  const panel = {
    id: newId('pn'),
    title: fields.title?.trim() || '',
    prompt: fields.prompt,
    aspectRatio: null,
    images: [],
    activeImageId: null,
    job: null,
    assetIds: [],
    model: null,
  };
  panel.assetIds = panelAssetIds(project, { prompt: '', assetIds: [] }, { prompt: panel.prompt }, { prompt: panel.prompt });
  return panel;
}

/**
 * Rencana Perintah ke Claude yang dipilih Ay (kontrak-mention-wajah.md bagian 12), tanpa hapus: hapus panel lewat
 * DELETE panels/<pid> yang bisa diurungkan di layar. `edits` [{ panelId, title?, prompt? }] dicek dengan aturan PATCH,
 * `adds` [{ title, prompt, after, parentId? }] dengan aturan POST panels `items` (`after` id panel scene ini atau null = di
 * akhir; `parentId` menjadikannya sub terakhir panel itu, dengan `after` null),
 * `order` null atau semua id panel scene ini sekarang. Semua dicek dulu lalu disimpan sekaligus: satu yang salah berarti
 * tidak ada yang berubah. Panel yang hilang atau bertambah sejak Claude membaca scene: 409 scene-changed.
 */
export function applyPanelPlan(projectId, sceneId, plan) {
  const { project, scene } = findScene(projectId, sceneId);
  checkObject(plan, 'rencana');
  const { edits = [], adds = [], order = null } = plan;
  if (!Array.isArray(edits) || !Array.isArray(adds)) throw new InputError('Isian "edits" dan "adds" harus berupa daftar.');
  if (adds.length > MAX_NEW_PANELS) throw new InputError(`Paling banyak ${MAX_NEW_PANELS} adegan baru sekali terapkan.`);
  if (!edits.length && !adds.length && order === null) throw new InputError('Rencana tidak berisi perubahan.');
  const byId = new Map(scene.panels.map((panel) => [panel.id, panel]));
  const changed = () => new ConflictError('scene-changed', 'Panel scene ini berubah sejak Claude membacanya. Kirim perintahnya lagi.');
  const known = (id) => {
    if (!byId.has(id)) throw changed();
    return byId.get(id);
  };
  const seen = new Set();
  const changes = edits.map((edit) => {
    checkObject(edit, 'edits');
    const panel = known(edit.panelId);
    if (seen.has(panel.id)) throw new InputError('Satu panel hanya boleh diubah sekali dalam satu rencana.');
    seen.add(panel.id);
    const fields = pickStrings(edit, ['title', 'prompt'], { title: 120, prompt: 3500 });
    return { panel, fields, assetIds: panelAssetIds(project, panel, edit, fields) };
  });
  const made = adds.map((item, index) => {
    const panel = newPanelFromItem(project, item, index, 'adds');
    const after = item.after ?? null;
    // `parentId`: sub baru dari panel itu, di akhir sub-nya (urutan pohon menaruhnya di sana). Tanpa itu, adegan sesudah
    // sebuah sub menjadi sub sejajarnya (induk yang sama); sesudah panel utama atau di akhir scene menjadi panel utama.
    if (item.parentId !== undefined && item.parentId !== null) {
      if (after !== null) throw new InputError('Adegan baru dengan "parentId" tidak memakai "after".');
      panel.parentId = known(item.parentId).id;
    } else if (after !== null && known(after).parentId) panel.parentId = known(after).parentId;
    return { panel, after };
  });
  // Batas kedalaman dan satu lembar per induk (kontrak-sub-adegan.md bagian 2), untuk semua tambahan sekaligus.
  const adding = new Map();
  for (const { panel } of made) if (panel.parentId) adding.set(panel.parentId, (adding.get(panel.parentId) || 0) + 1);
  for (const [parentId, count] of adding) subParent(scene, parentId, count);
  let list = scene.panels;
  if (order !== null) {
    if (!Array.isArray(order) || order.length !== byId.size || new Set(order).size !== byId.size) throw changed();
    list = order.map(known);
  }
  for (const { panel, fields, assetIds } of changes) {
    Object.assign(panel, fields);
    if (assetIds) panel.assetIds = assetIds;
  }
  // Sama dengan attachSubs, sesudah semua dicek supaya rencana yang ditolak tidak mengubah apa pun.
  for (const parentId of adding.keys()) if (!childrenOf(scene.panels, parentId).length) byId.get(parentId).storyboardSheet = true;
  list = [...list];
  const lastAfter = new Map(); // beberapa adegan sesudah panel yang sama tetap berurutan
  for (const { panel, after } of made) {
    if (after === null) {
      list.push(panel);
      continue;
    }
    const anchor = lastAfter.get(after) || after;
    list.splice(list.findIndex((item) => item.id === anchor) + 1, 0, panel);
    lastAfter.set(after, panel.id);
  }
  // Urutan dari Claude boleh memisahkan sub dari induknya; urutan pohon mengembalikannya, saudara tetap berurutan.
  scene.panels = treeOrder(list);
  for (const { panel } of made) panel.title ||= defaultTitle(scene.panels, panel);
  structureChanged(project);
  return made.map((item) => item.panel);
}

export function updatePanel(projectId, panelId, patch) {
  const { project, panel } = findPanel(projectId, panelId);
  const fields = pickStrings(patch, ['title', 'prompt', 'aspectRatio', 'model'], { title: 120, prompt: 3500, model: 160 });
  const assetIds = panelAssetIds(project, panel, patch, fields);
  // Model panel (G1, skema v5): null atau kosong = ikut model proyek.
  // Keberadaannya di Topview diperiksa saat preview, bukan di sini.
  if ('model' in fields) fields.model = fields.model?.trim() || null;
  // Centang lembar storyboard (kontrak-aset.md bagian 10): field opsional, tidak ada = tidak dicentang.
  if ('storyboardSheet' in patch && typeof patch.storyboardSheet !== 'boolean') throw new InputError('Isian "storyboardSheet" harus true atau false.');
  Object.assign(panel, fields);
  if (patch.storyboardSheet === true) panel.storyboardSheet = true;
  else if (patch.storyboardSheet === false) delete panel.storyboardSheet;
  if (assetIds) panel.assetIds = assetIds;
  if ('activeImageId' in patch) {
    const image = panel.images.find((item) => item.id === patch.activeImageId);
    if (!image) throw new NotFoundError('Gambar');
    panel.activeImageId = image.id;
    // Mengaktifkan versi hasil tandai berarti Ay memilih memakainya, juga bila sebelumnya ia memilih versi lama
    // (kontrak-tandai.md bagian 6).
    if (image.mark && image.mark.decision !== 'used') Object.assign(image.mark, { decision: 'used', decidedAt: new Date().toISOString() });
    emitPanel(project, panel);
  }
  save(project);
  return panel;
}

/** Hapus panel beserta semua sub adegannya (kontrak-sub-adegan.md bagian 6); ditolak bila salah satunya sedang dibuat. */
export async function deletePanel(projectId, panelId) {
  const { project, scene, panel } = findPanel(projectId, panelId);
  const gone = new Set([panelId, ...descendantIds(scene.panels, panelId)]);
  const removed = scene.panels.filter((item) => gone.has(item.id));
  if (hasActiveJob(panel)) throw new InputError('Panel ini sedang membuat gambar. Tunggu sampai selesai.');
  if (removed.some(hasActiveJob)) throw new InputError('Salah satu sub adegan panel ini sedang membuat gambar. Tunggu sampai selesai.');
  for (const item of removed) await trashPanelImages(project, item.images);
  scene.panels = scene.panels.filter((item) => !gone.has(item.id));
  return structureChanged(project);
}

export async function deleteImage(projectId, panelId, imageId) {
  const { project, panel } = findPanel(projectId, panelId);
  const image = panel.images.find((item) => item.id === imageId);
  if (!image) throw new NotFoundError('Gambar');
  await trashPanelImages(project, [image]);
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
async function trashImages(project, images, dir = imagesDir(project.id)) {
  for (const image of images) {
    const from = path.join(dir, image.file);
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

// Versi hasil tandai membawa potongan dan hasil Codex di marks/ (kontrak-tandai.md bagian 7); keduanya ikut pindah.
// Begitu juga berkas asli tanpa bar sinema (`unboxedFile`, kontrak-bar-sinema.md).
async function trashPanelImages(project, images) {
  await trashImages(project, images);
  await trashImages(project, images.flatMap((image) => (image.unboxedFile ? [{ file: image.unboxedFile }] : [])));
  const markFiles = images.flatMap((image) => (image.mark?.marks || []).flatMap((item) => [{ file: item.cropFile }, { file: item.resultFile }]));
  await trashImages(project, markFiles, marksDir(project.id));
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
    // Hanya ada di panel yang pernah membuat varian lembar (kontrak-sub-adegan.md bagian 13).
    variants: panel.variants,
  });
}

export function setPanelJob(panelId, job) {
  const { project, panel } = locatePanel(panelId);
  panel.job = job;
  save(project);
  emitPanel(project, panel);
  return panel;
}

/** `activate: false` untuk versi hasil tandai: Ay yang memutuskan memakainya (keputusan no. 43). */
export function addPanelImage(panelId, image, { activate = true } = {}) {
  const { project, panel } = locatePanel(panelId);
  panel.images.push(image);
  if (activate) panel.activeImageId = image.id;
  panel.job = null;
  save(project);
  emitPanel(project, panel);
  emit('projects', null);
  return panel;
}

const activeImage = (panel) => panel.images.find((item) => item.id === panel.activeImageId) || null;

/**
 * Menulis berkas satu versi gambar panel (hasil generate atau potongan lembar) dan mengembalikan isian rekamannya
 * (kontrak-bar-sinema.md). Dengan bar sinema aktif untuk `frameRatio`: berkas utama `<id>.png` ber-bar, aslinya
 * disimpan sebagai `<id>-asli.png` (`unboxedFile`), dan `cinemaBars: { ratio, top, bottom }` mencatat tebal bar dalam
 * piksel. Berkas yang tidak bisa diolah (JPEG atau WebP dari Topview, PNG yang tidak didukung, gambar terlalu kecil)
 * disimpan apa adanya dengan `cinemaBars: { ratio, skipped: alasan }` dan satu baris log. Tanpa bar (setelan mati, frame
 * tegak atau persegi) rekamannya tanpa isian tambahan, seperti sebelum fitur ini.
 */
export async function writePanelImage(projectId, { id, extension, bytes, frameRatio, label }) {
  const dir = imagesDir(projectId);
  const file = `${id}.${extension}`;
  await fsp.mkdir(dir, { recursive: true });
  const band = cinemaBand(getProject(projectId).settings, frameRatio);
  // shortcut: baca dan tulis PNG berjalan sinkron (sekitar 1 detik untuk gambar 2048 x 1152), jadi server diam selama
  // itu; pindahkan ke worker thread bila terasa di layar.
  const boxed = band && (extension === 'png' ? letterboxPng(bytes, band) : { skipped: `Berkas ${extension.toUpperCase()} tidak bisa diolah di server (hanya PNG).` });
  if (!boxed || boxed.skipped) {
    await fsp.writeFile(path.join(dir, file), bytes, { flag: 'wx' });
    if (!boxed) return { file, bytes: bytes.length };
    log('warn', `${label}: bar sinema ${band.ratio} tidak ditempel ke ${file}, berkas disimpan apa adanya. ${boxed.skipped}`, { projectId });
    return { file, bytes: bytes.length, cinemaBars: { ratio: band.ratio, skipped: boxed.skipped } };
  }
  const unboxedFile = `${id}-asli.png`;
  await fsp.writeFile(path.join(dir, unboxedFile), bytes, { flag: 'wx' });
  await fsp.writeFile(path.join(dir, file), boxed.bytes, { flag: 'wx' });
  return { file, bytes: boxed.bytes.length, unboxedFile, cinemaBars: { ratio: band.ratio, top: boxed.top, bottom: boxed.bottom } };
}

/** Kalimat log sesudah "tersimpan (berkas)." untuk hasil writePanelImage yang ber-bar. */
export const barsNote = (saved) => (saved.unboxedFile ? ` Bar sinema ${saved.cinemaBars.ratio} ditempel; asli tanpa bar di ${saved.unboxedFile}.` : '');

/**
 * Apakah lembar yang baru digenerate jadi gambar aktif panelnya (kontrak-sub-adegan.md bagian 11): selalu bila panel
 * belum punya gambar aktif. Lembar dari sub adegan juga menggantikan gambar aktif yang berupa lembar (hasil generate
 * atau susunan), supaya induk menampilkan lembar terbaru. Gambar aktif yang bukan lembar (frame klip) tidak diganti.
 */
export const sheetActivates = (panel, storyboard) => !panel.activeImageId || Boolean(storyboard.subs && activeImage(panel)?.storyboard);

/**
 * Potongan sub dari lembar yang paling baru digenerate, atau null bila sub tidak punya potongan. Waktu lembar diambil
 * dari `cropOf.sheetAt` (dicatat sejak 28 Nov 2026); potongan lama tanpa catatan itu memakai `createdAt` lembarnya selama
 * lembar itu masih ada di panel induk. Lembar yang sudah dihapus dan tidak tercatat waktunya dianggap paling lama. Yang
 * sama kuat: versi yang lebih belakang di sub. `createdAt` potongan sengaja tidak dipakai, karena potong manual dari
 * Galeri atas lembar lama membuat potongan yang lebih baru daripada potongan lembar terbaru.
 */
function newestCrop(panels, sub) {
  const sheetAt = ({ cropOf }) =>
    cropOf.sheetAt ?? panels.find((item) => item.id === cropOf.panelId)?.images.find((item) => item.id === cropOf.imageId)?.createdAt ?? '';
  let best = null;
  for (const image of sub.images) if (image.cropOf && (!best || sheetAt(image) >= sheetAt(best))) best = image;
  return best;
}

// Lembar susunan (composeSubSheet) dibuat dari gambar sub: potongan baliknya hanya salinan lebih kecil dari gambar itu.
const COMPOSED_SHEET = 'Lembar ini disusun dari gambar sub adegan, jadi tidak dipotong atau disalin balik ke panel lain.';

/** Lembar storyboard ber-`subs` yang boleh dipotong ke sub adegannya (bukan salinan, bukan lembar susunan). */
function findSubSheet(projectId, panelId, imageId) {
  const { project, scene, panel } = findPanel(projectId, panelId);
  const image = panel.images.find((item) => item.id === imageId);
  if (!image) throw new NotFoundError('Gambar');
  if (!image.storyboard?.subs || image.copyOf) throw new InputError('Gambar ini bukan lembar storyboard sub adegan.');
  if (image.composedOf) throw new InputError(COMPOSED_SHEET);
  return { project, scene, panel, image };
}

/** Piksel lembar; berkas yang bukan PNG yang didukung menjadi InputError dengan alasannya. */
async function readSheet(project, image) {
  try {
    return decodePng(await fsp.readFile(path.join(imagesDir(project.id), image.file)));
  } catch (err) {
    if (err.code === 'ENOENT') throw new NotFoundError('Berkas lembar storyboard');
    if (err instanceof PngError) throw new InputError(`Lembar ini belum bisa dipotong. ${err.message}`);
    throw err;
  }
}

/**
 * Lembar storyboard tampil juga di panel lain yang jadi frame-nya (kontrak-aset.md 10.8). Tiap panel mendapat salinan
 * berkas dan id gambar sendiri: hapus versi memindah berkasnya ke trash, jadi berkas bersama akan hilang dari panel lain.
 * Panel yang sudah punya salinan gambar ini atau sudah dihapus dilewati. Job panel lain tidak disentuh; salinan jadi
 * gambar aktif hanya bila panel itu belum punya gambar aktif. Hasil: id panel yang mendapat salinan.
 */
export async function copySheetImage(projectId, panelId, imageId) {
  const { project, panel } = findPanel(projectId, panelId);
  const image = panel.images.find((item) => item.id === imageId);
  if (!image) throw new NotFoundError('Gambar');
  if (!image.storyboard || image.copyOf) throw new InputError('Gambar ini bukan lembar storyboard asli.');
  if (image.composedOf) throw new InputError(COMPOSED_SHEET);
  if (image.storyboard.subs) throw new InputError('Lembar ini dari sub adegan: frame-nya dipotong ke sub adegan, bukan disalin utuh.');
  const hasCopy = (target) => target.images.some((item) => item.copyOf?.imageId === imageId);
  const targetOf = (id) => project.scenes.flatMap((scene) => scene.panels).find((item) => item.id === id);
  const copied = [];
  for (const targetId of image.storyboard.panelIds) {
    if (targetId === panelId || !targetOf(targetId) || hasCopy(targetOf(targetId))) continue;
    const id = newId('img');
    const file = `${id}${path.extname(image.file)}`;
    try {
      await fsp.copyFile(path.join(imagesDir(project.id), image.file), path.join(imagesDir(project.id), file), fs.constants.COPYFILE_EXCL);
    } catch (err) {
      if (err.code === 'ENOENT') throw new NotFoundError('Berkas lembar storyboard');
      throw err;
    }
    // Dicek ulang sesudah menyalin: panel bisa dihapus, atau salinan dibuat permintaan lain, selama menunggu disk.
    const target = targetOf(targetId);
    if (!target || hasCopy(target)) {
      await trashImages(project, [{ file }]);
      continue;
    }
    // Tanpa node canvas: node Topview milik gambar asli, dan Rapikan canvas memetakan satu node ke satu gambar.
    target.images.push({ ...image, id, file, canvasId: null, nodeId: null, taskId: null, copyOf: { panelId, imageId } });
    if (!target.activeImageId) target.activeImageId = id;
    copied.push(target);
  }
  if (copied.length) {
    save(project);
    for (const target of copied) emitPanel(project, target);
    emit('projects', null);
  }
  return copied.map((target) => target.id);
}

/**
 * Lembar induk dipotong per frame ke sub adegannya (kontrak-sub-adegan.md bagian 4). Frame ke-n (kiri ke kanan, atas ke
 * bawah) menjadi versi gambar baru di `storyboard.panelIds[n]` dengan `cropOf: { panelId, imageId, frame, approx }`;
 * `approx` true bila gutter putih tidak ditemukan dan batasnya dibagi rata. Sub yang sudah dihapus atau sudah punya
 * potongan lembar ini dilewati; potongan jadi gambar aktif bila sub belum punya gambar aktif. `replaceCrops` (potong
 * otomatis sesudah generate, kontrak bagian 11): potongan juga menggantikan gambar aktif yang berupa potongan. Potong
 * manual dari Galeri tidak memakainya, supaya lembar lama yang dipotong belakangan tidak menimpa potongan yang lebih baru.
 * `only` (id sub): hanya frame sub itu yang dipotong, untuk pilih frame per sub (pickSheetFrame).
 * Hanya PNG yang bisa dipotong (pembaca PNG sendiri, tanpa paket gambar). Hasil: id sub yang mendapat potongan.
 */
export async function cropSheetImage(projectId, panelId, imageId, { replaceCrops = false, only = null } = {}) {
  const { project, panel, image } = findSubSheet(projectId, panelId, imageId);
  const all = () => project.scenes.flatMap((scene) => scene.panels);
  const hasCrop = (target) => target.images.some((item) => item.cropOf?.imageId === imageId);
  const wanted = () =>
    image.storyboard.panelIds
      .map((id) => all().find((item) => item.id === id))
      .map((target, frame) => ({ target, frame }))
      .filter(({ target }) => target && !hasCrop(target) && (!only || target.id === only));
  if (!wanted().length) return [];
  const picture = await readSheet(project, image);
  const frameRatio = panel.aspectRatio || project.settings.aspectRatio;
  const { cells, approx } = sheetCells(picture, image.storyboard, ratioValue(frameRatio));
  const made = [];
  for (const { frame } of wanted()) {
    const cell = cells[frame];
    if (!cell) continue;
    const id = newId('img');
    // Lembarnya disimpan apa adanya; potongannya yang mendapat bar sinema, memakai rasio frame panel induk.
    const saved = await writePanelImage(project.id, {
      id,
      extension: 'png',
      bytes: encodePng(cutRect(picture, cell)),
      frameRatio,
      label: `${panel.title}: potongan frame ${frame + 1}`,
    });
    // Dicek ulang sesudah menulis: sub bisa dihapus, atau dipotong permintaan lain, selama menunggu disk.
    const target = all().find((item) => item.id === image.storyboard.panelIds[frame]);
    if (!target || hasCrop(target)) {
      await trashPanelImages(project, [saved]);
      continue;
    }
    // `similarity` lembar tidak ikut: potongan diukur sendiri terhadap Karakter sub-nya.
    const { storyboard, copyOf, variantOf, similarity, ...rest } = image;
    target.images.push({
      ...rest,
      id,
      ...saved,
      canvasId: null,
      nodeId: null,
      taskId: null,
      referenceNodeIds: [],
      createdAt: new Date().toISOString(),
      // `sheetAt`: waktu lembar digenerate, untuk newestCrop sesudah lembarnya dihapus dari induk. Varian yang dipilih
      // lewat "Pakai lembar ini" memakai waktu dipilihnya, supaya potongannya menang atas varian lain di kelompoknya.
      cropOf: { panelId, imageId, frame: frame + 1, approx, box: cell, sheetAt: variantOf?.usedAt ?? image.createdAt },
    });
    if (!target.activeImageId || (replaceCrops && activeImage(target)?.cropOf)) target.activeImageId = id;
    made.push(target);
  }
  if (made.length) {
    save(project);
    for (const target of made) emitPanel(project, target);
    emit('projects', null);
  }
  return made.map((target) => target.id);
}

// shortcut: kotak frame disimpan di memori per berkas dan rasio, tanpa batas jumlah; satu entri hanya beberapa angka,
// pindahkan ke rekaman gambar bila menghitung ulang sesudah aplikasi dibuka lagi terasa lambat.
const frameBoxCache = new Map();

/**
 * Kotak tiap frame lembar ber-`subs` tanpa memotong berkas (kontrak-sub-adegan.md bagian 13.6), untuk thumbnail "Pilih
 * frame per sub" yang dipotong di klien. Aturannya sama dengan cropSheetImage, termasuk rasio frame panel induk.
 * Hasil: `{ width, height, approx, frames: [{ panelId, frame, box }] }` (`frame` mulai 1, urut lembar).
 */
export async function sheetFrameBoxes(projectId, panelId, imageId) {
  const { project, panel, image } = findSubSheet(projectId, panelId, imageId);
  const frameRatio = panel.aspectRatio || project.settings.aspectRatio;
  const key = `${project.id}/${image.file}/${frameRatio}`;
  if (!frameBoxCache.has(key)) {
    const picture = await readSheet(project, image);
    const { cells, approx } = sheetCells(picture, image.storyboard, ratioValue(frameRatio));
    frameBoxCache.set(key, { width: picture.width, height: picture.height, approx, cells });
  }
  const { cells, ...size } = frameBoxCache.get(key);
  const frames = image.storyboard.panelIds.map((id, index) => ({ panelId: id, frame: index + 1, box: cells[index] })).filter((item) => item.box);
  return { ...size, frames };
}

/**
 * Pilih frame per sub (kontrak-sub-adegan.md bagian 13.6): frame lembar ini untuk satu sub adegan menjadi gambar aktif
 * sub itu. Potongan frame itu yang sudah ada dipakai lagi; bila belum ada, hanya frame itu yang dipotong. Berlaku juga
 * untuk sub yang gambar aktifnya hasil Tandai atau buatannya sendiri, karena Ay memilih sel ini sendiri; versi lamanya
 * tetap di deretan versi. `cropOf.sheetAt` diisi waktu pilih, supaya "Perbarui lembar dari gambar sub" (newestCrop)
 * memakai pilihan ini. Lembar induk dan sub lain tidak diubah.
 * Hasil: `{ panelId, imageId, cropped }` (`cropped`: potongan baru dibuat).
 */
export async function pickSheetFrame(projectId, panelId, imageId, subId) {
  const { project, scene, panel, image } = findSubSheet(projectId, panelId, imageId);
  const frame = image.storyboard.panelIds.indexOf(subId);
  if (frame < 0) throw new InputError('Sub adegan ini bukan frame lembar ini.');
  const sub = () => project.scenes.flatMap((item) => item.panels).find((item) => item.id === subId);
  const cropOf = () => sub()?.images.find((item) => item.cropOf?.imageId === imageId);
  if (!sub()) throw new NotFoundError('Sub adegan');
  const cropped = !cropOf();
  if (cropped) await cropSheetImage(projectId, panelId, imageId, { only: subId });
  // Dicek ulang sesudah memotong: sub atau potongannya bisa dihapus selama menunggu disk.
  const target = sub();
  const crop = cropOf();
  if (!target || !crop) throw new NotFoundError('Sub adegan');
  crop.cropOf.sheetAt = new Date().toISOString();
  target.activeImageId = crop.id;
  save(project);
  emitPanel(project, target);
  emit('projects', null);
  const which = image.variantOf ? `varian ${image.variantOf.index}` : 'lembar';
  log('info', `${scene.title} / ${panel.title}: frame ${frame + 1} ${which} dipakai sebagai gambar aktif ${target.title || 'sub adegan'}${cropped ? ' (dipotong baru)' : ''}.`, { projectId });
  return { panelId: subId, imageId: crop.id, cropped };
}

/**
 * Lembar induk disusun ulang dari gambar sub adegannya, tanpa generate (kontrak-sub-adegan.md bagian 10). Tiap sub
 * langsung (urut pohon, paling banyak SHEET_FRAMES_MAX) mengisi satu sel; sel sub tanpa gambar dibiarkan kosong. Gambar
 * tiap sub "terbaru, kecuali Tandai" (putusan Ay 28 Nov 2026): sub yang gambar aktifnya potongan memakai potongan dari
 * lembar terbaru (newestCrop); gambar aktif lain (hasil Tandai, generate di sub itu) dipakai apa adanya; tanpa gambar
 * aktif, versi terbarunya. Gambar yang dipakai sekaligus dijadikan gambar aktif sub. Hasilnya versi baru yang jadi
 * gambar aktif induk, dengan `composedOf` berisi sumber tiap sel dan `composedFit` cara menaruhnya. Bila lembar susunan
 * terbaru sudah memakai sumber, ukuran, dan cara yang sama, tidak ada versi baru (`unchanged`): lembar itu hanya
 * dijadikan gambar aktif lagi.
 * Hasil: `{ imageId, unchanged, frames, empty, over, moved }` (`over`: sub sesudah yang ke-SHEET_FRAMES_MAX, tidak
 * ikut; `moved`: sub yang gambar aktifnya dipindah).
 */
export async function composeSubSheet(projectId, panelId) {
  const read = () => {
    const { project, scene, panel } = findPanel(projectId, panelId);
    const subs = childrenOf(scene.panels, panelId);
    const frames = subs.slice(0, SHEET_FRAMES_MAX).map((sub) => {
      const active = activeImage(sub);
      return { sub, code: panelCode(scene.panels, sub), image: (active?.cropOf ? newestCrop(scene.panels, sub) : active) || sub.images.at(-1) || null };
    });
    const composedOf = frames.map(({ sub, image }) => (image ? { panelId: sub.id, imageId: image.id } : null));
    const grid = sheetGrid(frames.length);
    const ratio = panel.aspectRatio || project.settings.aspectRatio;
    const { width, height } = sheetSize(grid, ratio);
    const aspectRatio = `${width}:${height}`;
    return { project, scene, panel, subs, frames, composedOf, grid, ratio, aspectRatio, key: JSON.stringify([composedOf, aspectRatio, SHEET_FIT]) };
  };
  const result = ({ subs, frames, composedOf }, imageId, unchanged, moved) => ({
    imageId,
    unchanged,
    frames: frames.length,
    empty: composedOf.filter((item) => !item).length,
    over: subs.length - frames.length,
    moved: moved.length,
  });
  // Gambar yang mengisi sel dijadikan gambar aktif sub-nya. Hasil: sub yang gambar aktifnya berpindah.
  const settle = ({ frames }) => {
    const moved = frames.filter(({ sub, image }) => image && sub.activeImageId !== image.id);
    for (const { sub, image } of moved) sub.activeImageId = image.id;
    return moved.map(({ sub }) => sub);
  };
  const reuse = (now) => {
    const { project, panel } = now;
    const latest = panel.images.findLast((item) => item.composedOf);
    // Lembar tanpa `composedFit` (disusun sebelum cover) tidak pernah sama, jadi selalu disusun ulang.
    if (!latest || JSON.stringify([latest.composedOf, latest.parameters?.aspectRatio, latest.composedFit]) !== now.key) return null;
    const moved = settle(now);
    if (moved.length || panel.activeImageId !== latest.id) {
      panel.activeImageId = latest.id;
      save(project);
      for (const item of [panel, ...moved]) emitPanel(project, item);
      emit('projects', null);
    }
    return result(now, latest.id, true, moved);
  };

  const first = read();
  if (!first.subs.length) throw new InputError('Panel ini belum punya sub adegan, jadi tidak ada gambar sub untuk disusun.');
  if (!first.composedOf.some(Boolean)) {
    throw new InputError('Belum ada sub adegan yang punya gambar. Generate lembar storyboard atau gambar sub adegannya dulu.');
  }
  const same = reuse(first);
  if (same) return same;

  // Semua berkas dicek dari kepalanya dulu, supaya gambar yang tidak bisa dibaca ditolak sebelum ada yang disusun.
  const dir = imagesDir(projectId);
  const sources = [];
  const problems = [];
  for (const [index, { code, image }] of first.frames.entries()) {
    if (!image) continue;
    try {
      const bytes = await fsp.readFile(path.join(dir, image.file));
      pngInfo(bytes);
      sources.push({ index, code, bytes });
    } catch (err) {
      if (err.code === 'ENOENT') problems.push(`Sub adegan ${code}: berkas gambarnya tidak ada di folder proyek.`);
      else if (err instanceof PngError) problems.push(`Sub adegan ${code}: ${err.message}`);
      else throw err;
    }
  }
  if (problems.length) {
    throw new InputError(`Lembar belum bisa disusun. ${problems.join(' ')} Jadikan versi PNG yang bisa dibaca sebagai gambar aktif sub adegan itu, lalu coba lagi.`);
  }
  const { image: sheet, cells } = blankSheet(first.grid, first.ratio, first.frames.length);
  for (const { index, code, bytes } of sources) {
    try {
      placeFrame(sheet, cells[index], decodePng(bytes));
    } catch (err) {
      if (err instanceof PngError) throw new InputError(`Lembar belum bisa disusun. Sub adegan ${code}: ${err.message}`);
      throw err;
    }
    // shortcut: baca, skala, dan tulis PNG sinkron (sumber 2048 x 2048: 0,25 detik per gambar, 0,8 detik menulis lembar,
    // diukur 28 Nov) dengan jeda giliran per gambar; pindahkan ke worker thread bila server terasa diam.
    await new Promise((resolve) => setImmediate(resolve));
  }
  const id = newId('img');
  const file = `${id}.png`;
  const bytes = encodePng(sheet);
  await fsp.writeFile(path.join(dir, file), bytes, { flag: 'wx' });
  // Dicek ulang sesudah menulis: sub bisa dihapus, gambar aktifnya berganti, atau permintaan lain menyusun lembar yang
  // sama, selama menunggu disk.
  let now;
  try {
    now = read();
  } catch (err) {
    await trashImages(first.project, [{ file }]);
    throw err;
  }
  const again = now.key === first.key ? reuse(now) : null;
  if (again || now.key !== first.key) {
    await trashImages(now.project, [{ file }]);
    if (again) return again;
    throw new InputError('Gambar sub adegan berubah selagi lembar disusun. Tekan "Perbarui lembar dari gambar sub" lagi.');
  }
  const { project, scene, panel, frames, grid } = now;
  const used = frames.flatMap(({ image }) => (image ? [image] : []));
  const moved = settle(now);
  panel.images.push({
    id,
    file,
    bytes: bytes.length,
    model: null,
    modelName: 'Tanpa model',
    taskType: 'compose',
    // Ukuran lembar, bukan rasio sel: dipakai keterangan gambar, kartu canvas, dan pembanding `unchanged` di atas.
    parameters: { aspectRatio: now.aspectRatio },
    prompt: '',
    assetIds: [...new Set(used.flatMap((image) => image.assetIds || []))],
    outfitIds: Object.assign({}, ...used.map((image) => image.outfitIds || {})),
    referenceNodeIds: [],
    canvasId: null,
    nodeId: null,
    taskId: null,
    createdAt: new Date().toISOString(),
    cost: { quota: 'none', estimate: null, actual: null },
    storyboard: { panelIds: frames.map(({ sub }) => sub.id), frames: frames.length, ...grid, subs: true },
    composedOf: now.composedOf,
    composedFit: SHEET_FIT,
  });
  panel.activeImageId = id;
  save(project);
  for (const item of [panel, ...moved]) emitPanel(project, item);
  emit('projects', null);
  const shifted = moved.length ? ` Gambar aktif ${moved.length} sub adegan dipindah ke yang terbaru.` : '';
  log('info', `${scene.title} / ${panel.title}: lembar disusun dari gambar ${used.length} sub adegan (${file}), tanpa generate. Lembar ini jadi gambar aktif panel.${shifted}`, { projectId });
  return result(now, id, false, moved);
}

/**
 * Dipanggil antrean generate sesudah lembar tersimpan: lembar induk dipotong ke sub adegannya, lembar lama (frame dari
 * panel sejajar) disalin utuh. Gagal hanya dicatat, lembar aslinya sudah aman.
 */
export async function copySheetToFrames(projectId, panelId, imageId) {
  let subs = false;
  try {
    subs = Boolean(findPanel(projectId, panelId).panel.images.find((item) => item.id === imageId)?.storyboard?.subs);
    if (subs) {
      const ids = await cropSheetImage(projectId, panelId, imageId, { replaceCrops: true });
      if (ids.length) log('info', `Lembar storyboard dipotong menjadi gambar ${ids.length} sub adegan.`, { projectId });
      return;
    }
    const ids = await copySheetImage(projectId, panelId, imageId);
    if (ids.length) log('info', `Lembar storyboard juga dipasang di ${ids.length} panel frame lain.`, { projectId });
  } catch (err) {
    log('warn', subs ? `Lembar storyboard tidak bisa dipotong ke sub adegan: ${err.message}` : `Lembar storyboard tidak bisa dipasang di panel frame lain: ${err.message}`, { projectId });
  }
}

// ---------- Varian lembar storyboard (kontrak-sub-adegan.md bagian 13) ----------
// Satu kiriman membuat N lembar. Varian 1 memakai prompt apa adanya; varian 2 dan seterusnya mendapat arahan variasi
// (variantPrompt). Panel hanya punya satu job, jadi varian dikerjakan berurutan:
// `panel.variants = { batchId, total, done: [index], failed: [{ index, error }], cancelled? }` mencatat kelompoknya,
// `job.variant` dan `image.variantOf` (`{ batchId, index, total, directed }`) menandai job dan hasilnya; `directed`
// menandai kelompok berarahan variasi (kelompok lama tanpa isian ini berprompt sama). Varian tidak dipotong ke
// sub dan tidak menjadi gambar aktif sampai Ay menekan "Pakai lembar ini".

export const VARIANTS_MAX = 12;

/**
 * Arahan variasi varian 2 sampai VARIANTS_MAX, urut indeks (laporan Ay 29 Nov 2026: varian berprompt sama keluar
 * hampir identik, dan Codex tidak punya seed). `label` disalin di public/js/versi.js (VARIATION_LABELS).
 */
export const VARIATIONS = [
  { label: 'Kamera dari sisi berlawanan', text: 'Move the camera to the opposite side of the action in every frame, so each subject is seen from its other side.' },
  { label: 'Ukuran shot dan lensa ditukar', text: 'Swap the shot size in every frame: a wide frame becomes a close-up, a close frame becomes a wide shot, each with a different lens.' },
  { label: 'Blocking, pose, dan ekspresi baru', text: 'Restage every frame with new blocking: different body positions, poses, gestures, and facial expressions for the same action.' },
  { label: 'Aksen cahaya lain', text: 'Relight every frame within the same color grade: a different key light direction and a new accent, such as a rim light or a practical lamp in the set.' },
  { label: 'Kamera rendah, lensa lebar', text: 'Put the camera low and looking up in every frame, with a wider lens than written.' },
  { label: 'Kamera tinggi atau dari atas', text: 'Put the camera high and looking down, or straight overhead, in every frame, with a longer lens than written.' },
  { label: 'Lewat foreground, lensa panjang', text: 'Shoot every frame through something in the foreground (a shoulder, a prop, glass) with a long lens and shallow depth of field.' },
  { label: 'Komposisi tidak di tengah, arah hadap lain', text: 'Place every subject off-center with more empty space, and turn each subject to face a different direction with a different expression.' },
  { label: 'Sisi kamera lain, shot lebih rapat, ekspresi lain', text: 'Move the camera to another side, frame every shot tighter, and give each character a different facial expression.' },
  { label: 'Shot lebih lebar, kamera rendah, cahaya dari sisi lain', text: 'Frame every shot wider, put the camera low, and bring the accent light from the other side of the frame.' },
  { label: 'Sudut tinggi, pose baru, cahaya dari belakang', text: 'Use a high angle, new poses and blocking, and a backlight or partial silhouette accent within the same grade in every frame.' },
];

/**
 * Prompt varian ke-`index`: varian 1 persis `prompt`; varian berikutnya diawali arahan variasinya, sisa prompt (acuan,
 * grid, bar sinema, gaya) tidak berubah. Arahan ditaruh paling depan dan menyebut dirinya menang atas catatan shot per
 * frame, karena lembar menulis Shot, lensa, Depth, dan Light per frame yang selama ini diikuti model persis.
 */
export function variantPrompt(prompt, index) {
  if (index < 2) return prompt;
  const { text } = VARIATIONS[index - 2];
  return `Alternate take ${index} of this image: ${text} Keep each frame's story beat, action, characters, faces, wardrobe, color grade, frame grid, and letterbox bars as described below. Where this direction conflicts with a frame's shot, lens, depth, framing, pose, or light notes below, follow this direction.\n\n${prompt}`;
}

/** Prompt tanpa arahan variasi dari prompt varian ke-`index` (variantPrompt). */
const basePrompt = (prompt, index) => prompt.slice(variantPrompt('', index).length);

/** Sambungan baris log sesudah satu varian tersimpan (Topview dan Codex). */
export const VARIANT_KEPT = ' Belum dipotong ke sub adegan dan gambar aktif panel tidak berubah; pilih lewat "Pakai lembar ini".';

/** Jumlah varian dari badan permintaan: tanpa isian berarti 1. Selain bilangan bulat 1 sampai VARIANTS_MAX ditolak. */
export function checkVariantCount(value) {
  if (value === undefined) return 1;
  if (!Number.isInteger(value) || value < 1 || value > VARIANTS_MAX) {
    throw new InputError(`Jumlah varian harus bilangan bulat 1 sampai ${VARIANTS_MAX}.`);
  }
  return value;
}

/** Memasang job antre varian pertama dan mencatat kelompok baru di panel. `job`: job antre biasa, tanpa `variant`. */
export function startVariants(panelId, job, total) {
  if (checkVariantCount(total) < 2) throw new InputError('Kelompok varian butuh paling sedikit 2 varian.');
  const { panel } = locatePanel(panelId);
  const batchId = newId('vb');
  panel.variants = { batchId, total, done: [], failed: [] };
  return setPanelJob(panelId, { ...job, variant: { batchId, index: 1, total, directed: true } });
}

/**
 * Dipanggil antrean sesudah satu varian selesai (gambarnya sudah tersimpan) atau gagal dengan galat yang tidak
 * menghentikan kelompok (`failure`: pesan galatnya); hasilnya dicatat di `done` atau `failed`. Memasang job antre varian
 * berikutnya di panel dan mengembalikannya, atau mengosongkan job panel dan mengembalikan null bila kelompoknya habis,
 * dibatalkan, atau sudah diganti kelompok lain.
 */
export function nextVariant(panelId, job, failure = null) {
  let found;
  try {
    found = locatePanel(panelId);
  } catch {
    return null; // panel dihapus
  }
  const { project, panel } = found;
  const batch = panel.variants?.batchId === job.variant.batchId ? panel.variants : null;
  // Kelompoknya sudah diganti kelompok lain: job panel sekarang bukan milik job ini, jadi tidak disentuh.
  if (!batch && panel.job?.variant?.batchId !== job.variant.batchId) return null;
  if (batch && failure) batch.failed.push({ index: job.variant.index, error: failure });
  else if (batch) batch.done.push(job.variant.index);
  // Isian jalannya job (status, waktu, id pesanan, galat) tidak ikut ke varian berikutnya.
  const { status, startedAt, commandId, nodeId, taskId, stage, error, errorCode, ...rest } = job;
  const index = job.variant.index + 1;
  const next =
    batch && !batch.cancelled && index <= job.variant.total
      ? {
          ...rest,
          // Kelompok dari versi sebelum arahan variasi (tanpa `directed`) tetap berprompt sama sampai habis.
          prompt: job.variant.directed ? variantPrompt(basePrompt(job.prompt, job.variant.index), index) : job.prompt,
          status: 'queued',
          queuedAt: new Date().toISOString(),
          variant: { ...job.variant, index },
        }
      : null;
  panel.job = next;
  save(project);
  emitPanel(project, panel);
  return next;
}

/** Batal: varian yang belum berjalan di kelompok panel ini tidak dijalankan lagi. */
export function stopVariants(panelId) {
  const { project, panel } = locatePanel(panelId);
  if (!panel.variants || panel.variants.cancelled) return;
  panel.variants.cancelled = true;
  save(project);
  emitPanel(project, panel);
}

function findVariant(projectId, panelId, imageId) {
  const { project, scene, panel } = findPanel(projectId, panelId);
  const image = panel.images.find((item) => item.id === imageId);
  if (!image) throw new NotFoundError('Gambar');
  if (!image.variantOf) throw new InputError('Gambar ini bukan varian lembar storyboard.');
  return { project, scene, panel, image };
}

/**
 * "Pakai lembar ini": varian terpilih menjadi gambar aktif induk dan dipotong ke sub adegannya. Potongannya menjadi
 * gambar aktif sub kecuali gambar aktif sub itu hasil Tandai atau gambar buatannya sendiri (aturan potong otomatis,
 * kontrak bagian 11); potongan varian ini yang sudah ada dipakai lagi, tidak dipotong ulang. `usedAt` membuat potongan
 * varian terpilih dianggap paling baru oleh "Perbarui lembar dari gambar sub" (newestCrop). Lembar yang tidak bisa
 * dipotong (bukan PNG) tetap menjadi gambar aktif, dan alasannya dikembalikan di `problem`.
 * Hasil: `{ panelIds, problem }` (`panelIds`: sub yang gambar aktifnya menjadi potongan varian ini).
 */
export async function useSheetVariant(projectId, panelId, imageId) {
  const { project, scene, panel, image } = findVariant(projectId, panelId, imageId);
  const usedAt = new Date().toISOString();
  image.variantOf.usedAt = usedAt;
  panel.activeImageId = imageId;
  const subs = () => image.storyboard.panelIds.map((id) => scene.panels.find((item) => item.id === id)).filter(Boolean);
  const moved = [];
  for (const sub of subs()) {
    const crop = sub.images.find((item) => item.cropOf?.imageId === imageId);
    if (!crop) continue;
    crop.cropOf.sheetAt = usedAt;
    if (sub.activeImageId !== crop.id && (!sub.activeImageId || activeImage(sub)?.cropOf)) {
      sub.activeImageId = crop.id;
      moved.push(sub);
    }
  }
  save(project);
  for (const item of [panel, ...moved]) emitPanel(project, item);
  emit('projects', null);
  let problem = null;
  let cropped = [];
  try {
    cropped = await cropSheetImage(projectId, panelId, imageId, { replaceCrops: true });
  } catch (err) {
    if (!(err instanceof InputError) && !(err instanceof NotFoundError)) throw err;
    problem = err.message;
  }
  const using = subs().filter((sub) => activeImage(sub)?.cropOf?.imageId === imageId);
  log(
    problem ? 'warn' : 'info',
    `${scene.title} / ${panel.title}: varian ${image.variantOf.index} dari ${image.variantOf.total} dipakai sebagai lembar aktif. ${
      problem ? `Belum dipotong ke sub adegan: ${problem}` : `${cropped.length} potongan baru; gambar aktif ${using.length} sub adegan memakai potongannya.`
    }`,
    { projectId },
  );
  return { panelIds: using.map((sub) => sub.id), problem };
}

/**
 * "Hapus varian lain": varian lain di kelompok yang sama dipindah ke trash proyek; potongannya di sub adegan tidak ikut.
 * Ditolak selama kelompok itu masih dibuat. Bila gambar aktif induk ikut terhapus, varian yang disimpan menggantikannya.
 */
export async function deleteOtherVariants(projectId, panelId, imageId) {
  const { project, scene, panel, image } = findVariant(projectId, panelId, imageId);
  const { batchId } = image.variantOf;
  if (hasActiveJob(panel) && panel.job.variant?.batchId === batchId) {
    throw new InputError('Kelompok varian ini masih dibuat. Tunggu sampai selesai, atau batalkan sisanya dulu.');
  }
  const gone = panel.images.filter((item) => item.variantOf?.batchId === batchId && item.id !== imageId);
  if (!gone.length) return { deleted: 0 };
  await trashPanelImages(project, gone);
  panel.images = panel.images.filter((item) => !gone.includes(item));
  if (gone.some((item) => item.id === panel.activeImageId)) panel.activeImageId = imageId;
  save(project);
  emitPanel(project, panel);
  emit('projects', null);
  log('info', `${scene.title} / ${panel.title}: ${gone.length} varian lain dipindah ke trash, varian ${image.variantOf.index} disimpan.`, { projectId });
  return { deleted: gone.length };
}

const MARK_DECISIONS = ['used', 'kept'];

/** Keputusan Ay atas versi hasil tandai (kontrak-tandai.md bagian 3.4). "used" sekaligus mengaktifkan versi itu. */
export function decideMark(projectId, panelId, imageId, decision) {
  const { project, panel } = findPanel(projectId, panelId);
  const image = panel.images.find((item) => item.id === imageId);
  if (!image) throw new NotFoundError('Gambar');
  if (!image.mark) throw new InputError('Gambar ini bukan hasil tandai.');
  if (!MARK_DECISIONS.includes(decision)) throw new InputError('Keputusan harus "used" atau "kept".');
  Object.assign(image.mark, { decision, decidedAt: new Date().toISOString() });
  if (decision === 'used') panel.activeImageId = image.id;
  save(project);
  emitPanel(project, panel);
  return panel;
}

/** Gambar panel buatan Codex yang sudah diunggah ke canvas sebagai frame klip: node disimpan supaya tidak diunggah ulang. */
export function setPanelImageNode(panelId, imageId, { canvasId, nodeId }) {
  const { project, panel } = locatePanel(panelId);
  const image = panel.images.find((item) => item.id === imageId);
  if (!image) throw new NotFoundError('Gambar');
  Object.assign(image, { canvasId, nodeId });
  save(project);
  emitPanel(project, panel);
}

/**
 * Hasil cek kemiripan wajah satu gambar (kontrak-kemiripan-wajah.md bagian 6). Isian opsional di rekaman gambar; skema
 * proyek tidak naik versi. `updatedAt` proyek tidak diubah: ini hasil hitung, bukan suntingan Ay.
 */
export function setImageSimilarity(panelId, imageId, similarity) {
  const { project, panel } = locatePanel(panelId);
  const image = panel.images.find((item) => item.id === imageId);
  if (!image) throw new NotFoundError('Gambar');
  image.similarity = similarity;
  persist(project);
  emitPanel(project, panel);
}

// ---------- Draf tulisan Claude ----------
// Draf terpisah dari isian scene. Hanya applyDrafts yang menulis ke isian scene.

function emitDraft(project, scene) {
  emit('draft', { projectId: project.id, sceneId: scene.id, draft: scene.draft });
}

/** Menyimpan draf baru (menggantikan draf lama scene itu). `fields` sudah divalidasi pemanggil. */
export function setSceneDraft(projectId, sceneId, { jobId, requested, instruction, fields }) {
  const { project, scene } = findScene(projectId, sceneId);
  scene.draft = { id: newId('df'), jobId, createdAt: new Date().toISOString(), requested, instruction, fields };
  save(project);
  emitDraft(project, scene);
  return scene.draft;
}

const sceneText = (scene) => Object.fromEntries(['id', ...SCENE_FIELDS, 'draft'].map((key) => [key, scene[key]]));

/**
 * Terapkan atau buang draf (kontrak 4.6). Semua item dicek dulu; satu gagal
 * berarti tidak ada yang berubah. Isian yang berisi hanya diganti bila
 * `confirm[field]` sama dengan sha256 teksnya sekarang.
 */
export function applyDrafts(projectId, items) {
  const project = getProject(projectId);
  if (!Array.isArray(items) || !items.length) throw new InputError('Daftar draf yang diterapkan kosong.');
  const seen = new Set();
  const plans = items.map((item) => {
    checkObject(item, 'items');
    const { scene } = findScene(projectId, item.sceneId);
    if (seen.has(scene.id)) throw new InputError('Satu scene hanya boleh muncul sekali.');
    seen.add(scene.id);
    if (typeof item.draftId !== 'string') throw new InputError('draftId wajib diisi.');
    const fields = item.fields;
    if (!Array.isArray(fields) || new Set(fields).size !== fields.length || fields.some((field) => !SCENE_FIELDS.includes(field))) {
      throw new InputError('Daftar isian yang diterapkan tidak valid.');
    }
    const confirm = item.confirm === undefined ? {} : checkObject(item.confirm, 'confirm');
    return { scene, draftId: item.draftId, fields, confirm };
  });

  const stale = plans.filter((plan) => plan.scene.draft?.id !== plan.draftId).map((plan) => plan.scene.id);
  if (stale.length) throw new ConflictError('draft-stale', 'Draf sudah berganti atau sudah dibuang. Muat ulang draf.', { sceneIds: stale });

  const conflicts = [];
  for (const { scene, fields, confirm } of plans) {
    for (const field of fields) {
      if (!Object.hasOwn(scene.draft.fields, field)) throw new InputError(`Draf scene ini tidak berisi isian "${field}".`);
      const current = scene[field] ?? '';
      if (!current.trim()) continue;
      if (typeof confirm[field] !== 'string') conflicts.push({ sceneId: scene.id, field, reason: 'filled' });
      else if (confirm[field] !== sha256(current)) conflicts.push({ sceneId: scene.id, field, reason: 'changed' });
    }
  }
  if (conflicts.length) {
    throw new ConflictError('draft-conflict', 'Isian yang sudah berisi butuh konfirmasi sebelum diganti.', { conflicts });
  }

  for (const { scene, fields } of plans) {
    for (const field of fields) scene[field] = scene.draft.fields[field];
    scene.draft = null;
  }
  save(project);
  for (const { scene } of plans) emitDraft(project, scene);
  return plans.map(({ scene }) => sceneText(scene));
}

// ---------- Aset proyek (skema versi 4, docs/kontrak-aset.md) ----------

export const ASSET_KINDS = ['style', 'character', 'prop', 'environment', 'custom'];
export const ASSET_LIMITS = { name: 80, description: 600, prompt: 3500 };
export const MAX_ASSETS = 100;
export const MAX_ASSET_IMAGES = 12;
export const MAX_PANEL_ASSETS = 8;
export const UPLOAD_MAX_BYTES = 20 * 1024 * 1024;
const ASSET_FIELDS = ['kind', 'name', 'description', 'prompt', 'heightCm', 'weightKg'];
// Tinggi dan berat badan Karakter (kontrak-aset.md bagian 11): opsional, null atau tidak ada = tidak dipakai di prompt.
export const BODY_FIELDS = [
  { key: 'heightCm', label: 'Tinggi badan', unit: 'cm', min: 50, max: 250 },
  { key: 'weightKg', label: 'Berat badan', unit: 'kg', min: 20, max: 250 },
];
const EXTENSION_MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

export function findAsset(projectId, assetId) {
  const project = getProject(projectId);
  const asset = project.assets.find((item) => item.id === assetId);
  if (!asset) throw new NotFoundError('Aset');
  return { project, asset };
}

// Hanya aset yang berubah yang dikirim, bukan seluruh proyek (pola emitPanel).
function assetChanged(project, asset) {
  asset.updatedAt = new Date().toISOString();
  save(project);
  emit('asset', { projectId: project.id, id: asset.id, asset });
  return asset;
}

function checkAssetFields(input, allowed) {
  const extra = Object.keys(input).filter((key) => !allowed.includes(key));
  if (extra.length) throw new InputError(`Isian aset tidak dikenal: ${extra.join(', ')}.`);
  const out = {};
  if ('kind' in input) {
    if (!ASSET_KINDS.includes(input.kind)) throw new InputError(`Kategori aset harus salah satu dari ${ASSET_KINDS.join(', ')}.`);
    out.kind = input.kind;
  }
  if ('name' in input) {
    const name = typeof input.name === 'string' ? input.name.trim() : input.name;
    out.name = checkText(name, 'name', ASSET_LIMITS.name, { required: true });
  }
  for (const key of ['description', 'prompt']) {
    if (key in input) out[key] = checkText(input[key], key, ASSET_LIMITS[key]);
  }
  for (const { key, label, unit, min, max } of BODY_FIELDS) {
    if (!(key in input)) continue;
    const value = input[key];
    if (value !== null && !(Number.isInteger(value) && value >= min && value <= max)) {
      throw new InputError(`${label} harus bilangan bulat ${min} sampai ${max} ${unit}, atau kosong.`);
    }
    out[key] = value;
  }
  return out;
}

/** Tinggi dan berat badan hanya milik aset Karakter; `kind` = kategori sesudah perubahan ini. */
function checkBodyKind(kind, fields) {
  if (kind !== 'character' && BODY_FIELDS.some(({ key }) => fields[key] != null)) {
    throw new InputError('Tinggi dan berat badan hanya untuk aset Karakter.');
  }
}

function checkPanelAssetIds(project, value) {
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string') || new Set(value).size !== value.length) {
    throw new InputError('assetIds harus daftar id aset tanpa duplikat.');
  }
  if (value.length > MAX_PANEL_ASSETS) throw new InputError(`Maksimal ${MAX_PANEL_ASSETS} aset per panel.`);
  const unknown = value.filter((id) => !project.assets.some((asset) => asset.id === id));
  if (unknown.length) throw new InputError(`Aset tidak ada di proyek ini: ${unknown.join(', ')}.`);
  return [...value];
}

/**
 * Aset panel sesudah patch (keputusan Ay 24, kontrak-mention-wajah.md bagian 3):
 * aset yang disebut di prompt selalu ikut `assetIds`; sebutan baru menambahkan,
 * sebutan yang dihapus melepas aset itu kecuali `assetIds` di patch yang sama
 * memintanya tetap. Patch `assetIds` saja tidak boleh melepas aset yang masih
 * disebut. null = `assetIds` tidak berubah.
 */
function panelAssetIds(project, panel, patch, fields) {
  const explicit = 'assetIds' in patch ? checkPanelAssetIds(project, patch.assetIds) : null;
  const before = parseMentions(panel.prompt);
  const after = 'prompt' in fields ? parseMentions(fields.prompt) : before;
  const unknown = after.filter((id) => !project.assets.some((asset) => asset.id === id));
  if (unknown.length) throw new InputError(`Prompt menyebut aset yang tidak ada di proyek ini: ${unknown.join(', ')}.`);
  if ('prompt' in fields) checkOutfitMentions(project, panel.prompt, fields.prompt);
  if (!explicit && !('prompt' in fields)) return null;
  if (explicit && !('prompt' in fields)) {
    const kept = after.filter((id) => !explicit.includes(id)).map((id) => project.assets.find((asset) => asset.id === id).name);
    if (kept.length) throw new InputError(`Aset ${kept.join(', ')} masih disebut di prompt. Hapus sebutannya dulu.`);
  }
  const next = explicit ?? panel.assetIds.filter((id) => after.includes(id) || !before.includes(id));
  for (const id of after) if (!next.includes(id)) next.push(id);
  if (next.length > MAX_PANEL_ASSETS) throw new InputError(`Maksimal ${MAX_PANEL_ASSETS} aset per panel.`);
  return next;
}

/**
 * Token setelan di prompt (kontrak-busana.md 2.1): setelannya ada di aset itu, satu karakter satu setelan per panel,
 * dan setelan yang baru disebut sudah bergambar. Token lama yang versinya kemudian dihapus tidak menahan simpan
 * (ketikan lain di prompt itu tetap tersimpan); generate yang menahannya (status `outfit-no-image`).
 */
function checkOutfitMentions(project, beforePrompt, prompt) {
  const existing = new Set(outfitMentions(beforePrompt).map((item) => item.outfitId));
  const chosen = new Map();
  for (const { assetId, outfitId } of outfitMentions(prompt)) {
    const asset = project.assets.find((item) => item.id === assetId);
    const outfit = asset.outfits.find((item) => item.id === outfitId);
    if (!outfit) throw new InputError(`Prompt menyebut setelan yang tidak ada di aset ${asset.name}.`);
    if (!outfit.activeImageId && !existing.has(outfitId)) {
      throw new InputError(`Setelan "${outfit.name}" milik ${asset.name} belum punya gambar. Buat atau unggah gambarnya dulu.`);
    }
    if (chosen.has(assetId) && chosen.get(assetId) !== outfitId) throw new InputError(`${asset.name} disebut dengan dua setelan di panel ini. Pilih satu.`);
    chosen.set(assetId, outfitId);
  }
}

function checkImageRoom(asset) {
  if (asset.images.length >= MAX_ASSET_IMAGES) throw new InputError(`Maksimal ${MAX_ASSET_IMAGES} gambar per aset.`);
}

function pushAssetImage(asset, image) {
  asset.images.push({ ...image, createdAt: new Date().toISOString() });
  asset.activeImageId ??= image.id;
}

/** Gambar panel disalin (bukan dipindah), jadi aset tetap utuh bila gambar panelnya dihapus. */
async function copyPanelImage(project, asset, from) {
  pushAssetImage(asset, await copyPanelImageFile(project, from));
}

/** `pngJpegOnly`: gambar setelan dipasang ke kartu Topview, yang tidak menerima WebP. */
async function copyPanelImageFile(project, from, { pngJpegOnly = false } = {}) {
  checkObject(from, 'fromImage');
  const { panel } = findPanel(project.id, from.panelId);
  const image = panel.images.find((item) => item.id === from.imageId);
  if (!image) throw new NotFoundError('Gambar');
  // Gambar ber-bar sinema: yang disalin berkas aslinya, supaya acuan aset tidak membawa bar hitam ke generate berikutnya.
  const source = image.unboxedFile || image.file;
  const extension = path.extname(source).slice(1).toLowerCase();
  if (!EXTENSION_MIME[extension]) throw new InputError('Berkas gambar panel ini bukan PNG, JPEG, atau WebP.');
  if (pngJpegOnly && extension === 'webp') {
    throw new UploadError(415, 'Gambar setelan harus PNG atau JPEG (batas unggah Topview). Gambar panel ini WebP.');
  }
  const id = newId('ai');
  const file = `${id}.${extension}`;
  const target = path.join(assetsDir(project.id), file);
  await fsp.mkdir(assetsDir(project.id), { recursive: true });
  try {
    await fsp.copyFile(path.join(imagesDir(project.id), source), target, fs.constants.COPYFILE_EXCL);
  } catch (err) {
    if (err.code === 'ENOENT') throw new NotFoundError('Berkas gambar panel');
    throw err;
  }
  const { size } = await fsp.stat(target);
  return {
    id,
    file,
    mime: EXTENSION_MIME[extension],
    bytes: size,
    source: 'panel',
    from: { panelId: panel.id, imageId: image.id },
    originalName: null,
  };
}

/** Membuat aset. `fromImage: { panelId, imageId }` sekaligus menyalin gambar panel ("Jadikan aset"). */
export async function createAsset(projectId, input) {
  const project = getProject(projectId);
  const { fromImage, ...rest } = checkObject(input, 'aset');
  const fields = checkAssetFields(rest, ASSET_FIELDS);
  if (!fields.kind || fields.name === undefined) throw new InputError('Kategori dan nama aset wajib diisi.');
  checkBodyKind(fields.kind, fields);
  if (project.assets.length >= MAX_ASSETS) throw new InputError(`Maksimal ${MAX_ASSETS} aset per proyek.`);
  const now = new Date().toISOString();
  const asset = {
    id: newId('as'),
    kind: fields.kind,
    name: fields.name,
    description: fields.description ?? '',
    prompt: fields.prompt ?? '',
    images: [],
    activeImageId: null,
    faceImages: [],
    voice: null,
    outfits: [],
    mainOutfitId: null,
    job: null,
    draft: null,
    topview: {},
    createdAt: now,
    updatedAt: now,
    ...Object.fromEntries(BODY_FIELDS.filter(({ key }) => fields[key] != null).map(({ key }) => [key, fields[key]])),
  };
  if (fromImage !== undefined) await copyPanelImage(project, asset, fromImage);
  project.assets.push(asset);
  log('info', `Aset "${asset.name}" dibuat.`, { projectId });
  return assetChanged(project, asset);
}

export function updateAsset(projectId, assetId, patch) {
  const { project, asset } = findAsset(projectId, assetId);
  const { activeImageId, ...rest } = checkObject(patch, 'aset');
  const fields = checkAssetFields(rest, ASSET_FIELDS);
  checkBodyKind(fields.kind ?? asset.kind, fields);
  if (activeImageId !== undefined && !asset.images.some((image) => image.id === activeImageId)) throw new NotFoundError('Gambar aset');
  Object.assign(asset, fields);
  if (activeImageId !== undefined) asset.activeImageId = activeImageId;
  return assetChanged(project, asset);
}

/**
 * Hapus aset. Aset yang dipakai panel butuh `confirm`; dengan konfirmasi id-nya
 * dilepas dari panel itu. Kartu aset di canvas Topview tidak pernah dihapus (KA2).
 */
export async function deleteAsset(projectId, assetId, { confirm = false } = {}) {
  const { project, asset } = findAsset(projectId, assetId);
  if (asset.job && asset.job.status !== 'failed') throw new InputError('Aset ini sedang membuat gambar. Tunggu sampai selesai.');
  if (asset.outfits.some(hasActiveJob)) throw new InputError('Setelan aset ini sedang dibuat ulang. Tunggu sampai selesai, atau batalkan.');
  const mentioned = (panel) => parseMentions(panel.prompt).includes(assetId);
  const users = project.scenes.flatMap((scene) =>
    scene.panels
      .filter((panel) => panel.assetIds.includes(assetId) || mentioned(panel))
      .map((panel) => ({ sceneId: scene.id, panelId: panel.id, sceneTitle: scene.title, panelTitle: panel.title })),
  );
  // Prompt gerak dan Prompt adegan klip juga memegang token sejak Sempurnakan klip (kontrak-claude.md bagian 4.8).
  const clipMentions = (clip) => parseMentions(`${clip.prompt}\n${clip.scenePrompt || ''}`).includes(assetId);
  const clipUsers = project.scenes.flatMap((scene) =>
    (scene.clips || [])
      .filter(clipMentions)
      .map((clip) => ({ sceneId: scene.id, clipId: clip.id, sceneTitle: scene.title, clipTitle: clip.title })),
  );
  if ((users.length || clipUsers.length) && !confirm) {
    throw new ConflictError('asset-in-use', 'Aset ini dipakai di panel atau klip. Hapus lagi dengan konfirmasi untuk melepasnya.', { panels: users, clips: clipUsers });
  }
  // Sebutan @ aset yang dihapus, dengan atau tanpa setelan, menjadi nama aset biasa supaya kalimat prompt tetap utuh.
  const rewrittenPrompts = [];
  for (const scene of project.scenes) {
    for (const panel of scene.panels) {
      panel.assetIds = panel.assetIds.filter((id) => id !== assetId);
      if (!mentioned(panel)) continue;
      panel.prompt = panel.prompt.replace(MENTION_PATTERN, (token, id) => (id === assetId ? asset.name : token));
      rewrittenPrompts.push({ panelId: panel.id, prompt: panel.prompt });
    }
  }
  const rewrittenClips = [];
  for (const scene of project.scenes) {
    for (const clip of scene.clips || []) {
      if (!clipUsers.some((user) => user.clipId === clip.id)) continue;
      const named = (text) => text.replace(MENTION_PATTERN, (token, id) => (id === assetId ? asset.name : token));
      clip.prompt = named(clip.prompt);
      clip.scenePrompt = named(clip.scenePrompt || '');
      rewrittenClips.push({ clipId: clip.id, prompt: clip.prompt, scenePrompt: clip.scenePrompt });
    }
  }
  const outfitImages = asset.outfits.flatMap((outfit) => outfit.images);
  await trashImages(project, [...asset.images, ...asset.faceImages, ...outfitImages, ...(asset.voice?.audio ? [asset.voice.audio] : [])], assetsDir(project.id));
  project.assets = project.assets.filter((item) => item.id !== assetId);
  const lipSyncSceneIds = project.scenes.filter((scene) => scene.lipSync[assetId]).map((scene) => scene.id);
  const sections = detachSinger(project, assetId);
  save(project);
  emit('asset', { projectId, id: assetId, asset: null, detachedPanelIds: users.map((user) => user.panelId), rewrittenPrompts, rewrittenClips, lipSyncSceneIds });
  log('info', `Aset "${asset.name}" dihapus.`, { projectId });
  if (sections === null) return;
  emit('music', { projectId, changed: 'lyrics', music: project.music });
  if (sections.length) log('info', `Aset "${asset.name}" dilepas dari penyanyi lirik: ${sections.join(', ')}.`, { projectId });
}

export async function addAssetImageFromPanel(projectId, assetId, from) {
  const { project, asset } = findAsset(projectId, assetId);
  checkImageRoom(asset);
  await copyPanelImage(project, asset, from);
  return assetChanged(project, asset);
}

/** Jenis gambar dari byte awal. Hanya PNG dan JPEG, batas unggah Topview. */
export function detectUploadType(bytes) {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: 'image/png', extension: 'png' };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: 'image/jpeg', extension: 'jpg' };
  return null;
}

// Nama berkas kiriman hanya teks tampilan. Path berkas selalu buatan server.
function displayName(name) {
  if (typeof name !== 'string') return null;
  const base = name.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return base.slice(0, 120) || null;
}

function checkUpload(bytes) {
  if (!bytes.length) throw new InputError('Berkas kosong.');
  if (bytes.length > UPLOAD_MAX_BYTES) throw new UploadError(413, `Berkas lebih dari ${UPLOAD_MAX_BYTES / 1024 / 1024} MB.`);
  const type = detectUploadType(bytes);
  if (!type) throw new UploadError(415, 'Hanya gambar PNG atau JPEG yang bisa diunggah (batas unggah Topview).');
  return type;
}

/** Menulis berkas unggahan ke folder aset. Path selalu buatan server; id berawalan `ai_` supaya disajikan /asset-images. */
async function writeUpload(project, bytes, type, originalName) {
  const id = newId('ai');
  const file = `${id}.${type.extension}`;
  await fsp.mkdir(assetsDir(project.id), { recursive: true });
  await fsp.writeFile(path.join(assetsDir(project.id), file), bytes, { flag: 'wx' });
  return { id, file, mime: type.mime, bytes: bytes.length, originalName: displayName(originalName) };
}

export async function addAssetUpload(projectId, assetId, bytes, originalName) {
  const { project, asset } = findAsset(projectId, assetId);
  const type = checkUpload(bytes);
  checkImageRoom(asset);
  const image = await writeUpload(project, bytes, type, originalName);
  pushAssetImage(asset, { ...image, source: 'upload', from: null });
  return assetChanged(project, asset);
}

// ---------- Detail wajah aset Character (skema versi 6, kontrak-mention-wajah.md) ----------

// 4 detail wajah: 3 Character lengkap (1 + 4 gambar) masih muat di batas 16 acuan image_edit.
export const MAX_FACE_IMAGES = 4;

function findFace(projectId, assetId, faceImageId) {
  const found = findAsset(projectId, assetId);
  const face = found.asset.faceImages.find((item) => item.id === faceImageId);
  if (!face) throw new NotFoundError('Detail wajah');
  return { ...found, face };
}

export async function addFaceUpload(projectId, assetId, bytes, originalName) {
  const { project, asset } = findAsset(projectId, assetId);
  if (asset.kind !== 'character') throw new InputError('Detail wajah hanya untuk aset Karakter.');
  const type = checkUpload(bytes);
  if (asset.faceImages.length >= MAX_FACE_IMAGES) throw new InputError(`Maksimal ${MAX_FACE_IMAGES} detail wajah per karakter.`);
  const image = await writeUpload(project, bytes, type, originalName);
  asset.faceImages.push({ ...image, createdAt: new Date().toISOString() });
  return assetChanged(project, asset);
}

/** Berkas dipindah ke trash. Media node-nya di canvas tidak dihapus (KA2), hanya tidak dikirim lagi. */
export async function deleteFaceImage(projectId, assetId, faceImageId) {
  const { project, asset, face } = findFace(projectId, assetId, faceImageId);
  await trashImages(project, [face], assetsDir(project.id));
  asset.faceImages = asset.faceImages.filter((item) => item.id !== faceImageId);
  return assetChanged(project, asset);
}

/** Urutan baru detail wajah = urutan kirim ke Topview. `faceImageIds` harus berisi semua id, masing-masing sekali. */
export function orderFaceImages(projectId, assetId, faceImageIds) {
  const { project, asset } = findAsset(projectId, assetId);
  const current = asset.faceImages.map((item) => item.id);
  const valid =
    Array.isArray(faceImageIds) &&
    faceImageIds.length === current.length &&
    new Set(faceImageIds).size === current.length &&
    faceImageIds.every((id) => current.includes(id));
  if (!valid) throw new InputError('faceImageIds harus berisi semua id detail wajah aset ini, masing-masing sekali.');
  asset.faceImages = faceImageIds.map((id) => asset.faceImages.find((item) => item.id === id));
  return assetChanged(project, asset);
}

export async function deleteAssetImage(projectId, assetId, imageId) {
  const { project, asset } = findAsset(projectId, assetId);
  const image = asset.images.find((item) => item.id === imageId);
  if (!image) throw new NotFoundError('Gambar aset');
  await trashImages(project, [image], assetsDir(project.id));
  asset.images = asset.images.filter((item) => item.id !== imageId);
  if (asset.activeImageId === imageId) asset.activeImageId = asset.images.length ? asset.images[asset.images.length - 1].id : null;
  return assetChanged(project, asset);
}

/**
 * Menggabungkan `patch` ke pemetaan aset di satu canvas Topview (kontrak-aset.md
 * bagian 7). Hanya pemetaan yang disimpan; kartu di canvas tidak pernah dihapus.
 */
export function setAssetTopview(projectId, assetId, canvasId, patch) {
  const { project, asset } = findAsset(projectId, assetId);
  asset.topview[canvasId] = { ...asset.topview[canvasId], ...patch, syncedAt: new Date().toISOString() };
  return assetChanged(project, asset);
}

// ---------- Busana aset Karakter (skema versi 8, docs/kontrak-busana.md) ----------

export const OUTFIT_LIMITS = { name: 60, description: 600 };
// 6 setelan: menu @ untuk 5 member tetap pendek (RENCANA-BUSANA bagian 4).
export const MAX_OUTFITS = 6;
export const MAX_OUTFIT_IMAGES = 8;
const OUTFIT_FIELDS = ['name', 'description', 'activeImageId'];

function findOutfitAsset(projectId, assetId) {
  const found = findAsset(projectId, assetId);
  if (found.asset.kind !== 'character') throw new InputError('Setelan hanya untuk aset Karakter.');
  return found;
}

export function findOutfit(projectId, assetId, outfitId) {
  const found = findOutfitAsset(projectId, assetId);
  const outfit = found.asset.outfits.find((item) => item.id === outfitId);
  if (!outfit) throw new NotFoundError('Setelan');
  return { ...found, outfit };
}

/** Mencari setelan di semua proyek. Dipakai antrean Codex, yang hanya memegang id setelan. */
export function locateOutfit(outfitId) {
  for (const project of projects.values()) {
    for (const asset of project.assets) {
      const outfit = asset.outfits.find((item) => item.id === outfitId);
      if (outfit) return { project, asset, outfit };
    }
  }
  throw new NotFoundError('Setelan');
}

function checkOutfitFields(asset, input, self = null) {
  checkObject(input, 'setelan');
  const allowed = self ? OUTFIT_FIELDS : ['name', 'description'];
  const extra = Object.keys(input).filter((key) => !allowed.includes(key));
  if (extra.length) throw new InputError(`Isian setelan tidak dikenal: ${extra.join(', ')}.`);
  const out = {};
  if ('name' in input) {
    const name = checkText(typeof input.name === 'string' ? input.name.trim() : input.name, 'name', OUTFIT_LIMITS.name, { required: true });
    if (asset.outfits.some((item) => item !== self && item.name.toLowerCase() === name.toLowerCase())) {
      throw new InputError(`${asset.name} sudah punya setelan bernama "${name}".`);
    }
    out.name = name;
  }
  if ('description' in input) out.description = checkText(input.description, 'description', OUTFIT_LIMITS.description);
  return out;
}

// Perubahan setelan dikirim lewat event aset yang sudah ada (kontrak-busana.md bagian 3).
function outfitChanged(project, asset, outfit) {
  outfit.updatedAt = new Date().toISOString();
  return assetChanged(project, asset);
}

const panelsOf = (project) => project.scenes.flatMap((scene) => scene.panels.map((panel) => ({ scene, panel })));
const panelRef = ({ scene, panel }) => ({ sceneId: scene.id, panelId: panel.id, sceneTitle: scene.title, panelTitle: panel.title });

/** Panel yang akan memakai setelan utama aset ini di generate berikutnya: memilih asetnya tanpa setelan khusus. */
function panelsFollowingMain(project, asset) {
  return panelsOf(project)
    .filter(({ panel }) => panel.assetIds.includes(asset.id) && !(panel.prompt || '').includes(`@{${asset.id}/`))
    .map(panelRef);
}

export function createOutfit(projectId, assetId, input) {
  const { project, asset } = findOutfitAsset(projectId, assetId);
  const fields = checkOutfitFields(asset, input);
  if (fields.name === undefined) throw new InputError('Nama setelan wajib diisi.');
  if (asset.outfits.length >= MAX_OUTFITS) throw new InputError(`Maksimal ${MAX_OUTFITS} setelan per karakter.`);
  const now = new Date().toISOString();
  asset.outfits.push({
    id: newId('os'),
    name: fields.name,
    description: fields.description ?? '',
    images: [],
    activeImageId: null,
    job: null,
    topview: {},
    createdAt: now,
    updatedAt: now,
  });
  log('info', `Setelan "${fields.name}" dibuat untuk ${asset.name}.`, { projectId });
  return outfitChanged(project, asset, asset.outfits.at(-1));
}

export function updateOutfit(projectId, assetId, outfitId, patch) {
  const { project, asset, outfit } = findOutfit(projectId, assetId, outfitId);
  const fields = checkOutfitFields(asset, patch, outfit);
  if ('activeImageId' in patch && !outfit.images.some((image) => image.id === patch.activeImageId)) throw new NotFoundError('Versi setelan');
  Object.assign(outfit, fields);
  if ('activeImageId' in patch) outfit.activeImageId = patch.activeImageId;
  // Judul dan deskripsi kartu setelan di canvas diperbarui saat dipasang lagi.
  if ('name' in fields || 'description' in fields) markOutfitCardsStale(outfit);
  return outfitChanged(project, asset, outfit);
}

function markOutfitCardsStale(outfit) {
  for (const mapping of Object.values(outfit.topview)) if (mapping.nodeId) mapping.textStale = true;
}

/** Setelan utama (`null` = tanpa setelan). Balasan menyebut panel yang akan memakainya di generate berikutnya. */
export function setMainOutfit(projectId, assetId, outfitId) {
  const { project, asset } = findOutfitAsset(projectId, assetId);
  if (outfitId !== null) {
    const outfit = asset.outfits.find((item) => item.id === outfitId);
    if (!outfit) throw new NotFoundError('Setelan');
    if (!outfit.activeImageId) throw new InputError(`Setelan "${outfit.name}" belum punya gambar, jadi belum bisa jadi setelan utama.`);
  }
  asset.mainOutfitId = outfitId;
  assetChanged(project, asset);
  return { asset, followingPanels: panelsFollowingMain(project, asset) };
}

/**
 * Hapus setelan. Yang disebut panel butuh `confirm`; sebutannya menjadi karakter dengan setelan utama, supaya prompt
 * tidak kehilangan karakternya. Berkas versi ke trash; kartu di canvas tidak dihapus (KA2).
 */
export async function deleteOutfit(projectId, assetId, outfitId, { confirm = false } = {}) {
  const { project, asset, outfit } = findOutfit(projectId, assetId, outfitId);
  if (hasActiveJob(outfit)) throw new InputError('Setelan ini sedang dibuat ulang. Tunggu sampai selesai, atau batalkan.');
  const token = outfitToken(asset.id, outfit.id);
  const users = panelsOf(project).filter(({ panel }) => (panel.prompt || '').includes(token));
  if (users.length && !confirm) {
    throw new ConflictError('outfit-in-use', 'Setelan ini disebut di panel. Hapus lagi dengan konfirmasi; sebutannya berubah menjadi karakter dengan setelan utama.', {
      panels: users.map(panelRef),
    });
  }
  const rewrittenPrompts = users.map(({ panel }) => {
    panel.prompt = panel.prompt.split(token).join(mentionToken(asset.id));
    return { panelId: panel.id, prompt: panel.prompt };
  });
  await trashImages(project, outfit.images, assetsDir(project.id));
  asset.outfits = asset.outfits.filter((item) => item.id !== outfitId);
  if (asset.mainOutfitId === outfitId) asset.mainOutfitId = asset.outfits.find((item) => item.activeImageId)?.id ?? null;
  asset.updatedAt = new Date().toISOString();
  save(project);
  emit('asset', { projectId, id: asset.id, asset, rewrittenPrompts });
  log('info', `Setelan "${outfit.name}" milik ${asset.name} dihapus.`, { projectId });
  return { rewrittenPrompts };
}

// Job desain ulang yang aktif memesan satu tempat, supaya hasil Codex yang sudah jadi tidak dibuang karena versi penuh.
function checkOutfitImageRoom(outfit) {
  if (outfit.images.length + (hasActiveJob(outfit) ? 1 : 0) >= MAX_OUTFIT_IMAGES) {
    throw new InputError(`Maksimal ${MAX_OUTFIT_IMAGES} versi per setelan. Hapus versi yang tidak dipakai dulu.`);
  }
}

/** Versi pertama otomatis aktif; setelan pertama yang bergambar otomatis jadi setelan utama. */
function pushOutfitImage(asset, outfit, image) {
  outfit.images.push({ model: null, inputs: [], ...image, createdAt: new Date().toISOString() });
  outfit.activeImageId ??= image.id;
  asset.mainOutfitId ??= outfit.id;
}

export async function addOutfitUpload(projectId, assetId, outfitId, bytes, originalName) {
  const { project, asset, outfit } = findOutfit(projectId, assetId, outfitId);
  const type = checkUpload(bytes);
  checkOutfitImageRoom(outfit);
  const image = await writeUpload(project, bytes, type, originalName);
  pushOutfitImage(asset, outfit, { ...image, source: 'upload', from: null });
  return outfitChanged(project, asset, outfit);
}

export async function addOutfitImageFromPanel(projectId, assetId, outfitId, from) {
  const { project, asset, outfit } = findOutfit(projectId, assetId, outfitId);
  checkOutfitImageRoom(outfit);
  pushOutfitImage(asset, outfit, await copyPanelImageFile(project, from, { pngJpegOnly: true }));
  return outfitChanged(project, asset, outfit);
}

export async function deleteOutfitImage(projectId, assetId, outfitId, imageId) {
  const { project, asset, outfit } = findOutfit(projectId, assetId, outfitId);
  const image = outfit.images.find((item) => item.id === imageId);
  if (!image) throw new NotFoundError('Versi setelan');
  if (asset.mainOutfitId === outfit.id && outfit.activeImageId === imageId) {
    throw new InputError(`Versi ini dipakai setelan utama ${asset.name}. Pilih versi lain dulu, atau ganti setelan utama.`);
  }
  await trashImages(project, [image], assetsDir(project.id));
  outfit.images = outfit.images.filter((item) => item.id !== imageId);
  if (outfit.activeImageId === imageId) outfit.activeImageId = outfit.images.at(-1)?.id ?? null;
  return outfitChanged(project, asset, outfit);
}

/** Job desain ulang setelan (antrean Codex, yang hanya memegang id setelan). */
export function setOutfitJob(outfitId, job) {
  const { project, asset, outfit } = locateOutfit(outfitId);
  outfit.job = job;
  return outfitChanged(project, asset, outfit);
}

/** Hasil desain ulang yang berkasnya sudah ditulis ke folder assets/. Tempatnya sudah dipesan job (checkOutfitImageRoom). */
export function addOutfitImage(outfitId, image) {
  const { project, asset, outfit } = locateOutfit(outfitId);
  pushOutfitImage(asset, outfit, image);
  outfit.job = null;
  return outfitChanged(project, asset, outfit);
}

/** Pemetaan kartu setelan di satu canvas (pola setAssetTopview). Kartu tidak pernah dihapus. */
export function setOutfitTopview(projectId, assetId, outfitId, canvasId, patch) {
  const { project, asset, outfit } = findOutfit(projectId, assetId, outfitId);
  outfit.topview[canvasId] = { ...outfit.topview[canvasId], ...patch, syncedAt: new Date().toISOString() };
  return assetChanged(project, asset);
}

// ---------- Draf deskripsi aset dari Claude (pola draf scene) ----------

export const ASSET_DRAFT_FIELDS = ['description'];

export function setAssetDraft(projectId, assetId, { jobId, instruction, fields }) {
  const { project, asset } = findAsset(projectId, assetId);
  asset.draft = { id: newId('df'), jobId, createdAt: new Date().toISOString(), instruction, fields };
  assetChanged(project, asset);
  return asset.draft;
}

/** Terapkan atau buang draf aset. Isian yang berisi hanya diganti bila `confirm[field]` = sha256 teksnya sekarang. */
export function applyAssetDraft(projectId, assetId, input) {
  const { project, asset } = findAsset(projectId, assetId);
  const { draftId, fields } = checkObject(input, 'draf');
  if (typeof draftId !== 'string') throw new InputError('draftId wajib diisi.');
  if (!Array.isArray(fields) || new Set(fields).size !== fields.length || fields.some((field) => !ASSET_DRAFT_FIELDS.includes(field))) {
    throw new InputError('Daftar isian yang diterapkan tidak valid.');
  }
  const confirm = input.confirm === undefined ? {} : checkObject(input.confirm, 'confirm');
  if (asset.draft?.id !== draftId) throw new ConflictError('draft-stale', 'Draf sudah berganti atau sudah dibuang. Muat ulang draf.', { assetIds: [assetId] });
  const conflicts = [];
  for (const field of fields) {
    if (!Object.hasOwn(asset.draft.fields, field)) throw new InputError(`Draf aset ini tidak berisi isian "${field}".`);
    const current = asset[field] ?? '';
    if (!current.trim()) continue;
    if (typeof confirm[field] !== 'string') conflicts.push({ assetId, field, reason: 'filled' });
    else if (confirm[field] !== sha256(current)) conflicts.push({ assetId, field, reason: 'changed' });
  }
  if (conflicts.length) throw new ConflictError('draft-conflict', 'Isian yang sudah berisi butuh konfirmasi sebelum diganti.', { conflicts });
  for (const field of fields) asset[field] = asset.draft.fields[field];
  asset.draft = null;
  return assetChanged(project, asset);
}

// ---------- Klip video (skema versi 5, docs/kontrak-video.md) ----------
// Nilai `mode` dan kunci `params` mengikuti ejaan capabilities Topview. Kecocokannya dengan
// model diperiksa saat pratinjau (clip-plan.mjs), bukan saat simpan.

export const CLIP_MODES = ['image_to_video', 'text_to_video', 'video_edit'];
export const CLIP_PURPOSES = ['produksi', 'uji-lipsync'];
export const CLIP_TEMPOS = ['normal', 'lambat'];
export const CLIP_LIMITS = { title: 120, prompt: 3500, scenePrompt: 3500, model: 160 };
export const MAX_SCENE_CLIPS = 20;
export const MAX_CLIP_REFERENCES = 32;

export function findClip(projectId, clipId) {
  const project = getProject(projectId);
  for (const scene of project.scenes) {
    const clip = scene.clips.find((item) => item.id === clipId);
    if (clip) return { project, scene, clip };
  }
  throw new NotFoundError('Klip');
}

/** Mencari klip di semua proyek. Dipakai antrean video, yang hanya memegang id klip. */
export function locateClip(clipId) {
  for (const project of projects.values()) {
    for (const scene of project.scenes) {
      const clip = scene.clips.find((item) => item.id === clipId);
      if (clip) return { project, scene, clip };
    }
  }
  throw new NotFoundError('Klip');
}

function emitClip(project, scene, clip) {
  emit('clip', { projectId: project.id, sceneId: scene.id, id: clip.id, job: clip.job, videos: clip.videos, activeVideoId: clip.activeVideoId });
}

/** `{ panelId, imageId }` dari panel di scene yang sama, atau null. */
function checkFrame(scene, value, label) {
  if (value === null) return null;
  checkObject(value, label);
  const panel = scene.panels.find((item) => item.id === value.panelId);
  if (!panel) throw new InputError(`${label}: panel harus dari scene ini.`);
  if (!panel.images.some((image) => image.id === value.imageId)) throw new NotFoundError('Gambar');
  return { panelId: panel.id, imageId: value.imageId };
}

function checkReferences(project, value) {
  if (!Array.isArray(value) || value.length > MAX_CLIP_REFERENCES) {
    throw new InputError(`Acuan klip harus daftar, paling banyak ${MAX_CLIP_REFERENCES}.`);
  }
  return value.map((item) => {
    checkObject(item, 'references');
    if (typeof item.role !== 'string' || !/^[a-z_]{1,40}$/.test(item.role)) throw new InputError('Role acuan tidak valid.');
    if (typeof item.nodeId !== 'string' || !/^node_[A-Za-z0-9_-]{1,128}$/.test(item.nodeId)) throw new InputError('nodeId acuan tidak valid.');
    if (!project.settings.canvasId) throw new InputError('Pilih canvas dulu. Acuan dibaca dari canvas proyek.');
    const title = typeof item.title === 'string' ? item.title.slice(0, 200) : null;
    return { role: item.role, canvasId: project.settings.canvasId, nodeId: item.nodeId, title };
  });
}

function checkParams(value) {
  checkObject(value, 'params');
  const entries = Object.entries(value);
  if (entries.length > 20) throw new InputError('Parameter klip terlalu banyak.');
  for (const [key, item] of entries) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key)) throw new InputError(`Nama parameter "${key}" tidak valid.`);
    const okString = typeof item === 'string' && item.length <= 40;
    if (!(okString || typeof item === 'boolean' || Number.isFinite(item))) {
      throw new InputError(`Nilai parameter "${key}" harus angka, teks pendek, atau benar/salah.`);
    }
  }
  return { ...value };
}

export function addClip(projectId, sceneId, input = {}) {
  const { project, scene } = findScene(projectId, sceneId);
  checkObject(input, 'klip');
  if (scene.clips.length >= MAX_SCENE_CLIPS) throw new InputError(`Maksimal ${MAX_SCENE_CLIPS} klip per scene.`);
  const purpose = input.purpose ?? 'produksi';
  if (!CLIP_PURPOSES.includes(purpose)) throw new InputError('Tujuan klip harus produksi atau uji-lipsync.');
  // Lembar storyboard (grid beberapa frame) tidak pernah jadi frame klip baru: video akan mulai dari gambar grid
  // (laporan Ay 29 Nov 2026). Untuk lembar ada "Buat klip per sub" (addSubClips).
  const withImage = scene.panels.filter((panel) => panel.activeImageId && !isSheetPanel(panel));
  // Panel berikutnya yang belum jadi frame klip scene ini, supaya klip kedua tidak mengulang panel pertama.
  const framed = withImage.find((panel) => !scene.clips.some((clip) => clip.startFrame?.panelId === panel.id)) || withImage[0];
  // Mode dihitung dari frame yang sama (butir 14): wajah aset hanya terkirim di video_edit. `faceMode` dari klien.
  const faceMode = input.faceMode === true && framed && panelHasCharacter(project, framed);
  const mode = input.mode ?? (framed ? (faceMode ? 'video_edit' : 'image_to_video') : 'text_to_video');
  if (!CLIP_MODES.includes(mode)) throw new InputError(`Mode klip harus salah satu dari ${CLIP_MODES.join(', ')}.`);
  const clip = {
    id: newId('vc'),
    title: `Klip ${String(scene.clips.length + 1).padStart(2, '0')}`,
    mode,
    purpose,
    model: null,
    prompt: '',
    // Prompt adegan klip (Sempurnakan klip): bila terisi, menggantikan prompt panel frame dan deskripsi karakter.
    scenePrompt: '',
    // Tempo klip (kontrak-video.md butir 15): 'normal' (kecepatan nyata) atau 'lambat'.
    tempo: CLIP_TEMPOS.includes(input.tempo) ? input.tempo : 'normal',
    startFrame: mode !== 'text_to_video' && framed ? { panelId: framed.id, imageId: framed.activeImageId } : null,
    endFrame: null,
    references: [],
    params: {},
    videos: [],
    activeVideoId: null,
    job: null,
    lipSync: null,
  };
  scene.clips.push(clip);
  structureChanged(project);
  return clip;
}

/**
 * Satu klip per sub adegan lembar storyboard `panelId` (permintaan Ay 29 Nov 2026: "seharusnya dijalankan per scene"),
 * urut frame lembar. Judul = judul sub, frame awal = gambar aktif sub. `faceMode`: model video_edit menerima gambar
 * acuan (dihitung klien dari daftar model), jadi sub yang punya Karakter memakai `video_edit` supaya wajah aset
 * terkirim; selain itu `image_to_video`. Sub tanpa gambar dan sub di atas batas klip per scene dilewati dan disebut.
 * Klip lama tidak dihapus. Durasi tidak diisi: rencana memakai rekomendasi durasi (kontrak-video.md butir 15).
 */
export function addSubClips(projectId, sceneId, { panelId, faceMode = false } = {}) {
  const { project, scene } = findScene(projectId, sceneId);
  const sheetPanel = scene.panels.find((panel) => panel.id === panelId);
  if (!sheetPanel) throw new NotFoundError('Panel lembar');
  const sheet = sheetPanel.images.find((image) => image.id === sheetPanel.activeImageId)?.storyboard;
  const ids = sheet?.panelIds?.length ? sheet.panelIds : scene.panels.filter((panel) => panel.parentId === sheetPanel.id).map((panel) => panel.id);
  const subs = ids.map((id) => scene.panels.find((panel) => panel.id === id)).filter(Boolean);
  if (!subs.length) throw new InputError('Panel ini tidak punya sub adegan untuk dijadikan klip.');
  const made = [];
  const skipped = [];
  for (const sub of subs) {
    const label = sub.title || 'Tanpa judul';
    if (!sub.activeImageId) {
      skipped.push(`Sub "${label}" belum punya gambar, jadi dilewati.`);
      continue;
    }
    if (scene.clips.length >= MAX_SCENE_CLIPS) {
      skipped.push(`Sub "${label}" dilewati: scene sudah punya ${MAX_SCENE_CLIPS} klip (batas per scene).`);
      continue;
    }
    const clip = {
      id: newId('vc'),
      title: label.slice(0, CLIP_LIMITS.title),
      mode: faceMode && panelHasCharacter(project, sub) ? 'video_edit' : 'image_to_video',
      purpose: 'produksi',
      model: null,
      prompt: '',
      scenePrompt: '',
      tempo: 'normal',
      startFrame: { panelId: sub.id, imageId: sub.activeImageId },
      endFrame: null,
      references: [],
      params: {},
      videos: [],
      activeVideoId: null,
      job: null,
      lipSync: null,
    };
    scene.clips.push(clip);
    made.push(clip.id);
  }
  if (made.length) structureChanged(project);
  return { clipIds: made, skipped };
}

/** Panel yang gambar aktifnya lembar storyboard (grid beberapa frame). */
const isSheetPanel = (panel) => Boolean(panel.images.find((image) => image.id === panel.activeImageId)?.storyboard);
const panelHasCharacter = (project, panel) => (panel.assetIds || []).some((id) => project.assets.find((asset) => asset.id === id)?.kind === 'character');

export function updateClip(projectId, clipId, patch) {
  const { project, scene, clip } = findClip(projectId, clipId);
  checkObject(patch, 'klip');
  const allowed = ['title', 'mode', 'purpose', 'model', 'prompt', 'scenePrompt', 'tempo', 'startFrame', 'endFrame', 'references', 'params', 'activeVideoId'];
  const extra = Object.keys(patch).filter((key) => !allowed.includes(key));
  if (extra.length) throw new InputError(`Isian klip tidak dikenal: ${extra.join(', ')}.`);
  const next = pickStrings(patch, ['title', 'prompt', 'scenePrompt', 'model'], CLIP_LIMITS);
  if ('tempo' in patch) {
    if (!CLIP_TEMPOS.includes(patch.tempo)) throw new InputError('Tempo klip harus normal atau lambat.');
    next.tempo = patch.tempo;
  }
  if ('model' in next) next.model = next.model?.trim() || null;
  if ('mode' in patch) {
    if (!CLIP_MODES.includes(patch.mode)) throw new InputError(`Mode klip harus salah satu dari ${CLIP_MODES.join(', ')}.`);
    next.mode = patch.mode;
  }
  if ('purpose' in patch) {
    if (!CLIP_PURPOSES.includes(patch.purpose)) throw new InputError('Tujuan klip harus produksi atau uji-lipsync.');
    next.purpose = patch.purpose;
  }
  if ('startFrame' in patch) next.startFrame = checkFrame(scene, patch.startFrame, 'Frame awal');
  if ('endFrame' in patch) next.endFrame = checkFrame(scene, patch.endFrame, 'Frame akhir');
  if ('references' in patch) next.references = checkReferences(project, patch.references);
  if ('params' in patch) next.params = checkParams(patch.params);
  // Pilihan hasil yang dipakai boleh diganti kapan saja; isian lain dikunci selama klip dibuat (V1 butir 5).
  const editing = Object.keys(next).length > 0;
  if (editing && hasActiveJob(clip)) throw new InputError('Klip ini sedang dibuat. Tunggu sampai selesai sebelum mengubahnya.');
  if ('activeVideoId' in patch) {
    if (!clip.videos.some((video) => video.id === patch.activeVideoId)) throw new NotFoundError('Video');
    clip.activeVideoId = patch.activeVideoId;
  }
  Object.assign(clip, next);
  save(project);
  emitClip(project, scene, clip);
  return clip;
}

export function moveClip(projectId, clipId, direction) {
  const { project, scene, clip } = findClip(projectId, clipId);
  const index = scene.clips.indexOf(clip);
  const target = index + (direction < 0 ? -1 : 1);
  if (target < 0 || target >= scene.clips.length) return project;
  scene.clips.splice(index, 1);
  scene.clips.splice(target, 0, clip);
  return structureChanged(project);
}

/** Klip lokal dihapus; berkas videonya dipindah ke trash. Node di canvas Topview tidak pernah dihapus. */
export async function deleteClip(projectId, clipId) {
  const { project, scene, clip } = findClip(projectId, clipId);
  if (hasActiveJob(clip)) throw new InputError('Klip ini sedang dibuat. Tunggu sampai selesai.');
  await trashImages(project, clip.videos, videosDir(project.id));
  scene.clips = scene.clips.filter((item) => item.id !== clipId);
  return structureChanged(project);
}

export function setClipJob(clipId, job) {
  const { project, scene, clip } = locateClip(clipId);
  clip.job = job;
  save(project);
  emitClip(project, scene, clip);
  return clip;
}

export function addClipVideo(clipId, video) {
  const { project, scene, clip } = locateClip(clipId);
  clip.videos.push(video);
  clip.activeVideoId = video.id;
  clip.job = null;
  save(project);
  emitClip(project, scene, clip);
  emit('projects', null);
  return clip;
}

// ---------- Musik proyek (skema versi 7, docs/kontrak-musik.md) ----------

export const LYRICS_LIMITS = { sections: 60, lines: 80, label: 60, line: 300 };
export const MUSIC_LIMITS = { styles: 4000, theme: 300, tag: 40, tagCount: 20, model: 160, title: 120, references: 10, tracks: 50 };
const DRAFT_FLAGS = ['instrumental', 'enhancePrompt', 'singerMarkers'];

// Simpan teks yang diketik (lirik, draf) tidak lewat sini, supaya teks di klien tidak tertimpa (pola updateScene).
function musicChanged(project, changed) {
  save(project);
  emit('music', { projectId: project.id, changed, music: project.music });
}

/** Rekaman suara Karakter boleh jadi audio acuan hanya bila ada izinnya (RENCANA-MUSIK MU3 butir 7). */
export const hasUsableVoice = (asset) => Boolean(asset.kind === 'character' && asset.voice?.audio && asset.voice.consent);

function lyricText(value, max, where) {
  if (typeof value !== 'string' || !value.trim()) throw new InputError(`${where} tidak boleh kosong.`);
  const text = value.trim();
  if (text.length > max) throw new InputError(`${where} terlalu panjang (maksimal ${max} karakter).`);
  if (/[\r\n]/.test(text)) throw new InputError(`${where} harus satu baris.`);
  return text;
}

function checkSingers(project, value, where) {
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string') || new Set(value).size !== value.length) {
    throw new InputError(`${where}: penyanyi harus daftar tanpa duplikat.`);
  }
  if (value.includes(ALL_SINGERS)) {
    if (value.length > 1) throw new InputError(`${where}: "${ALL_SINGERS}" tidak digabung dengan penyanyi lain.`);
    return [ALL_SINGERS];
  }
  const unknown = value.filter((id) => !project.assets.some((asset) => asset.id === id && asset.kind === 'character'));
  if (unknown.length) throw new InputError(`${where}: penyanyi harus aset Karakter proyek ini (${unknown.join(', ')}).`);
  return [...value];
}

/** Menggantikan seluruh lirik lagu (kontrak 4.1). Id bagian dan baris yang sudah tersimpan dipertahankan. */
export function setLyrics(projectId, input) {
  const project = getProject(projectId);
  const { lyrics } = project.music;
  if (lyrics.lockedAt) throw new ConflictError('lyrics-locked', 'Lirik sudah dikunci. Buka kunci dulu untuk mengubahnya.');
  if (!Array.isArray(input) || input.length > LYRICS_LIMITS.sections) {
    throw new InputError(`Lirik harus daftar bagian, paling banyak ${LYRICS_LIMITS.sections}.`);
  }
  const known = new Set(lyrics.sections.flatMap((section) => [section.id, ...section.lines.map((line) => line.id)]));
  const used = new Set();
  // Waktu bagian (MU6) menunjuk id bagian, jadi id lama dipakai lagi; id asing atau ganda diganti id baru.
  const keepId = (id, prefix) => {
    const kept = typeof id === 'string' && id.startsWith(`${prefix}_`) && known.has(id) && !used.has(id) ? id : newId(prefix);
    used.add(kept);
    return kept;
  };
  const sections = input.map((item, index) => {
    const where = `Bagian ${index + 1}`;
    checkObject(item, where);
    const label = lyricText(item.label, LYRICS_LIMITS.label, `${where}: label`);
    if (/[\[\]]/.test(label)) throw new InputError(`${where}: label tidak boleh memuat kurung siku.`);
    const voiceAssetId = item.voiceAssetId ?? null;
    if (voiceAssetId !== null && !project.assets.some((asset) => asset.id === voiceAssetId && asset.kind === 'character')) {
      throw new InputError(`${where}: suara acuan harus aset Karakter proyek ini.`);
    }
    const lines = item.lines ?? [];
    if (!Array.isArray(lines) || lines.length > LYRICS_LIMITS.lines) {
      throw new InputError(`${where}: baris harus daftar, paling banyak ${LYRICS_LIMITS.lines}.`);
    }
    return {
      id: keepId(item.id, 'ls'),
      label,
      singers: checkSingers(project, item.singers ?? [], where),
      voiceAssetId,
      fromSceneId: project.scenes.some((scene) => scene.id === item.fromSceneId) ? item.fromSceneId : null,
      lines: lines.map((line, lineIndex) => {
        const lineWhere = `${where} baris ${lineIndex + 1}`;
        checkObject(line, lineWhere);
        const singers = line.singers ?? null;
        if (singers !== null && !singers.length) throw new InputError(`${lineWhere}: penyanyi baris harus kosong (ikut bagian) atau berisi.`);
        return {
          id: keepId(line.id, 'll'),
          text: lyricText(line.text, LYRICS_LIMITS.line, lineWhere),
          singers: singers === null ? null : checkSingers(project, singers, lineWhere),
        };
      }),
    };
  });
  lyrics.sections = sections;
  lyrics.sha = lyricsFingerprint(sections);
  const { bars } = project.music.timing;
  for (const id of Object.keys(bars)) if (!sections.some((section) => section.id === id)) delete bars[id];
  save(project);
  return lyrics;
}

export const TIMING_LIMITS = { tempoMin: 40, tempoMax: 240, bars: 256 };

/**
 * Tempo dan jumlah bar per bagian untuk perkiraan waktu (kontrak bagian 12). `bars` digabung per bagian, `null` kembali
 * ke bawaan. Tidak terhalang kunci lirik karena bukan isi lirik, dan tidak memancarkan event (isian yang diketik).
 */
export function updateMusicTiming(projectId, patch) {
  const project = getProject(projectId);
  checkObject(patch, 'perkiraan waktu');
  const extra = Object.keys(patch).filter((key) => !['tempo', 'bars'].includes(key));
  if (extra.length) throw new InputError(`Isian perkiraan waktu tidak dikenal: ${extra.join(', ')}.`);
  const whole = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  const { tempoMin, tempoMax, bars: maxBars } = TIMING_LIMITS;
  if ('tempo' in patch && patch.tempo !== null && !whole(patch.tempo, tempoMin, tempoMax)) {
    throw new InputError(`Tempo harus bilangan bulat ${tempoMin} sampai ${tempoMax} BPM, atau kosong.`);
  }
  const bars = 'bars' in patch ? Object.entries(checkObject(patch.bars, 'bars')) : [];
  for (const [, value] of bars) {
    if (value !== null && !whole(value, 1, maxBars)) throw new InputError(`Jumlah bar harus bilangan bulat 1 sampai ${maxBars}, atau kosong.`);
  }
  const { timing } = project.music;
  if ('tempo' in patch) timing.tempo = patch.tempo;
  for (const [id, value] of bars) {
    // Bagian bisa terhapus selagi angkanya menunggu tersimpan; id yang tidak ada di lirik dilewati.
    if (value === null || !project.music.lyrics.sections.some((section) => section.id === id)) delete timing.bars[id];
    else timing.bars[id] = value;
  }
  save(project);
  return timing;
}

/** Versi lagu yang dibuat dari lirik yang isinya sudah berbeda ("dari lirik versi lama"). */
export const staleTrackIds = (music) => music.tracks.filter((track) => track.lyricsSha && track.lyricsSha !== music.lyrics.sha).map((track) => track.id);

/** Kunci atau buka kunci lirik (kontrak 4.3). Versi lagu tidak pernah dihapus di sini. */
export function lockLyrics(projectId, locked) {
  const project = getProject(projectId);
  const { lyrics } = project.music;
  if (locked === Boolean(lyrics.lockedAt)) throw new InputError(locked ? 'Lirik sudah dikunci.' : 'Lirik tidak sedang dikunci.');
  if (locked && !lyrics.sections.length) throw new InputError('Lirik masih kosong. Tulis lirik dulu sebelum menguncinya.');
  lyrics.lockedAt = locked ? new Date().toISOString() : null;
  lyrics.sha = lyricsFingerprint(lyrics.sections);
  musicChanged(project, 'lyrics');
  return { lyrics, staleTrackIds: staleTrackIds(project.music) };
}

/**
 * Melepas aset yang dihapus dari lirik, draf, dan centang lip sync. Lirik terkunci tetap terkunci.
 * null = musik tidak berubah; selain itu label bagian lirik yang penyanyinya berubah.
 */
function detachSinger(project, assetId) {
  const { lyrics } = project.music;
  for (const scene of project.scenes) delete scene.lipSync[assetId];
  const sections = [];
  for (const section of lyrics.sections) {
    const lines = section.lines.filter((line) => line.singers?.includes(assetId));
    if (!section.singers.includes(assetId) && section.voiceAssetId !== assetId && !lines.length) continue;
    section.singers = section.singers.filter((id) => id !== assetId);
    if (section.voiceAssetId === assetId) section.voiceAssetId = null;
    for (const line of lines) {
      const rest = line.singers.filter((id) => id !== assetId);
      line.singers = rest.length ? rest : null;
    }
    sections.push(section.label);
  }
  const referenced = dropVoiceReference(project, assetId);
  return sections.length || referenced ? sections : null;
}

function checkReference(project, value) {
  if (value === null) return null;
  checkObject(value, 'reference');
  if (value.kind === 'unggah') {
    if (!project.music.references.some((item) => item.id === value.referenceId)) throw new NotFoundError('Audio acuan');
    return { kind: 'unggah', referenceId: value.referenceId };
  }
  if (value.kind !== 'karakter') throw new InputError('Jenis audio acuan harus unggah atau karakter.');
  const asset = project.assets.find((item) => item.id === value.assetId);
  if (asset?.kind !== 'character') throw new InputError('Suara acuan hanya dari aset Karakter proyek ini.');
  if (!hasUsableVoice(asset)) throw new InputError(`Karakter "${asset.name}" belum punya rekaman suara yang berizin.`);
  return { kind: 'karakter', assetId: asset.id };
}

/** Tag dirapikan: spasi dipadatkan, kosong dan duplikat (tanpa beda huruf besar) dibuang. Koma memisah tag di teks style. */
export function cleanTags(value) {
  if (!Array.isArray(value) || value.some((tag) => typeof tag !== 'string')) throw new InputError('Tag harus daftar teks.');
  const tags = [];
  for (const raw of value) {
    const tag = raw.replace(/\s+/g, ' ').trim();
    if (!tag || tags.some((item) => item.toLowerCase() === tag.toLowerCase())) continue;
    if (tag.includes(',')) throw new InputError(`Tag "${tag}" memuat koma. Pisahkan jadi dua tag.`);
    if (tag.length > MUSIC_LIMITS.tag) throw new InputError(`Tag "${tag}" terlalu panjang (maksimal ${MUSIC_LIMITS.tag} karakter).`);
    tags.push(tag);
  }
  if (tags.length > MUSIC_LIMITS.tagCount) throw new InputError(`Maksimal ${MUSIC_LIMITS.tagCount} tag.`);
  return tags;
}

/** Isian generate musik (kontrak bagian 5). Keberadaan model di Topview dicek saat kompilasi dan pratinjau. */
export function updateMusicDraft(projectId, patch) {
  const project = getProject(projectId);
  checkObject(patch, 'draf musik');
  const extra = Object.keys(patch).filter((key) => !['model', 'styles', 'theme', 'tags', 'reference', ...DRAFT_FLAGS].includes(key));
  if (extra.length) throw new InputError(`Isian draf musik tidak dikenal: ${extra.join(', ')}.`);
  const next = pickStrings(patch, ['model', 'styles', 'theme'], MUSIC_LIMITS);
  if ('model' in next) next.model = next.model?.trim() || null;
  if ('styles' in next) next.styles ??= '';
  if ('theme' in next) next.theme ??= '';
  if ('tags' in patch) next.tags = cleanTags(patch.tags);
  for (const key of DRAFT_FLAGS) {
    if (!(key in patch)) continue;
    if (typeof patch[key] !== 'boolean') throw new InputError(`Isian "${key}" harus benar atau salah.`);
    next[key] = patch[key];
  }
  if ('reference' in patch) next.reference = checkReference(project, patch.reference);
  Object.assign(project.music.draft, next);
  save(project);
  return project.music.draft;
}

/** Dipanggil sebelum berkas unggahan dibaca: 404 proyek dan batas jumlah lebih dulu. */
export function checkMusicRoom(projectId, list) {
  if (getProject(projectId).music[list].length < MUSIC_LIMITS[list]) return;
  throw new InputError(`Maksimal ${MUSIC_LIMITS[list]} ${list === 'tracks' ? 'versi lagu' : 'audio acuan'} per proyek.`);
}

/** `saved`: `{ id, file, mime, bytes, durationSec }` dari berkas yang sudah ditulis ke folder music/. */
export function addMusicReference(projectId, saved, originalName) {
  const project = getProject(projectId);
  const reference = { ...saved, originalName: displayName(originalName), clipStart: null, clipEnd: null, topview: {}, createdAt: new Date().toISOString() };
  project.music.references.push(reference);
  musicChanged(project, 'references');
  return reference;
}

export async function deleteMusicReference(projectId, referenceId) {
  const project = getProject(projectId);
  const { music } = project;
  const reference = music.references.find((item) => item.id === referenceId);
  if (!reference) throw new NotFoundError('Audio acuan');
  await trashImages(project, [reference], musicDir(project.id));
  music.references = music.references.filter((item) => item.id !== referenceId);
  if (music.draft.reference?.referenceId === referenceId) music.draft.reference = null;
  musicChanged(project, 'references');
  return music.draft;
}

function findTrack(project, trackId) {
  const track = project.music.tracks.find((item) => item.id === trackId);
  if (!track) throw new NotFoundError('Versi lagu');
  return track;
}

function trackTitle(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== 'string' || !value.trim()) throw new InputError('Judul versi lagu tidak boleh kosong.');
  const title = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (title.length > MUSIC_LIMITS.title) throw new InputError(`Judul versi lagu terlalu panjang (maksimal ${MUSIC_LIMITS.title} karakter).`);
  return title;
}

/** Versi lagu dari unggahan (kontrak bagian 7). `saved` dari saveAudioUpload. Tidak otomatis aktif. */
export function addUploadedTrack(projectId, saved, { title, originalName }) {
  const project = getProject(projectId);
  const { music } = project;
  const fromName = displayName(originalName)?.replace(/\.[^.]+$/, '').trim();
  const track = {
    ...saved,
    title: trackTitle(title, (fromName || `Lagu ${music.tracks.length + 1}`).slice(0, MUSIC_LIMITS.title)),
    source: 'unggah',
    request: null,
    lyricsSha: music.lyrics.sha,
    sectionTimes: {},
    taskId: null,
    outputIndex: null,
    estimate: null,
    actualCredits: null,
    ranges: {},
    cuts: {},
    singerCuts: {},
    createdAt: new Date().toISOString(),
  };
  music.tracks.push(track);
  musicChanged(project, 'tracks');
  return track;
}

export function updateTrack(projectId, trackId, patch) {
  const project = getProject(projectId);
  const track = findTrack(project, trackId);
  checkObject(patch, 'versi lagu');
  const extra = Object.keys(patch).filter((key) => key !== 'title');
  if (extra.length) throw new InputError(`Isian versi lagu tidak dikenal: ${extra.join(', ')}.`);
  if ('title' in patch) track.title = trackTitle(patch.title ?? '', track.title);
  musicChanged(project, 'tracks');
  return track;
}

/** Job generate lagu (kontrak 4.8), satu per proyek. Disimpan dan dipancarkan sebagai event `music` (`changed: "job"`). */
export function setMusicJob(projectId, job) {
  const project = getProject(projectId);
  project.music.job = job;
  musicChanged(project, 'job');
  return job;
}

/**
 * Versi lagu dari hasil generate Topview (kontrak 7 dan 4.8), satu per keluaran tugas, lalu job dikosongkan. Versi pertama
 * menjadi lagu aktif hanya bila proyek belum punya lagu aktif; selain itu Ay memilih sendiri.
 */
export function addTopviewTracks(projectId, outputs, { request, lyricsSha, taskId, estimate, actualCredits }) {
  const project = getProject(projectId);
  const { music } = project;
  const number = music.tracks.length + 1;
  const created = outputs.map(({ saved, outputIndex }) => ({
    ...saved,
    title: outputs.length > 1 ? `Lagu ${number} (hasil ${outputIndex + 1} dari ${outputs.length})` : `Lagu ${number}`,
    source: 'topview',
    request,
    lyricsSha,
    sectionTimes: {},
    taskId,
    outputIndex,
    estimate,
    actualCredits,
    ranges: {},
    cuts: {},
    singerCuts: {},
    createdAt: new Date().toISOString(),
  }));
  music.tracks.push(...created);
  if (!music.activeTrackId && created.length) music.activeTrackId = created[0].id;
  music.job = null;
  musicChanged(project, 'tracks');
  return created;
}

export function activateTrack(projectId, trackId) {
  const project = getProject(projectId);
  project.music.activeTrackId = findTrack(project, trackId).id;
  musicChanged(project, 'tracks');
  return project.music.activeTrackId;
}

/**
 * Berkas ke trash/. Ditolak bila klip dengan job aktif memakai potongan versi ini. Lagu aktif yang dihapus tidak
 * diganti versi lain, karena rentang scene disimpan per versi. Node canvas tidak pernah dihapus.
 */
export async function deleteTrack(projectId, trackId) {
  const project = getProject(projectId);
  const track = findTrack(project, trackId);
  const busy = project.scenes
    .flatMap((scene) => scene.clips)
    .filter((clip) => hasActiveJob(clip) && (clip.lipSync?.trackId === trackId || (clip.references || []).some((ref) => ref.origin?.trackId === trackId)));
  if (busy.length) throw new InputError(`Versi lagu ini dipakai ${busy.length} klip yang sedang dibuat. Tunggu klipnya selesai dulu.`);
  await trashImages(project, [track], musicDir(project.id));
  project.music.tracks = project.music.tracks.filter((item) => item.id !== trackId);
  if (project.music.activeTrackId === trackId) project.music.activeTrackId = null;
  musicChanged(project, 'tracks');
  return project.music;
}

const trackMs = (track) => Math.round(track.durationSec * 1000);

function checkMs(value, where) {
  if (!Number.isInteger(value) || value < 0) throw new InputError(`${where} harus bilangan bulat milidetik, 0 atau lebih.`);
  return value;
}

/**
 * Waktu mulai bagian lirik di satu versi lagu (MU6 butir 1), menggantikan semua waktu versi itu. Harus naik sesuai urutan
 * bagian dan di dalam lagu. Bagian tanpa waktu dibiarkan kosong, tidak ditebak.
 */
export function setSectionTimes(projectId, trackId, input) {
  const project = getProject(projectId);
  const track = findTrack(project, trackId);
  checkObject(input, 'waktu bagian');
  const { sections } = project.music.lyrics;
  const unknown = Object.keys(input).filter((id) => !sections.some((section) => section.id === id));
  if (unknown.length) throw new InputError(`Bagian lirik tidak ditemukan: ${unknown.join(', ')}.`);
  const times = {};
  let previous = null;
  for (const section of sections) {
    if (!(section.id in input) || input[section.id] === null) continue;
    const startMs = checkMs(input[section.id], `Waktu bagian "${section.label}"`);
    if (startMs >= trackMs(track)) throw new InputError(`Waktu bagian "${section.label}" melewati akhir lagu.`);
    if (previous && startMs <= previous.startMs) {
      throw new InputError(`Waktu bagian "${section.label}" harus sesudah "${previous.label}" (urutan bagian lirik).`);
    }
    times[section.id] = startMs;
    previous = { label: section.label, startMs };
  }
  track.sectionTimes = times;
  musicChanged(project, 'tracks');
  return track.sectionTimes;
}

/**
 * Rentang scene di satu versi lagu (RENCANA-MUSIK MU7 butir 1, diambil lebih dulu karena lirik turunan MU6 butuh rentang).
 * `null` menghapus rentang. Masalah antar scene (tumpang tindih, celah) dihitung saat dibaca di MU7.
 */
export function setSceneRange(projectId, trackId, sceneId, input) {
  const { project, scene } = findScene(projectId, sceneId);
  const track = findTrack(project, trackId);
  if (input === null) {
    delete track.ranges[scene.id];
  } else {
    checkObject(input, 'rentang');
    const startMs = checkMs(input.startMs, 'Mulai rentang');
    const endMs = checkMs(input.endMs, 'Selesai rentang');
    if (startMs >= endMs) throw new InputError('Selesai rentang harus sesudah mulainya.');
    if (endMs > trackMs(track)) throw new InputError('Rentang melewati akhir lagu.');
    track.ranges[scene.id] = { startMs, endMs };
  }
  musicChanged(project, 'tracks');
  return track.ranges[scene.id] ?? null;
}

/**
 * Rentang beberapa scene sekaligus di satu versi lagu (docs/kontrak-scene-lagu.md 3.4): semua tersimpan atau tidak sama
 * sekali, supaya menggeser satu batas (akhir A, awal B) tidak meninggalkan keadaan setengah. `null` menghapus.
 */
export function setSceneRanges(projectId, trackId, input) {
  const project = getProject(projectId);
  const track = findTrack(project, trackId);
  checkObject(input, 'rentang');
  const entries = Object.entries(input);
  if (!entries.length) throw new InputError('Daftar rentang kosong.');
  const titleOf = (sceneId) => project.scenes.find((scene) => scene.id === sceneId)?.title || 'Tanpa judul';
  const next = entries.map(([sceneId, value]) => {
    if (!project.scenes.some((scene) => scene.id === sceneId)) throw new InputError(`Scene tidak ditemukan: ${sceneId}.`);
    if (value === null) return [sceneId, null];
    const where = `Rentang "${titleOf(sceneId)}"`;
    checkObject(value, where);
    const startMs = checkMs(value.startMs, `${where}: mulai`);
    const endMs = checkMs(value.endMs, `${where}: selesai`);
    if (startMs >= endMs) throw new InputError(`${where}: selesai harus sesudah mulainya.`);
    if (endMs > trackMs(track)) throw new InputError(`${where} melewati akhir lagu.`);
    return [sceneId, { startMs, endMs }];
  });
  const sorted = next.filter(([, range]) => range).sort((a, b) => a[1].startMs - b[1].startMs);
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i][1].startMs < sorted[i - 1][1].endMs) {
      throw new InputError(`Rentang "${titleOf(sorted[i - 1][0])}" dan "${titleOf(sorted[i][0])}" tumpang tindih.`);
    }
  }
  for (const [sceneId, range] of next) {
    if (range) track.ranges[sceneId] = range;
    else delete track.ranges[sceneId];
  }
  musicChanged(project, 'tracks');
  return track.ranges;
}

/**
 * Simpan hasil susun scene dari lirik (server/scene-lagu-routes.mjs): urutan scene, scene baru, dan `fromSceneId` bagian.
 * Ditulis langsung, tidak lewat setLyrics, karena tautan boleh berubah saat lirik terkunci (kontrak-scene-lagu 1.4).
 */
export function commitArrangement(project) {
  for (const scene of project.scenes) normalizeScene(scene);
  structureChanged(project);
  emit('music', { projectId: project.id, changed: 'lyrics', music: project.music });
  return project;
}

/** Centang lip sync per karakter di scene (MU6 butir 4). Karakter yang bukan penyanyi di rentang scene hanya diperingatkan. */
function checkLipSync(project, value) {
  checkObject(value, 'lipSync');
  const out = {};
  for (const [assetId, checked] of Object.entries(value)) {
    if (checked !== true) throw new InputError('Centang lip sync hanya bernilai true; karakter yang tidak dicentang tidak dikirim.');
    if (!project.assets.some((asset) => asset.id === assetId && asset.kind === 'character')) {
      throw new InputError(`Lip sync hanya untuk aset Karakter proyek ini (${assetId}).`);
    }
    out[assetId] = true;
  }
  return out;
}

/** Panjang lagu untuk ringkasan: lagu aktif, atau angka yang diketik di Pengaturan bila belum ada lagu aktif. */
export function songDurationSec(project) {
  const active = project.music.tracks.find((track) => track.id === project.music.activeTrackId);
  return active?.durationSec ?? project.settings.songDurationSec;
}

// ---------- Suara acuan aset Karakter (MU11, kontrak-musik.md bagian 8) ----------

export const VOICE_LIMITS = { description: 300 };
// Teks pernyataan disimpan server, bukan dari klien, supaya isi izin yang tercatat selalu sama dan tidak kosong.
export const VOICE_CONSENT_TEXT =
  'Saya pemilik suara di rekaman ini, atau pemiliknya sudah mengizinkan rekaman ini dipakai sebagai acuan suara di proyek ini.';

function findCharacter(projectId, assetId) {
  const found = findAsset(projectId, assetId);
  if (found.asset.kind !== 'character') throw new InputError('Suara acuan hanya untuk aset Karakter.');
  return found;
}

const emptyVoice = () => ({ description: '', audio: null, consent: null });

/** Rekaman yang tidak lagi boleh jadi acuan dilepas dari draf musik. Mengembalikan true bila draf berubah. */
function dropVoiceReference(project, assetId) {
  const { draft } = project.music;
  if (draft.reference?.kind !== 'karakter' || draft.reference.assetId !== assetId) return false;
  draft.reference = null;
  return true;
}

/** Deskripsi suara dan centang izin. Mencabut izin tidak menghapus rekaman; rekaman hanya tidak bisa dipilih. */
export function setAssetVoice(projectId, assetId, patch) {
  const { project, asset } = findCharacter(projectId, assetId);
  checkObject(patch, 'suara acuan');
  const extra = Object.keys(patch).filter((key) => !['description', 'consent'].includes(key));
  if (extra.length) throw new InputError(`Isian suara acuan tidak dikenal: ${extra.join(', ')}.`);
  if ('consent' in patch && typeof patch.consent !== 'boolean') throw new InputError('Isian "consent" harus benar atau salah.');
  const description = 'description' in patch ? checkText(patch.description, 'description', VOICE_LIMITS.description).trim() : null;
  asset.voice ??= emptyVoice();
  if (description !== null) asset.voice.description = description;
  let draftChanged = false;
  if ('consent' in patch) {
    if (!patch.consent) {
      asset.voice.consent = null;
      draftChanged = dropVoiceReference(project, assetId);
    } else if (!asset.voice.consent) {
      asset.voice.consent = { confirmedAt: new Date().toISOString(), text: VOICE_CONSENT_TEXT };
    }
  }
  assetChanged(project, asset);
  if (draftChanged) emit('music', { projectId, changed: 'draft', music: project.music });
  return asset;
}

/** Dipanggil sebelum berkas dibaca: rekaman tanpa centang izin ditolak tanpa menyimpan apa pun. */
export function checkVoiceUpload(projectId, assetId) {
  const { asset } = findCharacter(projectId, assetId);
  if (!asset.voice?.consent) throw new InputError('Centang pernyataan izin pemilik suara dulu sebelum mengunggah rekaman.');
}

/** `saved` dari saveAudioUpload ke folder assets/. Rekaman lama (bila ada) pindah ke trash/. */
export async function setVoiceAudio(projectId, assetId, saved, originalName) {
  const { project, asset } = findCharacter(projectId, assetId);
  // Izin bisa dicabut selagi berkas masih diunggah.
  if (!asset.voice?.consent) throw new InputError('Izin pemilik suara dicabut selama unggah. Rekaman tidak disimpan.');
  if (asset.voice.audio) await trashImages(project, [asset.voice.audio], assetsDir(project.id));
  asset.voice.audio = { ...saved, originalName: displayName(originalName), createdAt: new Date().toISOString() };
  return assetChanged(project, asset);
}

export async function deleteVoiceAudio(projectId, assetId) {
  const { project, asset } = findCharacter(projectId, assetId);
  if (!asset.voice?.audio) throw new NotFoundError('Rekaman suara');
  await trashImages(project, [asset.voice.audio], assetsDir(project.id));
  asset.voice.audio = null;
  const draftChanged = dropVoiceReference(project, assetId);
  assetChanged(project, asset);
  if (draftChanged) emit('music', { projectId, changed: 'draft', music: project.music });
  return asset;
}
