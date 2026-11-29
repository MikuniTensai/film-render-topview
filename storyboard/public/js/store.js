import { useEffect, useRef, useState } from '/vendor/preact-htm.js';
import { api } from './api.js';
import { resolveSelection } from './selection.js';
import { descendantIds } from './pohon.js';
import { pad2 } from './ui.js';
import { editTakesFaces } from './video-summary.js';

const state = {
  // Halaman yang sedang dibuka: menu proyek, atau satu tab di dalam satu proyek.
  route: { name: 'projects', projectId: null, tab: null },
  projects: { status: 'loading', list: [], templates: [], error: null },
  // Proyek yang sedang dibuka.
  loading: false,
  loadError: null,
  project: null,
  // Pilihan bersama semua tab proyek (DAFTAR SCENE, Scene, Galeri).
  selectedSceneId: null,
  selectedPanelId: null,
  // true setelah pengguna memilih scene atau panel; sebelum itu Galeri boleh memasang pilihan bawaannya.
  selectionPicked: false,
  log: [],
  models: { status: 'idle', list: [], error: null },
  // Model video dari capabilities hidup (docs/kontrak-video.md bagian 3); `readAt` untuk Pengaturan.
  videoModels: { status: 'idle', list: [], capabilityVersion: null, readAt: null, error: null },
  // Klip yang dibuka di tab Scene; null = panel terpilih yang tampil.
  selectedClipId: null,
  // id klip -> perkiraan kredit dari pratinjau terakhir (null = Topview tidak memberi angka).
  clipEstimates: {},
  // Koneksi Topview berlaku untuk semua proyek.
  topview: { checking: true, connected: false, credit: null, error: null },
  saveStatus: 'saved', // saved | saving | error
  notice: null, // { kind: 'info' | 'error', text }
  live: true, // sambungan event ke server
  // Satu dialog terbuka pada satu waktu:
  // { type: 'generate', panelIds } | { type: 'image', panelId, imageId } | { type: 'confirm', ... }
  dialog: null,
  // Claude Code di komputer ini (kontrak storyboard/docs/kontrak-claude.md).
  claude: { status: null, checking: false }, // status = jawaban GET /api/claude/status terakhir
  claudeJobs: {}, // id job -> snapshot terakhir
  sceneJobId: null, // job tulis scene terakhir untuk proyek yang dibuka
  claudeSeen: {}, // id job yang hasilnya sudah dibaca; Daftar scene tidak lagi menampilkan galatnya
  review: null, // { sceneIds: null | [id] }: layar tinjau draf di tab Scene; null = semua scene berdraf
  // Tandai bagian di tab Scene (docs/kontrak-tandai.md). `open`: { panelId, view: 'edit' | 'hasil', imageId } atau null.
  // `drafts`: id panel -> tanda yang belum dikirim, tetap ada saat mode ditutup. `notes`: id panel -> pesan sesudah memilih versi.
  tandai: { open: null, drafts: {}, notes: {} },
  // Tab Aset: saringan kategori ('all' atau nilai kind) dan aset yang dibuka di detail.
  assetKind: 'all',
  selectedAssetId: null,
  mountingAssets: {}, // id aset -> true selama POST assets/<id>/topview berjalan
  // Tab Musik (docs/kontrak-musik.md): jawaban GET /music terakhir. `songDurationSec` = durasi lagu aktif dari server.
  music: { status: 'idle', data: null, songDurationSec: null, error: null },
  musicModels: { status: 'idle', list: [], error: null },
  // GET /music/lyrics/compiled terakhir: teks yang akan dikirim ke model musik dan hitungannya.
  compiled: { status: 'idle', data: null, error: null },
  // Id gambar yang sedang atau menunggu diukur kemiripan wajahnya (event `similarity`, kontrak-kemiripan-wajah.md).
  similarityRunning: [],
};

const listeners = new Set();
let version = 0;

export function getState() {
  return state;
}

export function setState(patch) {
  Object.assign(state, patch);
  version += 1;
  for (const listener of listeners) listener();
}

function changed() {
  setState({});
}

export function useStore() {
  const [, rerender] = useState(0);
  const renderedVersion = useRef(version);
  renderedVersion.current = version;
  useEffect(() => {
    const listener = () => rerender((n) => n + 1);
    listeners.add(listener);
    // Efek berjalan setelah layar digambar. State yang berubah di sela itu
    // (misalnya proyek selesai dimuat) tidak boleh terlewat.
    if (renderedVersion.current !== version) listener();
    return () => listeners.delete(listener);
  }, []);
  return state;
}

/** `action`: { label, run } untuk satu tombol di pesan, misalnya Urungkan. */
export function notify(kind, text, action = null) {
  setState({ notice: { kind, text, action } });
}

export function clearNotice() {
  setState({ notice: null });
}

export function openDialog(dialog) {
  setState({ dialog });
}

export function closeDialog() {
  setState({ dialog: null });
}

/** Menjalankan aksi dan menampilkan kegagalannya sebagai pesan, bukan diam-diam. */
export async function attempt(action) {
  try {
    return await action();
  } catch (err) {
    notify('error', err.message);
    return undefined;
  }
}

// ---------- Alamat ----------

export const PROJECTS_HREF = '#/';

/** Alamat satu tab di proyek yang sedang dibuka. */
export function projectHref(tab, projectId = state.project?.id) {
  return `#/p/${projectId}/${tab}`;
}

export function imageUrl(image, projectId = state.project?.id) {
  return `/images/${projectId}/${image.file}`;
}

export function videoUrl(video, projectId = state.project?.id) {
  return `/videos/${projectId}/${video.file}`;
}

export function assetImageUrl(image, projectId = state.project?.id) {
  return `/asset-images/${projectId}/${image.file}`;
}

function base() {
  return `/api/projects/${state.project.id}`;
}

// ---------- Pencarian ----------

export function findScene(sceneId) {
  return state.project?.scenes.find((scene) => scene.id === sceneId) || null;
}

export function findPanel(panelId) {
  for (const scene of state.project?.scenes || []) {
    const panel = scene.panels.find((item) => item.id === panelId);
    if (panel) return { scene, panel };
  }
  return null;
}

export function findClip(clipId) {
  for (const scene of state.project?.scenes || []) {
    const clip = (scene.clips || []).find((item) => item.id === clipId);
    if (clip) return { scene, clip };
  }
  return null;
}

export function allImages() {
  const out = [];
  for (const scene of state.project?.scenes || []) {
    for (const panel of scene.panels) {
      for (const image of panel.images) out.push({ scene, panel, image });
    }
  }
  return out;
}

// ---------- Simpan tertunda ----------
// Ketikan langsung mengubah state lokal, lalu dikirim ke server setelah jeda.
// Patch yang belum terkirim disimpan per entitas supaya bisa ditempel ulang
// kalau server mengirim salinan proyek baru di tengah pengetikan. Alamat tujuan
// dibekukan saat patch dibuat, jadi tetap menuju proyek yang benar walaupun
// pengguna sudah pindah proyek sebelum jeda habis.

const SAVE_DELAY = 500;
const pending = new Map(); // key -> { path, patch, timer, apply }

// `done`: dipanggil dengan balasan server bila tidak ada patch lebih baru untuk entitas itu.
// `method` 'put' untuk rute yang menggantikan isi utuh (lirik): patch berikutnya menimpa kunci yang sama.
function queueSave(key, path, patch, apply, done = null, method = 'patch') {
  const entry = pending.get(key) || { path, patch: {}, timer: null, apply, done, method };
  Object.assign(entry.patch, patch);
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => sendSave(key), SAVE_DELAY);
  pending.set(key, entry);
  if (state.saveStatus !== 'saving') setState({ saveStatus: 'saving' });
}

async function sendSave(key, keepalive = false) {
  const entry = pending.get(key);
  if (!entry) return;
  clearTimeout(entry.timer);
  pending.delete(key);
  try {
    const result = await api[entry.method](entry.path, entry.patch, { keepalive });
    if (entry.done && !pending.has(key)) entry.done(result);
    if (!pending.size) setState({ saveStatus: 'saved' });
  } catch (err) {
    setState({ saveStatus: 'error' });
    notify('error', `Perubahan belum tersimpan: ${err.message}`);
  }
}

export async function flushSaves() {
  await Promise.all([...pending.keys()].map((key) => sendSave(key)));
}

// Batas browser untuk isi semua kiriman keepalive yang sedang berjalan.
const KEEPALIVE_LIMIT = 64 * 1024;

