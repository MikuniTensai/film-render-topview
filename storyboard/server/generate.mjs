import fsp from 'node:fs/promises';
import path from 'node:path';
import { POLL_INTERVAL, imagesDir } from './config.mjs';
import { emit, log } from './bus.mjs';
import {
  InputError,
  addPanelImage,
  allProjects,
  findPanel,
  getProject,
  hasActiveJob,
  locatePanel,
  newId,
  setPanelJob,
} from './store.mjs';
import * as topview from './topview.mjs';
import { assetCharCount, cardSize, composePrompt, findFreeSlot, resolveParameters, validatePrompt } from './plan.mjs';

const POLL_TIMEOUT = 15 * 60_000;
const POLL_MAX_FAILURES = 5;
const MAX_IN_FLIGHT = 3;
const BATCH_LIMIT = 30;

const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function panelLabel(scene, panel) {
  return `${scene.title} / ${panel.title}`;
}

/** Menyusun rencana satu panel dari pengaturan proyeknya dan daftar model Topview. */
function planPanel(projectId, panelId, capabilities) {
  const { project, scene, panel } = findPanel(projectId, panelId);
  const capability = capabilities.models.find((item) => item.model === project.settings.model);
  const prompt = composePrompt(project, scene, panel);
  const assetChars = assetCharCount(project, panel);
  const assets = panel.assetIds
    .map((id) => project.assets.find((asset) => asset.id === id))
    .map(({ id, kind, name }) => ({ id, kind, name }));
  const base = { panelId, sceneTitle: scene.title, panelTitle: panel.title, prompt, assets, assetChars };
  if (!capability) {
    return {
      ...base,
      modelName: project.settings.model,
      parameters: {},
      notes: [],
      problems: [`Model "${project.settings.model}" tidak ada di daftar Topview. Pilih model lain di Pengaturan.`],
    };
  }
  const resolved = resolveParameters(capability, project.settings, panel);
  const promptProblem = validatePrompt(panel, prompt, assetChars);
  if (promptProblem) resolved.problems.push(promptProblem);
  if (hasActiveJob(panel)) resolved.problems.push('Panel ini masih membuat gambar.');
  return { ...base, model: capability.model, modelName: capability.displayName, ...resolved };
}

function requireCanvas(project) {
  const { canvasId } = project.settings;
  if (!canvasId) throw new InputError('Canvas tujuan belum dipilih. Pilih atau buat canvas di tab Pengaturan.');
  return canvasId;
}

function checkPanelIds(projectId, panelIds) {
  if (!Array.isArray(panelIds) || !panelIds.length) throw new InputError('Tidak ada panel yang dipilih.');
  if (panelIds.length > BATCH_LIMIT) throw new InputError(`Maksimal ${BATCH_LIMIT} panel sekali kirim.`);
  if (new Set(panelIds).size !== panelIds.length) throw new InputError('Ada panel yang terpilih dua kali.');
  // Panel harus milik proyek ini. Panel proyek lain dijawab "tidak ditemukan".
  for (const panelId of panelIds) findPanel(projectId, panelId);
}

/** Rencana + perkiraan kredit, untuk dialog konfirmasi. Tidak mengirim apa pun yang berbayar. */
export async function previewGeneration(projectId, panelIds) {
  const project = getProject(projectId);
  checkPanelIds(projectId, panelIds);
  if (!topview.isConnected()) throw new topview.NotConnectedError();
  const canvasId = requireCanvas(project);
  const capabilities = await topview.getImageCapabilities(canvasId);
  const items = panelIds.map((id) => planPanel(projectId, id, capabilities));

  const estimates = new Map();
  for (const item of items) {
    if (item.problems.length) continue;
    const key = JSON.stringify([item.model, item.parameters]);
    if (!estimates.has(key)) {
      estimates.set(key, await topview.estimateImageCredits({ model: item.model, ...item.parameters }));
    }
    item.estimate = estimates.get(key);
  }

  const ready = items.filter((item) => !item.problems.length);
  const total = ready.reduce((sum, item) => sum + (Number.isFinite(item.estimate) ? item.estimate : 0), 0);
  const balance = await topview.getCredit();
  return {
    items,
    readyCount: ready.length,
    total,
    balance,
    canvasName: project.settings.canvasName,
  };
}

// --- Antrean (satu untuk semua proyek) ---

const queue = [];
let inFlight = 0;
let pumping = false;

