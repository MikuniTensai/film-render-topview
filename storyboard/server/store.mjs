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
import { MENTION_PATTERN, mentionToken, outfitMentions, outfitToken, parseMentions } from './plan.mjs';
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
    ['canvasId', 'canvasName', 'model', 'aspectRatio', 'resolution', 'quality', 'stylePrompt', 'videoModel'],
    { stylePrompt: 2000, canvasName: 200, videoModel: 160 },
  );
  if ('videoModel' in next) next.videoModel = next.videoModel?.trim() || null;
  if ('songDurationSec' in patch) {
    const value = patch.songDurationSec;
    // Diketik Ay di Pengaturan (KV3). Batas atas hanya penjaga salah ketik.
    if (value !== null && !(Number.isInteger(value) && value >= 1 && value <= SONG_MAX_SEC)) {
      throw new InputError(`Panjang lagu harus bilangan bulat 1 sampai ${SONG_MAX_SEC} detik, atau kosong.`);
    }
    next.songDurationSec = value;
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
    assetIds: [],
    model: null,
  };
  scene.panels.push(panel);
  structureChanged(project);
  return panel;
}

export function updatePanel(projectId, panelId, patch) {
  const { project, panel } = findPanel(projectId, panelId);
  const fields = pickStrings(patch, ['title', 'prompt', 'aspectRatio', 'model'], { title: 120, prompt: 3500, model: 160 });
  const assetIds = panelAssetIds(project, panel, patch, fields);
  // Model panel (G1, skema v5): null atau kosong = ikut model proyek.
  // Keberadaannya di Topview diperiksa saat preview, bukan di sini.
  if ('model' in fields) fields.model = fields.model?.trim() || null;
  Object.assign(panel, fields);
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

export async function deletePanel(projectId, panelId) {
  const { project, scene, panel } = findPanel(projectId, panelId);
  if (hasActiveJob(panel)) throw new InputError('Panel ini sedang membuat gambar. Tunggu sampai selesai.');
  await trashPanelImages(project, panel.images);
  scene.panels = scene.panels.filter((item) => item.id !== panelId);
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
async function trashPanelImages(project, images) {
  await trashImages(project, images);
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
const ASSET_FIELDS = ['kind', 'name', 'description', 'prompt'];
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
  return out;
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
  const extension = path.extname(image.file).slice(1).toLowerCase();
  if (!EXTENSION_MIME[extension]) throw new InputError('Berkas gambar panel ini bukan PNG, JPEG, atau WebP.');
  if (pngJpegOnly && extension === 'webp') {
    throw new UploadError(415, 'Gambar setelan harus PNG atau JPEG (batas unggah Topview). Gambar panel ini WebP.');
  }
  const id = newId('ai');
  const file = `${id}.${extension}`;
  const target = path.join(assetsDir(project.id), file);
  await fsp.mkdir(assetsDir(project.id), { recursive: true });
  try {
    await fsp.copyFile(path.join(imagesDir(project.id), image.file), target, fs.constants.COPYFILE_EXCL);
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
  if (users.length && !confirm) {
    throw new ConflictError('asset-in-use', 'Aset ini dipakai di panel. Hapus lagi dengan konfirmasi untuk melepasnya dari panel itu.', { panels: users });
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
  const outfitImages = asset.outfits.flatMap((outfit) => outfit.images);
  await trashImages(project, [...asset.images, ...asset.faceImages, ...outfitImages, ...(asset.voice?.audio ? [asset.voice.audio] : [])], assetsDir(project.id));
  project.assets = project.assets.filter((item) => item.id !== assetId);
  const lipSyncSceneIds = project.scenes.filter((scene) => scene.lipSync[assetId]).map((scene) => scene.id);
  const sections = detachSinger(project, assetId);
  save(project);
  emit('asset', { projectId, id: assetId, asset: null, detachedPanelIds: users.map((user) => user.panelId), rewrittenPrompts, lipSyncSceneIds });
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
export const CLIP_LIMITS = { title: 120, prompt: 3500, model: 160 };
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
  const framed = scene.panels.find((panel) => panel.activeImageId);
  const mode = input.mode ?? (framed ? 'image_to_video' : 'text_to_video');
  if (!CLIP_MODES.includes(mode)) throw new InputError(`Mode klip harus salah satu dari ${CLIP_MODES.join(', ')}.`);
  const clip = {
    id: newId('vc'),
    title: `Klip ${String(scene.clips.length + 1).padStart(2, '0')}`,
    mode,
    purpose,
    model: null,
    prompt: '',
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

export function updateClip(projectId, clipId, patch) {
  const { project, scene, clip } = findClip(projectId, clipId);
  checkObject(patch, 'klip');
  const allowed = ['title', 'mode', 'purpose', 'model', 'prompt', 'startFrame', 'endFrame', 'references', 'params', 'activeVideoId'];
  const extra = Object.keys(patch).filter((key) => !allowed.includes(key));
  if (extra.length) throw new InputError(`Isian klip tidak dikenal: ${extra.join(', ')}.`);
  const next = pickStrings(patch, ['title', 'prompt', 'model'], CLIP_LIMITS);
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