/** Halaman dimuat ulang, ditutup, atau disembunyikan (main.js): patch yang masih menunggu jeda dikirim sekarang. */
export function sendSavesNow() {
  let room = KEEPALIVE_LIMIT;
  for (const [key, entry] of [...pending]) {
    const size = new TextEncoder().encode(JSON.stringify(entry.patch)).length;
    // shortcut: patch yang tidak muat dikirim tanpa keepalive dan bisa terputus bila halaman ditutup;
    // pecah kirimannya bila isian sebesar itu jadi biasa.
    const keepalive = size <= room;
    if (keepalive) room -= size;
    sendSave(key, keepalive);
  }
}

/**
 * NiteMovie (src-tauri/src/main.rs) memanggil ini sebelum menutup jendela dan baru menutup sesudah fungsi ini kembali,
 * lalu menghentikan server. Karena itu kirimannya sinkron: saat fungsi ini selesai, server sudah menerima tiap patch.
 */
export function saveBeforeClose() {
  for (const [key, entry] of [...pending]) {
    clearTimeout(entry.timer);
    pending.delete(key);
    const xhr = new XMLHttpRequest();
    xhr.open(entry.method.toUpperCase(), entry.path, false);
    xhr.setRequestHeader('Content-Type', 'application/json');
    try {
      xhr.send(JSON.stringify(entry.patch));
    } catch {
      // Server tidak menjawab: jendela tetap ditutup, tetapi patch berikutnya tetap dicoba.
    }
  }
}

function reapplyPending() {
  for (const entry of pending.values()) entry.apply(entry.patch);
}

export function editScene(sceneId, patch) {
  const scene = findScene(sceneId);
  if (!scene) return;
  Object.assign(scene, patch);
  queueSave(`scene:${sceneId}`, `${base()}/scenes/${sceneId}`, patch, (p) => Object.assign(findScene(sceneId) || {}, p));
  changed();
}

export function editPanel(panelId, patch) {
  const found = findPanel(panelId);
  if (!found) return;
  Object.assign(found.panel, patch);
  const projectId = state.project.id;
  queueSave(
    `panel:${panelId}`,
    `${base()}/panels/${panelId}`,
    patch,
    (p) => Object.assign(findPanel(panelId)?.panel || {}, p),
    // Server menyinkronkan assetIds dari sebutan @ (kontrak-mention-wajah.md bagian 3); hasilnya yang dipakai.
    (result) => {
      const target = state.project?.id === projectId && findPanel(panelId)?.panel;
      if (target && result?.panel?.assetIds) {
        target.assetIds = result.panel.assetIds;
        changed();
      }
    },
  );
  changed();
}

export function editClip(clipId, patch) {
  const found = findClip(clipId);
  if (!found) return;
  Object.assign(found.clip, patch);
  queueSave(`clip:${clipId}`, `${base()}/clips/${clipId}`, patch, (p) => Object.assign(findClip(clipId)?.clip || {}, p));
  changed();
}

export function editSettings(patch) {
  const { id, settings } = state.project;
  Object.assign(settings, patch);
  queueSave(`settings:${id}`, `${base()}/settings`, patch, (p) => {
    if (state.project?.id === id) Object.assign(state.project.settings, p);
  });
  changed();
}

export function editTitle(title) {
  const { id } = state.project;
  state.project.title = title;
  if (title.trim()) {
    queueSave(`title:${id}`, base(), { title }, (p) => {
      if (state.project?.id === id) Object.assign(state.project, p);
    });
  }
  changed();
}

// ---------- Menu proyek ----------

export async function loadProjects() {
  try {
    const data = await api.get('/api/projects');
    setState({ projects: { status: 'ready', list: data.projects, templates: data.templates, error: null } });
  } catch (err) {
    setState({ projects: { ...state.projects, status: 'error', error: err.message } });
  }
}

/** `body` sesuai kontrak 4.3: title, template, brief, settings, dan scenes bila template "claude". */
export async function createProject(body) {
  const { projectId } = await api.post('/api/projects', body);
  return projectId;
}

export async function deleteProject(projectId) {
  await api.delete(`/api/projects/${projectId}`);
  await loadProjects();
}

// ---------- Proyek yang dibuka ----------

function applyProject(project) {
  state.project = project;
  reapplyPending();
  // Salinan dari server masih memuat scene, panel, dan klip yang menunggu dihapus. Yang sudah tidak ada di sana
  // (dihapus dari jendela lain) tidak perlu dikirim lagi.
  for (const [id, entry] of pendingDeletes) {
    if (entry.projectId === project.id && !hideDeleted(id, entry)) {
      clearTimeout(entry.timer);
      pendingDeletes.delete(id);
    }
  }
  settleSelection();
}

function settleSelection() {
  const selection = resolveSelection(state.project.scenes, state.selectedSceneId, state.selectedPanelId);
  state.selectedSceneId = selection.sceneId;
  state.selectedPanelId = selection.panelId;
  const clip = state.selectedClipId ? findClip(state.selectedClipId) : null;
  if (!clip || clip.scene.id !== selection.sceneId) state.selectedClipId = null;
  changed();
}

/** Membuka satu proyek. Perubahan proyek sebelumnya dikirim dulu supaya tidak tertinggal. */
export async function openProject(projectId) {
  await flushSaves();
  setState({
    loading: true,
    loadError: null,
    project: null,
    selectedSceneId: null,
    selectedPanelId: null,
    selectionPicked: false,
    log: [],
    models: { status: 'idle', list: [], error: null },
    videoModels: { status: 'idle', list: [], capabilityVersion: null, readAt: null, error: null },
    selectedClipId: null,
    clipEstimates: {},
    dialog: null,
    sceneJobId: null,
    review: null,
    tandai: { open: null, drafts: {}, notes: {} },
    assetKind: 'all',
    selectedAssetId: null,
    music: { status: 'idle', data: null, songDurationSec: null, error: null },
    musicModels: { status: 'idle', list: [], error: null },
    compiled: { status: 'idle', data: null, error: null },
    similarityRunning: [],
  });
  // Menyambung ke penulisan Claude yang masih berjalan setelah halaman dimuat ulang (activeJob).
  checkClaude();
  try {
    const [project, log] = await Promise.all([
      api.get(`/api/projects/${projectId}`),
      api.get(`/api/projects/${projectId}/log`),
    ]);
    // Pengguna bisa sudah pindah ke proyek lain selagi yang ini dimuat.
    if (state.route.projectId !== projectId) return;
    state.loading = false;
    state.log = log;
    applyProject(project);
    loadModels();
    loadMusic();
  } catch (err) {
    if (state.route.projectId !== projectId) return;
    setState({ loading: false, loadError: err.message });
  }
}

/** Mengambil ulang proyek yang sedang dibuka tanpa mengubah scene terpilih. */
export async function reloadProject() {
  const projectId = state.project?.id;
  if (!projectId) return;
  try {
    const project = await api.get(`/api/projects/${projectId}`);
    if (state.project?.id === projectId) applyProject(project);
  } catch (err) {
    notify('error', `Proyek tidak bisa dimuat ulang: ${err.message}`);
  }
}

export async function closeProject() {
  await flushSaves();
  setState({
    project: null,
    loading: false,
    loadError: null,
    selectedSceneId: null,
    selectedPanelId: null,
    selectionPicked: false,
    selectedClipId: null,
    log: [],
    dialog: null,
    sceneJobId: null,
    review: null,
    tandai: { open: null, drafts: {}, notes: {} },
  });
}

// Memilih scene, panel, atau klip menutup mode Tandai (tanda yang belum dikirim tetap tersimpan di `drafts`).
const tandaiClosed = () => ({ ...state.tandai, open: null });

/** Memilih scene juga menutup layar tinjau draf, supaya klik di Daftar scene selalu membuka scene itu. */
export function selectScene(sceneId) {
  setState({
    selectedSceneId: sceneId,
    selectedPanelId: findScene(sceneId)?.panels[0]?.id || null,
    selectedClipId: null,
    selectionPicked: true,
    review: null,
    tandai: tandaiClosed(),
  });
}

export function selectPanel(panelId, { picked = true } = {}) {
  const found = findPanel(panelId);
  if (found) {
    setState({ selectedSceneId: found.scene.id, selectedPanelId: panelId, selectedClipId: null, selectionPicked: picked, tandai: tandaiClosed() });
  }
}

export function selectClip(clipId) {
  const found = findClip(clipId);
  if (found) setState({ selectedSceneId: found.scene.id, selectedClipId: clipId, selectionPicked: true, review: null, tandai: tandaiClosed() });
}

async function structural(call) {
  await flushSaves();
  const result = await call();
  if (result?.project) applyProject(result.project);
  return result;
}

export async function addScene() {
  const result = await structural(() => api.post(`${base()}/scenes`));
  if (result?.sceneId) selectScene(result.sceneId);
}