export async function enqueueGeneration(projectId, panelIds) {
  const project = getProject(projectId);
  checkPanelIds(projectId, panelIds);
  if (!topview.isConnected()) throw new topview.NotConnectedError();
  const canvasId = requireCanvas(project);
  const capabilities = await topview.getImageCapabilities(canvasId);

  const plans = panelIds.map((id) => planPanel(projectId, id, capabilities));
  const blocked = plans.find((plan) => plan.problems.length);
  if (blocked) throw new InputError(`${blocked.sceneTitle} / ${blocked.panelTitle}: ${blocked.problems[0]}`);

  for (const plan of plans) {
    setPanelJob(plan.panelId, {
      status: 'queued',
      queuedAt: new Date().toISOString(),
      canvasId,
      model: plan.model,
      modelName: plan.modelName,
      parameters: plan.parameters,
      prompt: plan.prompt,
    });
    queue.push(plan.panelId);
  }
  log('info', `${plans.length} panel masuk antrean generate.`, { projectId });
  pump();
  return { queued: plans.length };
}

export function cancelQueued(projectId, panelId) {
  const { panel } = findPanel(projectId, panelId);
  if (panel.job?.status !== 'queued') {
    throw new InputError('Hanya panel yang masih antre yang bisa dibatalkan. Yang sudah terkirim tetap diproses Topview.');
  }
  const index = queue.indexOf(panelId);
  if (index >= 0) queue.splice(index, 1);
  setPanelJob(panelId, null);
}

// Submit dikerjakan satu per satu: posisi kartu di Canvas dihitung dari keadaan
// Canvas saat itu, jadi dua submit bersamaan bisa memilih slot yang sama.
async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    while (queue.length) {
      if (inFlight >= MAX_IN_FLIGHT) {
        await sleep(1_000);
        continue;
      }
      const panelId = queue.shift();
      let job;
      try {
        job = locatePanel(panelId).panel.job;
      } catch {
        continue; // panel atau proyeknya dihapus saat antre
      }
      if (job?.status !== 'queued') continue;
      const submitted = await submit(panelId, job);
      if (submitted) track(panelId);
    }
  } finally {
    pumping = false;
  }
}

function failJob(panelId, job, stage, err) {
  let found;
  try {
    found = locatePanel(panelId);
  } catch {
    return; // panel sudah dihapus
  }
  const message = err.message || String(err);
  const detail = {};
  if (err.code) detail.errorCode = err.code;
  if (err.fieldErrors) detail.fieldErrors = err.fieldErrors;
  setPanelJob(panelId, { ...job, status: 'failed', stage, error: message, ...(err.code ? { errorCode: err.code } : {}) });
  log('error', `${panelLabel(found.scene, found.panel)}: gagal (${stage}). ${message}`, {
    projectId: found.project.id,
    detail: Object.keys(detail).length ? detail : undefined,
  });
}

async function submit(panelId, queuedJob) {
  const { project, scene, panel } = locatePanel(panelId);
  const label = panelLabel(scene, panel);
  let job = { ...queuedJob, status: 'submitting', startedAt: new Date().toISOString(), commandId: newId('cmd_img') };
  setPanelJob(panelId, job);
  try {
    const size = cardSize(job.parameters.aspectRatio);
    const boxes = await topview.getCanvasNodeBoxes(job.canvasId);
    const slot = findFreeSlot(boxes, Math.max(0, project.scenes.indexOf(scene)), size);
    const request = {
      canvasId: job.canvasId,
      model: job.model,
      prompt: job.prompt,
      parameters: job.parameters,
      layout: { ...slot, ...size },
    };

    let capabilities = await topview.getImageCapabilities(job.canvasId);
    let result;
    try {
      result = await topview.submitImage({ ...request, capabilityVersion: capabilities.capabilityVersion, commandId: job.commandId });
    } catch (err) {
      if (err.code !== 'CAPABILITY_VERSION_EXPIRED') throw err;
      // Submit pertama ditolak sebelum membuat node, jadi ini niat baru dengan commandId baru.
      capabilities = await topview.getImageCapabilities(job.canvasId, { refresh: true });
      job = { ...job, commandId: newId('cmd_img') };
      setPanelJob(panelId, job);
      result = await topview.submitImage({ ...request, capabilityVersion: capabilities.capabilityVersion, commandId: job.commandId });
    }

    setPanelJob(panelId, { ...job, status: 'running', nodeId: result.nodeId, taskId: result.taskId });
    log('info', `${label}: terkirim ke Topview (${job.modelName}).`, { projectId: project.id });
    return true;
  } catch (err) {
    failJob(panelId, job, 'submit', err);
    return false;
  }
}

/** Memantau satu job yang sudah punya nodeId dan taskId sampai gambarnya tersimpan. */
function track(panelId) {
  inFlight += 1;
  poll(panelId)
    .catch((err) => log('error', `Pemantauan panel ${panelId} berhenti: ${err.message}`))
    .finally(() => {
      inFlight -= 1;
    });
}