export const moveScene = (sceneId, direction) =>
  structural(() => api.post(`${base()}/scenes/${sceneId}/move`, { direction }));
/** `parentId`: panel baru menjadi sub adegan panel itu (kontrak-sub-adegan.md bagian 2). */
export const addPanel = (sceneId, parentId = null) =>
  structural(() => api.post(`${base()}/scenes/${sceneId}/panels`, parentId ? { parentId } : undefined));
/** Panel baru dari adegan Claude yang dipilih Ay (kontrak-mention-wajah.md bagian 11), di akhir scene atau sebagai sub adegan. */
export const addPanelsFromClaude = (sceneId, items, parentId = null) =>
  structural(() => api.post(`${base()}/scenes/${sceneId}/panels`, { items, ...(parentId ? { parentId } : {}) }));

// ---------- Hapus scene, panel, dan klip dengan Urungkan ----------
// Scene, panel, atau klip langsung hilang dari layar, tetapi DELETE baru dikirim setelah jeda supaya bisa diurungkan:
// isinya gambar atau video yang dibuat dengan kredit. Catatannya di tingkat modul (seperti faceDeletes di
// aset-view.js), jadi penghapusan tetap terkirim walau tab atau proyeknya sudah ditinggalkan. Kalau aplikasi ditutup
// sebelum jeda habis, tidak ada yang terkirim dan scene, panel, atau klip itu masih ada saat proyek dibuka lagi.

export const DELETE_UNDO_MS = 10000;
const pendingDeletes = new Map(); // id scene, panel, atau klip -> { kind, projectId, path, text, action, timer, list, index, item }
const DELETABLE = {
  scene: { label: 'Scene', list: () => state.project.scenes },
  panel: { label: 'Panel', list: (id) => findPanel(id)?.scene.panels },
  clip: { label: 'Klip', list: (id) => findClip(id)?.scene.clips },
};

/** Mengeluarkan scene, panel, atau klip dari salinan proyek di layar dan mencatat tempatnya untuk Urungkan. false bila tidak ada. */
function hideDeleted(id, entry) {
  const list = DELETABLE[entry.kind].list(id);
  const index = list ? list.findIndex((item) => item.id === id) : -1;
  if (index < 0) return false;
  // Panel induk keluar bersama semua sub adegannya, yang di urutan pohon tepat sesudahnya (kontrak-sub-adegan.md 6).
  const count = entry.kind === 'panel' ? 1 + descendantIds(list, id).length : 1;
  const items = list.splice(index, count);
  Object.assign(entry, { list, index, item: items[0], items });
  return true;
}

// Alamat DELETE dibekukan di sini, seperti simpan tertunda, supaya tetap menuju proyek yang benar.
// `group` { text, action }: beberapa hapus sekaligus berbagi satu pesan dan satu Urungkan (deletePanels).
function deleteLater(kind, id, path, group = null) {
  const entry = { kind, projectId: state.project.id, path };
  if (!hideDeleted(id, entry)) return;
  // Klip tanpa judul disebut dengan nomornya, seperti di deretan "Klip 01, 02" tab Scene.
  const name = entry.item.title || (kind === 'clip' ? `Klip ${pad2(entry.index + 1)}` : 'Tanpa judul');
  entry.text = group?.text || `${DELETABLE[kind].label} "${name}" dihapus.`;
  entry.action = group?.action || { label: 'Urungkan', run: () => undoDelete(id) };
  entry.timer = setTimeout(() => attempt(() => sendDelete(id)), DELETE_UNDO_MS);
  pendingDeletes.set(id, entry);
  settleSelection();
  notify('info', entry.text, entry.action);
}

// Diekspor untuk Urungkan susun scene (scene-lagu-view.js), yang juga membatalkan hapus scene kosong yang belum terkirim.
export function undoDelete(id) {
  const entry = pendingDeletes.get(id);
  if (!entry) return;
  clearTimeout(entry.timer);
  pendingDeletes.delete(id);
  if (state.project?.id !== entry.projectId) return;
  entry.list.splice(entry.index, 0, ...entry.items);
  const found = entry.kind === 'panel' ? findPanel(id) : entry.kind === 'clip' ? findClip(id) : null;
  state.selectedSceneId = found ? found.scene.id : id;
  state.selectedPanelId = entry.kind === 'panel' ? id : null;
  state.selectedClipId = entry.kind === 'clip' ? id : null;
  settleSelection();
  // Pesan hanya memuat satu Urungkan: hapus sebelumnya yang masih menunggu mendapat gilirannya lagi.
  const earlier = [...pendingDeletes.values()].filter((item) => item.projectId === entry.projectId).at(-1);
  if (earlier) notify('info', earlier.text, earlier.action);
}

async function sendDelete(id) {
  const entry = pendingDeletes.get(id);
  // Begitu DELETE dikirim, Urungkan tidak berlaku lagi.
  if (state.notice?.action === entry.action) clearNotice();
  try {
    await flushSaves();
    const { project } = await api.delete(entry.path);
    pendingDeletes.delete(id);
    if (state.project?.id === entry.projectId) applyProject(project);
  } catch (err) {
    // Server menolak atau tidak menjawab: scene, panel, atau klip itu masih ada, jadi ditampilkan lagi.
    undoDelete(id);
    throw err;
  }
}

export const deleteScene = (sceneId) => deleteLater('scene', sceneId, `${base()}/scenes/${sceneId}`);
export const deletePanel = (panelId) => deleteLater('panel', panelId, `${base()}/panels/${panelId}`);

/** Beberapa panel sekaligus dengan satu Urungkan yang mengembalikan semuanya ke tempat masing-masing. */
export function deletePanels(panelIds, text = `${panelIds.length} panel dihapus.`) {
  if (panelIds.length === 1) return deletePanel(panelIds[0]);
  const action = {
    label: 'Urungkan',
    run: () => {
      // Dikembalikan dari yang terakhir disembunyikan, karena tempat tiap panel dicatat sesudah panel sebelumnya keluar.
      [...panelIds].reverse().forEach(undoDelete);
      if (state.notice?.action === action) clearNotice();
    },
  };
  for (const id of panelIds) deleteLater('panel', id, `${base()}/panels/${id}`, { text, action });
}
export const deleteClip = (clipId) => deleteLater('clip', clipId, `${base()}/clips/${clipId}`);

export async function setActiveImage(panelId, imageId) {
  const found = findPanel(panelId);
  if (!found) return;
  found.panel.activeImageId = imageId;
  changed();
  await api.patch(`${base()}/panels/${panelId}`, { activeImageId: imageId });
}

export const deleteImage = (panelId, imageId) => api.delete(`${base()}/panels/${panelId}/images/${imageId}`);
export const copySheetImage = (panelId, imageId) => api.post(`${base()}/panels/${panelId}/images/${imageId}/sheet-copies`);
export const cropSheetImage = (panelId, imageId) => api.post(`${base()}/panels/${panelId}/images/${imageId}/crops`);

// Cek kemiripan wajah (docs/kontrak-kemiripan-wajah.md bagian 7): hasilnya datang lewat event `panel`, tanpa kredit.
export const measureSimilarity = (panelId, imageId) => api.post(`${base()}/panels/${panelId}/images/${imageId}/similarity`);

export async function measureMissingSimilarity() {
  const { queued } = await api.post(`${base()}/similarity`);
  notify(
    'info',
    queued
      ? `${queued} gambar masuk antrean ukur kemiripan wajah. Hasilnya muncul di tiap gambar begitu selesai, tanpa kredit.`
      : 'Tidak ada gambar yang perlu diukur: semua gambar yang memakai Karakter berdetail wajah sudah punya hasil.',
  );
}

/** Lembar induk disusun ulang dari gambar aktif sub adegannya, tanpa generate (kontrak-sub-adegan.md bagian 10). */
export async function composeSubSheet(panelId) {
  const path = `${base()}/panels/${panelId}/sub-sheets`;
  await flushSaves(); // rasio panel yang baru diganti menentukan rasio sel, jadi harus sudah sampai di server
  return api.post(path);
}

export const cancelQueued = (panelId) => api.post(`${base()}/panels/${panelId}/cancel`);
export const resumeJob = (panelId) => api.post(`${base()}/panels/${panelId}/resume`);
// `withoutReferences`: panel yang Ay pilih "kirim tanpa acuan" (kontrak-aset.md 8.3). `variants` lebih dari 1: beberapa
// lembar storyboard (varian 2 dan seterusnya berarahan variasi) untuk dipilih (kontrak-sub-adegan.md bagian 13); 1 tidak dikirim, seperti sebelumnya.
const generateBody = (panelIds, withoutReferences, variants) => ({ panelIds, withoutReferences, ...(variants > 1 ? { variants } : {}) });
export const previewGeneration = (panelIds, withoutReferences = [], variants = 1) =>
  api.post(`${base()}/generate/preview`, generateBody(panelIds, withoutReferences, variants));
export const startGeneration = (panelIds, withoutReferences = [], variants = 1) =>
  api.post(`${base()}/generate`, generateBody(panelIds, withoutReferences, variants));
/** "Pakai lembar ini": varian jadi gambar aktif induk dan dipotong ke sub adegan. Hasil `{ panelIds, problem }`. */
export const useSheetVariant = (panelId, imageId) => api.post(`${base()}/panels/${panelId}/images/${imageId}/use`);
export const deleteOtherVariants = (panelId, imageId) => api.delete(`${base()}/panels/${panelId}/images/${imageId}/other-variants`);
/** Kotak frame lembar ber-sub, untuk thumbnail "Pilih frame per sub": `{ width, height, approx, frames }`. */
export const getSheetFrames = (panelId, imageId) => api.get(`${base()}/panels/${panelId}/images/${imageId}/frames`);
/** Frame lembar ini untuk sub `subId` jadi gambar aktif sub itu. Hasil `{ panelId, imageId, cropped }`. */
export const pickSheetFrame = (panelId, imageId, subId) => api.post(`${base()}/panels/${panelId}/images/${imageId}/frames/${subId}`);

// ---------- Tandai bagian (docs/kontrak-tandai.md) ----------

export const markFileUrl = (file, projectId = state.project?.id) => `/mark-files/${projectId}/${file}`;
const marksPath = (panelId, tail = '') => `${base()}/panels/${panelId}/marks${tail}`;

/** Batas, ukuran piksel gambar, dan Karakter beserta acuan yang akan dikirim (kontrak 3.1). */
export const getMarkOptions = (panelId, imageId) => api.get(marksPath(panelId, `/options?imageId=${encodeURIComponent(imageId)}`));
export const previewMark = async (panelId, body) => (await api.post(marksPath(panelId, '/preview'), body)).plan;

/** `body`: badan pratinjau ditambah `confirm: true` dan `planSha` (kontrak 3.3). Mengembalikan job-nya. */
export async function startMark(panelId, body) {
  const projectId = state.project.id;
  const { job } = await api.post(marksPath(panelId), body);
  const panel = state.project?.id === projectId && findPanel(panelId)?.panel;
  // Event `panel` bisa tiba lebih dulu dengan status yang lebih baru, jadi job dari balasan hanya dipasang bila
  // panel belum memuat job atau versi dari tanda ini.
  const markId = job.marks[0].id;
  const known = panel && (panel.job?.marks?.[0]?.id === markId || panel.images.some((image) => image.mark?.marks.some((mark) => mark.id === markId)));
  if (panel && !known) {
    panel.job = job;
    changed();
  }
  return job;
}

/** "Pakai versi N" (`used`, sekaligus mengaktifkan) atau "Tetap pakai versi lama" (`kept`), kontrak 3.4. */
export async function decideMark(panelId, imageId, decision) {
  const projectId = state.project.id;
  const { panel } = await api.post(marksPath(panelId, `/${imageId}/decision`), { decision });
  const target = state.project?.id === projectId && findPanel(panelId)?.panel;
  if (!target) return;
  // Hanya bagian yang juga dibawa event `panel`, supaya prompt yang sedang diketik tidak tertimpa.
  Object.assign(target, { job: panel.job, images: panel.images, activeImageId: panel.activeImageId });
  changed();
}

/** Draf Claude untuk instruksi tambahan satu tanda; hasilnya hanya di job, tidak tersimpan (pola outfit-text). */
export async function startMarkTextJob(body) {
  const { job } = await api.post(`${base()}/claude/mark-text`, body);
  trackJob(job);
  return job;
}

export function setTandai(patch) {
  setState({ tandai: { ...state.tandai, ...patch } });
}
// ---------- Klip video (docs/kontrak-video.md) ----------

export async function addClip(sceneId, body = {}) {
  // Server memilih frame dan modenya sekaligus; klien hanya memberi tahu apakah model video_edit menerima acuan wajah.
  const faceMode = editTakesFaces(state.videoModels.list, { model: null }, state.project.settings);
  const result = await structural(() => api.post(`${base()}/scenes/${sceneId}/clips`, { ...body, faceMode }));
  if (result?.clipId) selectClip(result.clipId);
  return result;
}
/**
 * Satu klip per sub adegan lembar `panelId` (kontrak-video.md butir 15). Sub berkarakter memakai "Edit dengan acuan" bila
 * model video_edit menerima gambar acuan, supaya wajah aset terkirim. Klip lama tidak dihapus; Ay diberi tahu.
 */
export async function addSubClips(sceneId, panelId) {
  const faceMode = editTakesFaces(state.videoModels.list, { model: null }, state.project.settings);
  const result = await structural(() => api.post(`${base()}/scenes/${sceneId}/sub-clips`, { panelId, faceMode }));
  if (result?.clipIds?.length) selectClip(result.clipIds[0]);
  const made = result?.clipIds?.length || 0;
  const skipped = result?.skipped || [];
  notify(
    made ? 'info' : 'error',
    [
      made ? `${made} klip dibuat, satu per sub adegan. Klip lama scene ini tetap ada; hapus yang tidak dipakai lagi, misalnya klip yang memakai lembar storyboard sebagai frame.` : 'Tidak ada klip yang dibuat.',
      ...skipped,
    ].join(' '),
  );
  return result;
}

export const moveClip = (clipId, direction) => structural(() => api.post(`${base()}/clips/${clipId}/move`, { direction }));
export const cancelQueuedClip = (clipId) => api.post(`${base()}/clips/${clipId}/cancel`);
export const resumeClip = (clipId) => api.post(`${base()}/clips/${clipId}/resume`);
export const getAudioNodes = () => api.get(`${base()}/audio-nodes`);

export async function setActiveVideo(clipId, videoId) {
  const found = findClip(clipId);
  if (!found) return;
  found.clip.activeVideoId = videoId;
  changed();
  await api.patch(`${base()}/clips/${clipId}`, { activeVideoId: videoId });
}

/** Pratinjau berbayar-nol: ketikan dikirim dulu supaya rencana server sama dengan yang tampil. */
export async function previewClips(clipIds) {
  await flushSaves();
  const data = await api.post(`${base()}/video/preview`, { clipIds });
  const estimates = { ...state.clipEstimates };
  for (const item of data.items) estimates[item.clipId] = item.estimate;
  setState({ clipEstimates: estimates });
  return data;
}
export const startClips = (clipIds, previewId) => api.post(`${base()}/video/generate`, { clipIds, previewId });

// Nama tampilan dari daftar model terakhir yang terbaca di sesi ini, supaya pemilih yang terkunci
// (daftar belum bisa dimuat) tetap menulis "GPT Image 2", bukan id mentahnya.
const modelNames = new Map();
const rememberNames = (list) => list.forEach((item) => modelNames.set(item.model, item.displayName));
export const modelName = (id) => modelNames.get(id) || id;

export async function loadVideoModels({ refresh = false } = {}) {
  const projectId = state.project?.id;
  if (!state.topview.connected || !state.project?.settings.canvasId) {
    setState({ videoModels: { status: 'idle', list: [], capabilityVersion: null, readAt: null, error: null } });
    return;
  }
  setState({ videoModels: { ...state.videoModels, status: 'loading', error: null } });
  try {
    const data = await api.get(`${base()}/video-models${refresh ? '?refresh=1' : ''}`);
    if (state.project?.id !== projectId) return;
    rememberNames(data.models);
    setState({ videoModels: { status: 'ready', list: data.models, capabilityVersion: data.capabilityVersion, readAt: new Date().toISOString(), error: null } });
  } catch (err) {
    if (state.project?.id !== projectId) return;
    setState({ videoModels: { ...state.videoModels, status: 'error', list: [], error: err.message } });
  }
}

export const createCanvas = (name) => api.post(`${base()}/canvases`, { name });
export const getCanvasLink = () => api.get(`${base()}/canvas-link`);

// ---------- Aset (docs/kontrak-aset.md) ----------

export function projectAssets() {
  return state.project?.assets || [];
}

export function findAsset(assetId) {
  return projectAssets().find((asset) => asset.id === assetId) || null;
}

/** Salinan aset dari server menggantikan yang lokal; ketikan yang belum terkirim ditempel ulang. */
function putAsset(asset) {
  const list = state.project.assets;
  const index = list.findIndex((item) => item.id === asset.id);
  if (index < 0) list.push(asset);
  else list[index] = asset;
  reapplyPending();
  changed();
}