async function poll(panelId) {
  const started = Date.now();
  let failures = 0;
  for (;;) {
    let job;
    try {
      job = locatePanel(panelId).panel.job;
    } catch {
      return; // panel dihapus
    }
    if (!job || job.status !== 'running') return;

    if (Date.now() - started > POLL_TIMEOUT) {
      failJob(panelId, job, 'poll', new Error('Belum selesai setelah 15 menit. Pakai "Cek lagi" untuk melanjutkan tanpa kredit baru.'));
      return;
    }

    let state;
    try {
      state = await topview.refreshImageTask(job);
      failures = 0;
    } catch (err) {
      failures += 1;
      if (err.code === 'NOT_CONNECTED' || failures >= POLL_MAX_FAILURES) {
        failJob(panelId, job, 'poll', err);
        return;
      }
      await sleep(POLL_INTERVAL);
      continue;
    }

    if (state.status === 'success') {
      await download(panelId, job);
      return;
    }
    if (state.status === 'fail' || state.status === 'failed') {
      failJob(panelId, job, 'generate', new Error(state.errorMessage || 'Topview melaporkan generate gagal tanpa keterangan.'));
      refreshCredit();
      return;
    }
    await sleep(POLL_INTERVAL);
  }
}

async function download(panelId, runningJob) {
  const job = { ...runningJob, status: 'downloading' };
  setPanelJob(panelId, job);
  try {
    const artifact = await topview.getDownloadArtifact(job.canvasId, job.nodeId);
    const url = new URL(artifact.url);
    if (url.protocol !== 'https:') throw new Error('Tautan unduh dari Topview bukan HTTPS.');
    const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new Error(`Unduhan ditolak (HTTP ${response.status}).`);
    const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const nameExt = path.extname(artifact.fileName || url.pathname).slice(1).toLowerCase();
    const extension = EXTENSIONS[type] || (['png', 'jpg', 'jpeg', 'webp'].includes(nameExt) ? nameExt.replace('jpeg', 'jpg') : null);
    if (!extension) throw new Error(`Berkas dari Topview bukan gambar yang dikenali (tipe "${type || 'tidak ada'}").`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length) throw new Error('Berkas dari Topview kosong.');

    // Proyek dicari ulang di sini: panelnya bisa saja dihapus selama menunggu Topview.
    const { project, scene, panel } = locatePanel(panelId);
    const imageId = newId('img');
    const file = `${imageId}.${extension}`;
    await fsp.mkdir(imagesDir(project.id), { recursive: true });
    await fsp.writeFile(path.join(imagesDir(project.id), file), bytes);

    addPanelImage(panelId, {
      id: imageId,
      file,
      bytes: bytes.length,
      model: job.model,
      modelName: job.modelName,
      parameters: job.parameters,
      prompt: job.prompt,
      canvasId: job.canvasId,
      nodeId: job.nodeId,
      taskId: job.taskId,
      createdAt: new Date().toISOString(),
    });
    log('info', `${panelLabel(scene, panel)}: gambar tersimpan (${file}).`, { projectId: project.id });
  } catch (err) {
    failJob(panelId, job, 'download', err);
  }
  refreshCredit();
}

function refreshCredit() {
  topview
    .getCredit()
    .then((credit) => emit('topview', { connected: true, credit }))
    .catch(() => {});
}

/**
 * Melanjutkan job yang gambarnya sudah dipesan (punya nodeId dan taskId) tapi
 * terhenti saat menunggu atau mengunduh. Tidak membuat pesanan baru.
 */
export function resumeJob(projectId, panelId) {
  const { panel } = findPanel(projectId, panelId);
  const job = panel.job;
  if (!job || job.status !== 'failed' || !job.nodeId || !job.taskId || !['poll', 'download'].includes(job.stage)) {
    throw new InputError('Panel ini tidak punya pesanan yang bisa dilanjutkan.');
  }
  setPanelJob(panelId, { ...job, status: 'running', stage: undefined, error: undefined });
  track(panelId);
}

/** Dipanggil saat server mulai: lanjutkan pesanan yang masih berjalan di Topview, di semua proyek. */
export function resumeRunningJobs() {
  let count = 0;
  for (const project of allProjects()) {
    for (const scene of project.scenes) {
      for (const panel of scene.panels) {
        const job = panel.job;
        if (!job) continue;
        if (job.status === 'downloading') setPanelJob(panel.id, { ...job, status: 'running' });
        if (job.status === 'running' || job.status === 'downloading') {
          track(panel.id);
          count += 1;
        }
      }
    }
  }
  if (count) log('info', `Melanjutkan ${count} pesanan gambar yang belum selesai.`);
}