// `rewrittenPrompts`: prompt panel yang sebutan aset ini diganti nama oleh server (kontrak-mention-wajah.md bagian 7).
// `rewrittenClips`: Prompt gerak klip yang sebutannya diganti nama dengan cara yang sama.
function dropAsset(assetId, rewrittenPrompts = [], rewrittenClips = []) {
  state.project.assets = state.project.assets.filter((asset) => asset.id !== assetId);
  for (const scene of state.project.scenes) {
    for (const panel of scene.panels) panel.assetIds = (panel.assetIds || []).filter((id) => id !== assetId);
  }
  for (const { panelId, prompt } of rewrittenPrompts) {
    const found = findPanel(panelId);
    if (found) found.panel.prompt = prompt;
  }
  for (const { clipId, prompt, scenePrompt } of rewrittenClips) {
    const found = findClip(clipId);
    if (found) Object.assign(found.clip, { prompt, ...(scenePrompt === undefined ? {} : { scenePrompt }) });
  }
  if (state.selectedAssetId === assetId) state.selectedAssetId = null;
  changed();
}

export function editAsset(assetId, patch) {
  const asset = findAsset(assetId);
  if (!asset) return;
  Object.assign(asset, patch);
  // Nama kosong ditolak server (400); disimpan lagi begitu ada isinya, seperti judul proyek.
  if (!('name' in patch) || patch.name.trim()) {
    queueSave(`asset:${assetId}`, `${base()}/assets/${assetId}`, patch, (p) => Object.assign(findAsset(assetId) || {}, p));
  }
  changed();
}

export function selectAsset(assetId) {
  setState({ selectedAssetId: assetId });
}

export function setAssetKind(assetKind) {
  setState({ assetKind });
}

/** Membuka satu aset di tab Aset (dari Galeri atau panel). */
export function openAsset(assetId) {
  setState({ selectedAssetId: assetId, assetKind: 'all', dialog: null });
  window.location.hash = projectHref('aset');
}

/** `body`: { kind, name, description?, fromImage? } (kontrak 2.1). */
export async function createAsset(body) {
  await flushSaves();
  const projectId = state.project.id;
  const { asset } = await api.post(`${base()}/assets`, body);
  if (state.project?.id === projectId) putAsset(asset);
  return asset;
}

/** Bila `makePrimary`, gambar yang baru masuk dijadikan gambar utama (aset yang sudah punya gambar). */
async function afterImageAdded(projectId, before, asset, makePrimary) {
  if (state.project?.id !== projectId) return asset;
  putAsset(asset);
  const added = asset.images.find((image) => !before.includes(image.id));
  if (makePrimary && added && asset.activeImageId !== added.id) {
    const { asset: updated } = await api.patch(`/api/projects/${projectId}/assets/${asset.id}`, { activeImageId: added.id });
    if (state.project?.id === projectId) putAsset(updated);
    return updated;
  }
  return asset;
}

export async function uploadAssetImage(assetId, file, { signal, makePrimary = false } = {}) {
  const projectId = state.project.id;
  const before = (findAsset(assetId)?.images || []).map((image) => image.id);
  const { asset } = await api.upload(`${base()}/assets/${assetId}/images?name=${encodeURIComponent(file.name)}`, file, signal);
  return afterImageAdded(projectId, before, asset, makePrimary);
}

export async function addAssetImageFromPanel(assetId, panelId, imageId, { makePrimary = false } = {}) {
  const projectId = state.project.id;
  const before = (findAsset(assetId)?.images || []).map((image) => image.id);
  const { asset } = await api.post(`${base()}/assets/${assetId}/images/from-panel`, { panelId, imageId });
  return afterImageAdded(projectId, before, asset, makePrimary);
}

// Detail wajah Karakter (docs/kontrak-mention-wajah.md bagian 4).
export async function uploadFaceImage(assetId, file, name = file.name) {
  const projectId = state.project.id;
  const { asset } = await api.upload(`${base()}/assets/${assetId}/faces?name=${encodeURIComponent(name)}`, file);
  if (state.project?.id === projectId) putAsset(asset);
  return asset;
}

export async function orderFaceImages(assetId, faceImageIds) {
  const { asset } = await api.post(`${base()}/assets/${assetId}/faces/order`, { faceImageIds });
  putAsset(asset);
}

export async function deleteFaceImage(assetId, faceImageId) {
  const { asset } = await api.delete(`${base()}/assets/${assetId}/faces/${faceImageId}`);
  putAsset(asset);
}

export async function setAssetPrimary(assetId, imageId) {
  const { asset } = await api.patch(`${base()}/assets/${assetId}`, { activeImageId: imageId });
  putAsset(asset);
}

export async function deleteAssetImage(assetId, imageId) {
  const { asset } = await api.delete(`${base()}/assets/${assetId}/images/${imageId}`);
  putAsset(asset);
}

/**
 * Pasang ke canvas proyek (kontrak 7.1). Galat Topview tetap tersimpan di pemetaan aset (`error`), jadi
 * kegagalan juga terlihat di status aset; galat lain (belum terhubung, canvas belum dipilih) dilempar.
 */
export async function mountAsset(assetId) {
  await flushSaves();
  const projectId = state.project.id;
  setState({ mountingAssets: { ...state.mountingAssets, [assetId]: true } });
  try {
    const { asset } = await api.post(`${base()}/assets/${assetId}/topview`);
    if (state.project?.id === projectId) putAsset(asset);
  } finally {
    const { [assetId]: _, ...rest } = state.mountingAssets;
    setState({ mountingAssets: rest });
  }
}

export async function refreshAssetTopview(assetId) {
  const { asset } = await api.post(`${base()}/assets/${assetId}/topview/refresh`);
  putAsset(asset);
}

/** Entri GET models untuk model panel ini (model panel, atau model proyek bila panel ikut proyek). */
export function modelForPanel(panel) {
  const id = panel.model || state.project?.settings.model;
  return state.models.list.find((item) => item.model === id) || null;
}

// ---------- Busana (docs/kontrak-busana.md bagian 3) ----------

const outfitPath = (assetId, outfitId = null, tail = '') => `${base()}/assets/${assetId}/outfits${outfitId ? `/${outfitId}` : ''}${tail}`;

/** Balasan `{ asset }` dipasang bila proyeknya masih yang dibuka. */
async function withAsset(request) {
  const projectId = state.project.id;
  const data = await request;
  if (state.project?.id === projectId && data.asset) putAsset(data.asset);
  return data;
}

// Prompt panel yang sebutan setelannya diganti server (hapus setelan yang dipakai, kontrak-busana 2.2).
function applyRewrittenPrompts(rewrittenPrompts = []) {
  for (const { panelId, prompt } of rewrittenPrompts) {
    const found = findPanel(panelId);
    if (found) found.panel.prompt = prompt;
  }
}

export const createOutfit = (assetId, body) => withAsset(api.post(outfitPath(assetId), body));
export const editOutfit = (assetId, outfitId, patch) => withAsset(api.patch(outfitPath(assetId, outfitId), patch));
/** Balasan membawa `followingPanels`: panel yang memakai setelan utama baru di generate berikutnya. */
export const setMainOutfit = (assetId, outfitId) => withAsset(api.patch(`${base()}/assets/${assetId}`, { mainOutfitId: outfitId }));
export const uploadOutfitImage = (assetId, outfitId, file) =>
  withAsset(api.upload(outfitPath(assetId, outfitId, `/images?name=${encodeURIComponent(file.name)}`), file));
export const outfitImageFromPanel = (assetId, outfitId, panelId, imageId) =>
  withAsset(api.post(outfitPath(assetId, outfitId, '/images/from-panel'), { panelId, imageId }));
export const deleteOutfitImage = (assetId, outfitId, imageId) => withAsset(api.delete(outfitPath(assetId, outfitId, `/images/${imageId}`)));
export const previewRedesign = async (assetId, outfitId, body) => (await api.post(outfitPath(assetId, outfitId, '/redesign/preview'), body)).plan;
// Job berikutnya tiba lewat event aset (kontrak-busana 6.4).
export const startRedesign = (assetId, outfitId, body) => api.post(outfitPath(assetId, outfitId, '/redesign'), body);
export const cancelRedesign = (assetId, outfitId) => withAsset(api.post(outfitPath(assetId, outfitId, '/redesign/cancel')));

/** `confirm`: setelan disebut panel; sebutannya menjadi karakter dengan setelan utama (kontrak-busana 2.2). */
export async function deleteOutfit(assetId, outfitId, { confirm = false } = {}) {
  const projectId = state.project.id;
  const data = await api.delete(outfitPath(assetId, outfitId, confirm ? '?confirm=1' : ''));
  if (state.project?.id === projectId) {
    applyRewrittenPrompts(data.rewrittenPrompts);
    changed();
  }
  return data;
}

/** Pasang kartu setelan ke canvas proyek. Tidak pernah otomatis sesudah ganti versi (keputusan Ay no. 38 butir 4). */
export async function mountOutfit(assetId, outfitId) {
  await flushSaves();
  setState({ mountingAssets: { ...state.mountingAssets, [outfitId]: true } });
  try {
    await withAsset(api.post(outfitPath(assetId, outfitId, '/topview')));
  } finally {
    const { [outfitId]: _, ...rest } = state.mountingAssets;
    setState({ mountingAssets: rest });
  }
}

/** Draf Claude untuk satu isian Busana; hasilnya hanya di job, tidak tersimpan (keputusan Ay no. 38 butir 2). */
export async function startOutfitTextJob(body) {
  const { job } = await api.post(`${base()}/claude/outfit-text`, body);
  trackJob(job);
  return job;
}

/** `confirm`: aset dipakai panel; server melepasnya dari panel itu (kontrak 2.3). */
export async function deleteAsset(assetId, { confirm = false } = {}) {
  await flushSaves();
  await api.delete(`${base()}/assets/${assetId}${confirm ? '?confirm=1' : ''}`);
  dropAsset(assetId);
}

// ---------- Topview ----------

export async function refreshTopview() {
  try {
    const status = await api.get('/api/topview/status');
    setState({ topview: { checking: false, error: null, ...status } });
  } catch (err) {
    setState({ topview: { checking: false, connected: false, credit: null, error: err.message } });
  }
}

export async function loadModels({ refresh = false } = {}) {
  // Daftar video dibaca bersama daftar gambar: pemicunya sama (canvas dipilih, Topview tersambung).
  loadVideoModels({ refresh });
  const projectId = state.project?.id;
  if (!state.topview.connected || !state.project?.settings.canvasId) {
    setState({ models: { status: 'idle', list: [], error: null } });
    return;
  }
  setState({ models: { ...state.models, status: 'loading', error: null } });
  try {
    const data = await api.get(`${base()}/models${refresh ? '?refresh=1' : ''}`);
    if (state.project?.id !== projectId) return;
    rememberNames(data.models);
    setState({ models: { status: 'ready', list: data.models, error: null } });
  } catch (err) {
    if (state.project?.id !== projectId) return;
    setState({ models: { status: 'error', list: [], error: err.message } });
  }
}

export function currentModel() {
  return state.models.list.find((item) => item.model === state.project?.settings.model) || null;
}

// ---------- Claude ----------
// Semua penulisan Claude berjalan sebagai job di server; layar hanya memegang snapshot terakhir.

export function trackJob(job) {
  // Job yang gagal seketika (mis. claude tidak terpasang) bisa tiba lewat SSE sebelum balasan POST yang masih "running".
  const known = state.claudeJobs[job.id];
  if (known && known.status !== 'running' && job.status === 'running') return;
  state.claudeJobs = { ...state.claudeJobs, [job.id]: job };
  if (job.kind === 'scenes' && job.projectId && job.projectId === state.project?.id) state.sceneJobId = job.id;
  changed();
}

export async function checkClaude() {
  setState({ claude: { ...state.claude, checking: true } });
  try {
    const status = await api.get('/api/claude/status');
    if (status.activeJob) trackJob(status.activeJob);
    setState({ claude: { status, checking: false } });
  } catch (err) {
    setState({ claude: { status: { state: 'unreachable', detail: err.message }, checking: false } });
  }
}

export async function refreshJob(jobId) {
  try {
    const { job } = await api.get(`/api/claude/jobs/${jobId}`);
    trackJob(job);
  } catch (err) {
    // Job hanya ada di memori server: setelah server dimulai ulang, job lama tidak dikenal lagi (404).
    const old = state.claudeJobs[jobId];
    if (err.status === 404 && old) {
      trackJob({ ...old, status: 'failed', error: { code: 'failed', message: err.message, detail: null, raw: null } });
    }
  }
}

export async function startSurveyJob(kind, answers) {
  const { job } = await api.post('/api/claude/survey', { kind, answers });
  trackJob(job);
  return job;
}

/** Isian yang belum terkirim disimpan dulu, supaya Claude membaca teks yang sama dengan yang tampil. */
export async function startSceneJob(request) {
  await flushSaves();
  const { job } = await api.post(`${base()}/claude/scenes`, request);
  trackJob(job);
  return job;
}

/** Deskripsi yang belum terkirim disimpan dulu, supaya Claude membaca teks yang sama dengan yang tampil. */
export async function startAssetDescriptionJob(assetId) {
  await flushSaves();
  const { job } = await api.post(`${base()}/claude/asset-description`, { assetId });
  trackJob(job);
  return job;
}

/** Job tulis deskripsi terakhir untuk aset ini, atau null. */
export function assetDescriptionJob(assetId) {
  const found = Object.values(state.claudeJobs).filter((job) => job.kind === 'asset-description' && job.assetId === assetId);
  return found.at(-1) || null;
}

/**
 * Terapkan (`discard` false) atau buang draf deskripsi aset. `confirm` memakai sidik teks yang sedang tampil,
 * setelah ketikan tertunda terkirim, jadi server menolak bila deskripsi berubah di tempat lain.
 */
export async function applyAssetDraft(assetId, draftId, discard = false) {
  await flushSaves();
  const projectId = state.project.id;
  const current = findAsset(assetId)?.description || '';
  const body = discard
    ? { draftId, fields: [] }
    : { draftId, fields: ['description'], confirm: { description: await sha256Hex(current) } };
  const { asset } = await api.post(`${base()}/assets/${assetId}/draft/apply`, body);
  if (state.project?.id === projectId) putAsset(asset);
  return asset;
}

export async function cancelJob(jobId) {
  try {
    const { job } = await api.post(`/api/claude/jobs/${jobId}/cancel`);
    trackJob(job);
  } catch (err) {
    if (err.code !== 'job-finished') throw err;
    await refreshJob(jobId);
  }
}

export function markJobSeen(jobId) {
  if (jobId && !state.claudeSeen[jobId]) setState({ claudeSeen: { ...state.claudeSeen, [jobId]: true } });
}

/** Membuka layar tinjau draf di tab Scene. */
export function openReview(sceneIds = null) {
  setState({ review: { sceneIds }, dialog: null });
  if (state.route.tab !== 'scene') window.location.hash = projectHref('scene');
}

export function closeReview() {
  setState({ review: null });
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Terapkan atau buang draf (kontrak 4.6). `items`: { sceneId, draftId, fields, shown } dengan `shown` =
 * teks isian berisi yang dilihat Ay untuk tiap field yang diganti; sidiknya menjadi `confirm`.
 * Ketikan yang tertunda dikirim dulu, jadi teks yang tampil sama dengan teks di server.
 */
export async function applyDrafts(items) {
  await flushSaves();
  const projectId = state.project.id;
  const body = {
    items: await Promise.all(
      items.map(async ({ shown, ...item }) => {
        const entries = await Promise.all(Object.entries(shown).map(async ([field, text]) => [field, await sha256Hex(text)]));
        return { ...item, confirm: Object.fromEntries(entries) };
      }),
    ),
  };
  const { scenes } = await api.post(`/api/projects/${projectId}/drafts/apply`, body);
  if (state.project?.id !== projectId) return;
  for (const updated of scenes) Object.assign(findScene(updated.id) || {}, updated);
  reapplyPending();
  changed();
}

// ---------- Musik proyek MV (docs/kontrak-musik.md) ----------

export const musicFileUrl = (file, projectId = state.project?.id) => `/music-files/${projectId}/${file}`;

/** GET /music: lirik, draf, versi lagu, dan durasi lagu aktif. Ketikan lirik yang belum terkirim ditempel ulang. */
export async function loadMusic() {
  const projectId = state.project?.id;
  if (!projectId) return;
  if (state.music.status !== 'ready') setState({ music: { ...state.music, status: 'loading', error: null } });
  try {
    const data = await api.get(`/api/projects/${projectId}/music`);
    if (state.project?.id !== projectId) return;
    if (!data?.music) throw new Error('Jawaban server tidak memuat data musik.');
    state.music = { status: 'ready', data: data.music, songDurationSec: data.songDurationSec, error: null };
    reapplyPending();
    changed();
    // Teks terkirim baru diminta setelah layar Lirik atau Lagu pernah dibuka (status bukan idle lagi).
    if (state.compiled.status !== 'idle') refreshCompiled();
  } catch (err) {
    if (state.project?.id === projectId) setState({ music: { ...state.music, status: 'error', error: err.message } });
  }
}

/** Model musik dari konfigurasi Topview (kontrak bagian 3). 401 NOT_CONNECTED = Topview belum terhubung. */
export async function loadMusicModels({ refresh = false } = {}) {
  const projectId = state.project?.id;
  if (!projectId) return;
  setState({ musicModels: { ...state.musicModels, status: 'loading', error: null } });
  try {
    const { models } = await api.get(`/api/projects/${projectId}/music-models${refresh ? '?refresh=1' : ''}`);
    if (state.project?.id === projectId) setState({ musicModels: { status: 'ready', list: models, error: null } });
  } catch (err) {
    if (state.project?.id !== projectId) return;
    const status = err.code === 'NOT_CONNECTED' ? 'disconnected' : 'error';
    setState({ musicModels: { status, list: [], error: err.message } });
  }
}

/** Teks lirik yang dikirim dan hitungannya, dari lirik yang sudah tersimpan di server (kontrak 4.4). */
export async function refreshCompiled() {
  const projectId = state.project?.id;
  if (!projectId) return;
  if (state.compiled.status === 'idle') setState({ compiled: { ...state.compiled, status: 'loading' } });
  try {
    const data = await api.get(`/api/projects/${projectId}/music/lyrics/compiled`);
    if (state.project?.id === projectId) setState({ compiled: { status: 'ready', data, error: null } });
  } catch (err) {
    if (state.project?.id === projectId) setState({ compiled: { ...state.compiled, status: 'error', error: err.message } });
  }
}

const lyricsEdit = { version: 0, queued: 0 };

/**
 * Mengganti lirik lokal lalu menyimpannya utuh (PUT, kontrak 4.2). Lirik dengan baris kosong atau terlalu panjang
 * tidak dikirim (`problem` dari musik.js lyricsProblem); yang tersimpan tetap versi sah terakhir.
 */
export function editLyrics(sections, problem) {
  const music = state.music.data;
  if (!music) return;
  const projectId = state.project.id;
  music.lyrics = { ...music.lyrics, sections };
  lyricsEdit.version += 1;
  if (!problem) {
    lyricsEdit.queued = lyricsEdit.version;
    queueSave(
      `lyrics:${projectId}`,
      `${base()}/music/lyrics`,
      { sections },
      (p) => {
        if (state.project?.id === projectId && state.music.data) state.music.data.lyrics.sections = p.sections;
      },
      // Id baris dan bagian baru dibuat server; dipakai hanya bila tidak ada ketikan sesudah kiriman ini.
      (result) => {
        if (state.project?.id !== projectId || !state.music.data) return;
        if (lyricsEdit.version === lyricsEdit.queued) {
          state.music.data.lyrics = result.lyrics;
          changed();
        }
        refreshCompiled();
      },
      'put',
    );
  }
  changed();
}

/** Draf lirik dari lirik scene (R5 butir 1). Tidak menyimpan apa pun. */
export const lyricsFromScenes = async () => (await api.post(`${base()}/music/lyrics-from-scenes`)).sections;

/** Menyimpan draf yang sudah Ay periksa sebagai lirik lagu. */
export async function saveLyrics(sections) {
  await flushSaves();
  const projectId = state.project.id;
  const { lyrics } = await api.put(`${base()}/music/lyrics`, { sections });
  if (state.project?.id === projectId && state.music.data) {
    state.music.data.lyrics = lyrics;
    changed();
    refreshCompiled();
  }
}

/** Kunci atau buka kunci lirik. Server memancarkan event `music`, yang memuat ulang GET /music. */
export async function lockLyrics(locked) {
  await flushSaves();
  const projectId = state.project.id;
  const { lyrics } = await api.post(`${base()}/music/lyrics/${locked ? 'lock' : 'unlock'}`);
  if (state.project?.id === projectId && state.music.data) {
    state.music.data.lyrics = lyrics;
    changed();
  }
}

/** Isian draf lagu (PATCH music/draft, kontrak bagian 5). */
export function editMusicDraft(patch) {
  const music = state.music.data;
  if (!music) return;
  const projectId = state.project.id;
  Object.assign(music.draft, patch);
  queueSave(
    `music-draft:${projectId}`,
    `${base()}/music/draft`,
    patch,
    (p) => {
      if (state.project?.id === projectId && state.music.data) Object.assign(state.music.data.draft, p);
    },
    () => {
      if ('singerMarkers' in patch || 'model' in patch) refreshCompiled();
    },
  );
  changed();
}

/**
 * Tempo dan bar per bagian untuk perkiraan waktu (PATCH music/timing, kontrak bagian 12). Bar dari beberapa bagian
 * yang diketik sebelum terkirim digabung, karena antrean simpan hanya menggabung kunci teratas.
 */
export function editMusicTiming(patch) {
  const music = state.music.data;
  if (!music) return;
  const projectId = state.project.id;
  const key = `music-timing:${projectId}`;
  const merge = (timing, p) => ({ tempo: null, ...timing, ...p, bars: { ...timing?.bars, ...p.bars } });
  music.timing = merge(music.timing, patch);
  for (const [id, value] of Object.entries(patch.bars || {})) if (value === null) delete music.timing.bars[id];
  const queued = pending.get(key)?.patch.bars;
  queueSave(key, `${base()}/music/timing`, patch.bars && queued ? { ...patch, bars: { ...queued, ...patch.bars } } : patch, (p) => {
    if (state.project?.id !== projectId || !state.music.data) return;
    state.music.data.timing = merge(state.music.data.timing, p);
    for (const [id, value] of Object.entries(p.bars || {})) if (value === null) delete state.music.data.timing.bars[id];
  });
  changed();
}

/** Draf lirik dari Claude (kontrak 4.6). Lirik yang belum terkirim disimpan dulu supaya Claude membaca teks yang tampil. */
export async function startMusicLyricsJob(instruction) {
  await flushSaves();
  const { job } = await api.post(`${base()}/claude/music-lyrics`, { instruction });
  trackJob(job);
  return job;
}

/** Job tulis lirik terakhir untuk proyek ini, atau null. */
export function musicLyricsJob(projectId) {
  return Object.values(state.claudeJobs).filter((job) => job.kind === 'music-lyrics' && job.projectId === projectId).at(-1) || null;
}

/** Draf Style, Tema, dan Tag dari Claude (kontrak 4.9). Isian yang belum terkirim disimpan dulu supaya Claude membaca teks yang tampil. */
export async function startMusicStyleJob(instruction) {
  await flushSaves();
  const { job } = await api.post(`${base()}/claude/music-style`, { instruction });
  trackJob(job);
  return job;
}

/** Draf Judul panel dan Prompt visual dari Claude. Ketikan yang belum terkirim disimpan dulu supaya Claude membaca teks yang tampil. */
export async function startPanelPolishJob(panelId) {
  await flushSaves();
  const { job } = await api.post(`${base()}/claude/panel-polish`, { panelId });
  trackJob(job);
  return job;
}

/** Draf Prompt gerak klip dari Claude. Ketikan yang belum terkirim disimpan dulu supaya Claude membaca teks yang tampil. */
export async function startClipPolishJob(clipId) {
  await flushSaves();
  const { job } = await api.post(`${base()}/claude/clip-polish`, { clipId });
  trackJob(job);
  return job;
}

/** Job sempurnakan klip terakhir untuk klip ini, atau null. */
export function clipPolishJob(clipId) {
  return Object.values(state.claudeJobs).filter((job) => job.kind === 'clip-polish' && job.clipId === clipId).at(-1) || null;
}

/** Draf adegan baru dari Claude untuk satu scene. Ketikan yang belum terkirim disimpan dulu supaya Claude membaca teks yang tampil. */
export async function startScenePanelsJob(sceneId, count, parentId = null) {
  await flushSaves();
  const { job } = await api.post(`${base()}/claude/scene-panels`, { sceneId, count, ...(parentId ? { parentId } : {}) });
  trackJob(job);
  return job;
}

/**
 * Rencana perubahan panel scene dari perintah Ay. `panelId`: panel yang sedang dibuka, sasaran perintah "ini".
 * Ketikan yang belum terkirim disimpan dulu supaya Claude membaca teks yang tampil.
 */
export async function startSceneCommandJob(sceneId, instruction, panelId = null) {
  await flushSaves();
  const { job } = await api.post(`${base()}/claude/scene-command`, { sceneId, instruction, ...(panelId ? { panelId } : {}) });
  trackJob(job);
  return job;
}

/** Job perintah terakhir untuk scene ini, atau null. */
export function sceneCommandJob(sceneId) {
  return Object.values(state.claudeJobs).filter((job) => job.kind === 'scene-command' && job.sceneId === sceneId).at(-1) || null;
}

/**
 * Terapkan rencana perintah yang dicentang Ay (kontrak-mention-wajah.md bagian 12). Ubah, tambah, dan urutan dikirim
 * dalam satu POST panel-plan yang semua-atau-tidak-sama-sekali; bila ditolak, tidak ada yang berubah dan hapus tidak
 * dijalankan. Hapus menyusul lewat deletePanels: panel langsung hilang dan DELETE baru terkirim setelah jeda Urungkan.
 */
export async function applySceneCommand(sceneId, { edits, adds, order, deletes }) {
  const result = edits.length || adds.length || order
    ? await structural(() => api.post(`${base()}/scenes/${sceneId}/panel-plan`, { edits, adds, order }))
    : null;
  if (deletes.length) deletePanels(deletes, `${deletes.length} panel dihapus atas perintah ke Claude.`);
  return result;
}

/** Job tambah adegan terakhir untuk scene ini, atau dengan `parentId` job sub adegan panel itu; null bila tidak ada. */
export function scenePanelsJob(sceneId, parentId = null) {
  return (
    Object.values(state.claudeJobs)
      .filter((job) => job.kind === 'scene-panels' && job.sceneId === sceneId && (job.parentId ?? null) === parentId)
      .at(-1) || null
  );
}

/** Job sempurnakan panel terakhir untuk panel ini, atau null. */
export function panelPolishJob(panelId) {
  return Object.values(state.claudeJobs).filter((job) => job.kind === 'panel-polish' && job.panelId === panelId).at(-1) || null;
}

/** Job style lagu terakhir untuk proyek ini, atau null. */
export function musicStyleJob(projectId) {
  return Object.values(state.claudeJobs).filter((job) => job.kind === 'music-style' && job.projectId === projectId).at(-1) || null;
}

export const referenceOptions = () =>api.get(`${base()}/music/reference-options`);

/** Rencana generate lagu (kontrak 4.8). Isian draf yang masih menunggu disimpan dulu, supaya rencananya sama dengan layar. */
export async function previewMusicGeneration() {
  await flushSaves();
  return api.post(`${base()}/music/preview`);
}

/** Pesan satu lagu dengan planSha dari pratinjau. 409 `plan-changed` atau `music-busy` dilempar ke dialog. */
export async function startMusicGeneration(planSha) {
  await api.post(`${base()}/music/generate`, { confirm: true, planSha });
  await loadMusic();
}

export async function resumeMusicJob() {
  await api.post(`${base()}/music/resume`);
  await loadMusic();
}

export async function uploadTrack(file, signal) {
  const query = new URLSearchParams({ name: file.name });
  await api.upload(`${base()}/music/tracks?${query}`, file, signal);
  await loadMusic();
}

export async function activateTrack(trackId) {
  await api.post(`${base()}/music/tracks/${trackId}/activate`);
  await loadMusic();
}

export async function deleteTrack(trackId) {
  await api.delete(`${base()}/music/tracks/${trackId}`);
  await loadMusic();
}

// Suara acuan Karakter (kontrak bagian 8). Jawaban { asset } menggantikan aset lokal.
export const getVoice = (assetId) => api.get(`${base()}/assets/${assetId}/voice`);

export function editVoiceDescription(assetId, description) {
  const asset = findAsset(assetId);
  if (!asset) return;
  const apply = (p) => {
    const target = findAsset(assetId);
    if (target) target.voice = { description: '', audio: null, consent: null, ...target.voice, description: p.description };
  };
  apply({ description });
  queueSave(`voice:${assetId}`, `${base()}/assets/${assetId}/voice`, { description }, apply, null, 'put');
  changed();
}

export async function setVoiceConsent(assetId, consent) {
  await flushSaves();
  const projectId = state.project.id;
  const { asset } = await api.put(`${base()}/assets/${assetId}/voice`, { consent });
  if (state.project?.id === projectId) putAsset(asset);
}

export async function uploadVoiceAudio(assetId, file, signal) {
  const projectId = state.project.id;
  const { asset } = await api.upload(`${base()}/assets/${assetId}/voice/audio?name=${encodeURIComponent(file.name)}`, file, signal);
  if (state.project?.id === projectId) putAsset(asset);
}

export async function deleteVoiceAudio(assetId) {
  const projectId = state.project.id;
  const { asset } = await api.delete(`${base()}/assets/${assetId}/voice/audio`);
  if (state.project?.id === projectId) putAsset(asset);
}

// ---------- Event dari server ----------
// Server menyiarkan perubahan semua proyek. Yang bukan milik proyek yang sedang
// dibuka diabaikan.

export function connectEvents() {
  const source = new EventSource('/api/events');
  const on = (type, handler) => source.addEventListener(type, (event) => handler(JSON.parse(event.data)));
  const isOpen = (projectId) => state.project?.id === projectId;

  on('project', (project) => {
    if (isOpen(project.id)) applyProject(project);
  });
  on('panel', (data) => {
    if (!isOpen(data.projectId)) return;
    const found = findPanel(data.id);
    if (!found) return;
    found.panel.job = data.job;
    found.panel.images = data.images;
    found.panel.activeImageId = data.activeImageId;
    found.panel.variants = data.variants;
    changed();
  });
  on('similarity', (data) => {
    if (isOpen(data.projectId)) setState({ similarityRunning: data.imageIds });
  });
  on('settings', (data) => {
    if (!isOpen(data.projectId)) return;
    state.project.title = data.title;
    state.project.settings = data.settings;
    reapplyPending();
    changed();
  });
  on('projects', () => {
    if (state.route.name === 'projects') loadProjects();
  });
  on('topview', (data) => {
    const wasConnected = state.topview.connected;
    setState({ topview: { ...state.topview, checking: false, ...data } });
    if (data.connected === false) {
      setState({
        models: { status: 'idle', list: [], error: null },
        videoModels: { status: 'idle', list: [], capabilityVersion: null, readAt: null, error: null },
      });
    } else if (!wasConnected && state.project) {
      loadModels();
    }
  });
  // Server mempelajari batas acuan baru dari galat Topview: hitungan "N dari M" di panel ikut batas itu.
  on('models', () => {
    if (state.project) loadModels();
  });
  // Hanya bagian klip yang berubah, supaya prompt yang sedang diketik tidak tertimpa.
  on('clip', (data) => {
    if (!isOpen(data.projectId)) return;
    const found = findClip(data.id);
    if (!found) return;
    Object.assign(found.clip, { job: data.job, videos: data.videos, activeVideoId: data.activeVideoId });
    changed();
  });
  on('claude', (job) => trackJob(job));
  // Hanya draf scene itu yang diganti, bukan seluruh proyek, supaya teks yang sedang diketik tidak tertimpa.
  on('draft', (data) => {
    if (!isOpen(data.projectId)) return;
    const scene = findScene(data.sceneId);
    if (!scene) return;
    scene.draft = data.draft;
    changed();
  });
  // Hanya aset itu yang diganti (kontrak-aset.md bagian 3), supaya teks yang sedang diketik tidak tertimpa.
  on('asset', (data) => {
    if (!isOpen(data.projectId)) return;
    if (data.asset) {
      // Hapus setelan yang dipakai juga membawa prompt panel yang ditulis ulang (kontrak-busana 2.2).
      applyRewrittenPrompts(data.rewrittenPrompts);
      putAsset(data.asset);
    } else dropAsset(data.id, data.rewrittenPrompts, data.rewrittenClips);
    // Deskripsi suara Karakter ikut di penanda penyanyi lirik terkirim (kontrak 4.4).
    if (state.compiled.status !== 'idle') refreshCompiled();
  });
  // Lirik dikunci, versi lagu atau draf diubah server: ambil ulang supaya durasi lagu aktif ikut benar.
  on('music', (data) => {
    if (isOpen(data.projectId)) loadMusic();
  });
  // Rapikan canvas (kanvas-view.js): langkah yang sedang berjalan, dibaca dari `state.canvasTidyEvent`.
  on('canvas-tidy', (data) => {
    if (isOpen(data.projectId)) setState({ canvasTidyEvent: data });
  });
  on('log', (entry) => {
    if (entry.projectId && !isOpen(entry.projectId)) return;
    state.log = [...state.log, entry].slice(-500);
    changed();
  });

  source.onopen = () => {
    if (!state.live) {
      // Sambungan sempat putus: ambil ulang supaya status gambar tidak tertinggal.
      setState({ live: true });
      if (state.route.name === 'projects') loadProjects();
      else if (state.project) {
        reloadProject();
        loadMusic();
      } else openProject(state.route.projectId);
      refreshTopview();
      // Event job yang terlewat selama putus diambil langsung.
      for (const job of Object.values(state.claudeJobs)) if (job.status === 'running') refreshJob(job.id);
    }
  };
  source.onerror = () => {
    if (state.live) setState({ live: false });
  };
}
