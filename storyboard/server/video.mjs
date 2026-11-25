// Pratinjau, konfirmasi, antrean, pemantauan, dan unduhan klip video (RENCANA-VIDEO V4, V6;
// docs/kontrak-video.md bagian 5 dan 6). Tidak ada submit berbayar tanpa pratinjau yang cocok.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { POLL_INTERVAL, videosDir } from './config.mjs';
import { emit, log } from './bus.mjs';
import { ConflictError, InputError, addClipVideo, allProjects, findClip, getProject, locateClip, newId, setClipJob } from './store.mjs';
import * as topview from './topview.mjs';
import { estimateRequest, planClip, planFingerprint, videoPlanStillValid } from './clip-plan.mjs';
import { cardSize, findFreeSlot } from './plan.mjs';
import { logCharge } from './generate.mjs';
import { placeCodexFrames } from './codex-image.mjs';

// Video jauh lebih lama dari gambar; nilai ini milik kontrak-video.md bagian 6.
const POLL_TIMEOUT = 30 * 60_000;
const POLL_MAX_FAILURES = 5;
// Dua klip berjalan bersamaan: batas bersamaan akun Topview belum diketahui, dan tiap klip mahal.
const MAX_IN_FLIGHT = 2;
const BATCH_LIMIT = 10;
const PREVIEW_TTL = 10 * 60_000;
export const VIDEO_MAX_BYTES = 500 * 1024 * 1024;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clipLabel = (scene, clip) => `${scene.title} / ${clip.title}`;

/** Jenis video dari byte awal: MP4/MOV (kotak ftyp) atau WebM (EBML). */
export function detectVideoType(head) {
  if (head.length >= 12 && head.subarray(4, 8).toString('latin1') === 'ftyp') {
    const brand = head.subarray(8, 12).toString('latin1');
    return brand === 'qt  ' ? { mime: 'video/quicktime', extension: 'mov' } : { mime: 'video/mp4', extension: 'mp4' };
  }
  if (head.length >= 4 && head.readUInt32BE(0) === 0x1a45dfa3) return { mime: 'video/webm', extension: 'webm' };
  return null;
}

function checkClipIds(projectId, clipIds) {
  if (!Array.isArray(clipIds) || !clipIds.length) throw new InputError('Tidak ada klip yang dipilih.');
  if (clipIds.length > BATCH_LIMIT) throw new InputError(`Maksimal ${BATCH_LIMIT} klip sekali kirim.`);
  if (new Set(clipIds).size !== clipIds.length) throw new InputError('Ada klip yang terpilih dua kali.');
  for (const clipId of clipIds) findClip(projectId, clipId);
}

function requireCanvas(project) {
  const { canvasId } = project.settings;
  if (!canvasId) throw new InputError('Canvas tujuan belum dipilih. Pilih atau buat canvas di tab Pengaturan.');
  return canvasId;
}

/** Node frame panel dan acuan yang dipakai klip, dibaca dari canvas sekali per pratinjau. */
async function readNodes(project, clips) {
  const ids = new Set();
  for (const { scene, clip } of clips) {
    for (const frame of [clip.startFrame, clip.endFrame].filter(Boolean)) {
      const image = scene.panels.find((panel) => panel.id === frame.panelId)?.images.find((item) => item.id === frame.imageId);
      if (image?.nodeId && image.canvasId === project.settings.canvasId) ids.add(image.nodeId);
    }
    if (clip.mode === 'video_edit') for (const reference of clip.references) ids.add(reference.nodeId);
  }
  return topview.getNodeMedia(project.settings.canvasId, [...ids]);
}

async function planAll(projectId, clipIds, { refresh = false, uploadCodex = false } = {}) {
  const project = getProject(projectId);
  checkClipIds(projectId, clipIds);
  if (!topview.isConnected()) throw new topview.NotConnectedError();
  const canvasId = requireCanvas(project);
  const capabilities = await topview.getVideoCapabilities(canvasId, { refresh });
  const clips = clipIds.map((id) => findClip(projectId, id));
  // Pratinjau tidak menulis ke canvas; frame Codex baru diunggah saat klip benar-benar dikirim.
  if (uploadCodex) await placeCodexFrames(project, clips);
  const nodes = await readNodes(project, clips);
  const plans = clips.map(({ scene, clip }) => planClip({ project, scene, clip, capabilities, nodes }));
  return { project, canvasId, capabilities, plans };
}

const previews = new Map(); // previewId -> { projectId, clipIds, fingerprints, at }

/** Rencana + perkiraan kredit untuk dialog konfirmasi. Tidak mengirim apa pun yang berbayar. */
export async function previewClips(projectId, clipIds) {
  const { project, capabilities, plans } = await planAll(projectId, clipIds);
  const at = new Date().toISOString();
  for (const plan of plans) {
    plan.estimate = null;
    plan.postpaid = false;
    plan.costEstimate = null;
    if (plan.problems.length) continue;
    try {
      plan.costEstimate = { ...(await topview.estimateVideoCredits(estimateRequest(plan))), at };
      plan.estimate = plan.costEstimate.credits;
      plan.postpaid = plan.costEstimate.postpaid;
    } catch (err) {
      if (err.code === 'NOT_CONNECTED') throw err;
      plan.estimateError = err.message;
    }
    // Perkiraan yang tidak terbaca menahan klip, tidak pernah dihitung nol (V4 butir 2).
    if (plan.estimate === null) {
      plan.problems.push(`Perkiraan biaya dari Topview tidak tersedia${plan.estimateError ? ` (${plan.estimateError})` : ''}. Klip ini tidak bisa dikirim.`);
    }
  }
  const ready = plans.filter((plan) => !plan.problems.length);
  const total = ready.reduce((sum, plan) => sum + plan.estimate, 0);
  const balance = await topview.getCredit();

  for (const [id, entry] of previews) if (Date.now() - entry.at > PREVIEW_TTL) previews.delete(id);
  const previewId = `pv_${crypto.randomBytes(8).toString('hex')}`;
  previews.set(previewId, {
    projectId,
    clipIds: ready.map((plan) => plan.clipId),
    fingerprints: new Map(ready.map((plan) => [plan.clipId, planFingerprint(plan, capabilities.capabilityVersion)])),
    estimates: new Map(ready.map((plan) => [plan.clipId, plan.costEstimate])),
    at: Date.now(),
  });
  return {
    previewId,
    capabilityVersion: capabilities.capabilityVersion,
    items: plans,
    readyCount: ready.length,
    total,
    balance,
    canvasName: project.settings.canvasName,
  };
}

// --- Antrean klip (terpisah dari antrean gambar; job gambar dan klip tidak saling menyentuh) ---

const queue = [];
let inFlight = 0;
let pumping = false;

/**
 * Kirim klip yang sudah dikonfirmasi. `previewId` harus dari pratinjau proyek ini, daftar klipnya
 * sama, dan rencana sekarang sama persis dengan yang ditampilkan; bila tidak: 409 preview-stale.
 */
export async function enqueueClips(projectId, clipIds, previewId) {
  const preview = typeof previewId === 'string' ? previews.get(previewId) : null;
  const stale = (message) => new ConflictError('preview-stale', message);
  if (!preview || preview.projectId !== projectId || Date.now() - preview.at > PREVIEW_TTL) {
    throw stale('Pratinjau biaya sudah kedaluwarsa. Buka dialog generate lagi.');
  }
  let { canvasId, capabilities, plans } = await planAll(projectId, clipIds);
  const sameList = clipIds.length === preview.clipIds.length && clipIds.every((id) => preview.clipIds.includes(id));
  if (!sameList) throw stale('Daftar klip berbeda dengan pratinjau terakhir. Buka dialog generate lagi.');
  const changed = plans.find(
    (plan) => plan.problems.length || preview.fingerprints.get(plan.clipId) !== planFingerprint(plan, capabilities.capabilityVersion),
  );
  if (changed) throw stale(`${changed.sceneTitle} / ${changed.clipTitle}: rencana berubah sejak pratinjau. Buka dialog generate lagi; tidak ada kredit terpakai.`);
  if (plans.some((plan) => plan.inputs.some((input) => input.source.kind === 'codex_upload'))) {
    // Rencana sudah sama dengan yang dikonfirmasi; sekarang baru frame Codex ditaruh di canvas (nodeId disimpan, tidak diunggah ulang).
    ({ canvasId, capabilities, plans } = await planAll(projectId, clipIds, { uploadCodex: true }));
    const blocked = plans.find((plan) => plan.problems.length || plan.inputs.some((input) => input.source.kind !== 'canvas_node'));
    if (blocked) {
      throw stale(`${blocked.sceneTitle} / ${blocked.clipTitle}: ${blocked.problems[0] || 'frame Codex belum ada di canvas'}. Buka dialog generate lagi; tidak ada kredit terpakai.`);
    }
  }
  previews.delete(previewId);

  const total = plans.reduce((sum, plan) => sum + preview.estimates.get(plan.clipId).credits, 0);
  for (const plan of plans) {
    setClipJob(plan.clipId, {
      costEstimate: preview.estimates.get(plan.clipId),
      status: 'queued',
      queuedAt: new Date().toISOString(),
      canvasId,
      model: plan.model,
      modelName: plan.modelName,
      taskType: plan.taskType,
      parameters: plan.parameters,
      prompt: plan.prompt,
      inputs: plan.inputs,
      capabilityVersion: capabilities.capabilityVersion,
    });
    queue.push(plan.clipId);
  }
  log('info', `${plans.length} klip video masuk antrean. Perkiraan potongan ${total.toLocaleString('id-ID')} kredit (kredit biasa).`, { projectId });
  pump();
  return { queued: plans.length };
}

export function cancelQueuedClip(projectId, clipId) {
  const { clip } = findClip(projectId, clipId);
  if (clip.job?.status !== 'queued') {
    throw new InputError('Hanya klip yang masih antre yang bisa dibatalkan. Yang sudah terkirim tetap diproses Topview.');
  }
  const index = queue.indexOf(clipId);
  if (index >= 0) queue.splice(index, 1);
  setClipJob(clipId, null);
}

async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    while (queue.length) {
      if (inFlight >= MAX_IN_FLIGHT) {
        await sleep(1_000);
        continue;
      }
      const clipId = queue.shift();
      let job;
      try {
        job = locateClip(clipId).clip.job;
      } catch {
        continue; // klip atau proyeknya dihapus saat antre
      }
      if (job?.status !== 'queued') continue;
      if (await submit(clipId, job)) track(clipId);
    }
  } finally {
    pumping = false;
  }
}

function failJob(clipId, job, stage, err) {
  let found;
  try {
    found = locateClip(clipId);
  } catch {
    return;
  }
  const message = err.message || String(err);
  setClipJob(clipId, { ...job, status: 'failed', stage, error: message, ...(err.code ? { errorCode: err.code } : {}) });
  log('error', `${clipLabel(found.scene, found.clip)}: gagal (${stage}). ${message}`, {
    projectId: found.project.id,
    detail: err.code ? { errorCode: err.code } : undefined,
  });
}

async function submit(clipId, queuedJob) {
  const { project, scene, clip } = locateClip(clipId);
  let job = { ...queuedJob, status: 'submitting', startedAt: new Date().toISOString(), commandId: newId('cmd_vid') };
  setClipJob(clipId, job);
  try {
    const size = cardSize(job.parameters.aspectRatio);
    const boxes = await topview.getCanvasNodeBoxes(job.canvasId);
    const slot = findFreeSlot(boxes, Math.max(0, project.scenes.indexOf(scene)), size);
    const request = {
      canvasId: job.canvasId,
      taskType: job.taskType,
      model: job.model,
      prompt: job.prompt,
      parameters: job.parameters,
      layout: { ...slot, ...size },
      inputs: job.inputs,
    };
    let result;
    try {
      result = await topview.submitVideo({ ...request, capabilityVersion: job.capabilityVersion, commandId: job.commandId });
    } catch (err) {
      if (err.code !== 'CAPABILITY_VERSION_EXPIRED') throw err;
      // Ditolak sebelum node dibuat, jadi ini niat baru dengan commandId baru. Rencana yang
      // dikonfirmasi Ay tidak diganti diam-diam (RENCANA-VIDEO aturan 5).
      const capabilities = await topview.getVideoCapabilities(job.canvasId, { refresh: true });
      if (!videoPlanStillValid(capabilities, request)) {
        throw new Error('Pilihan model video di Topview berubah sejak dialog konfirmasi. Buka dialog generate lagi; tidak ada kredit terpakai.');
      }
      job = { ...job, commandId: newId('cmd_vid'), capabilityVersion: capabilities.capabilityVersion };
      setClipJob(clipId, job);
      result = await topview.submitVideo({ ...request, capabilityVersion: job.capabilityVersion, commandId: job.commandId });
    }
    setClipJob(clipId, { ...job, status: 'running', nodeId: result.nodeId, taskId: result.taskId });
    log('info', `${clipLabel(scene, clip)}: terkirim ke Topview (${job.modelName}).`, { projectId: project.id });
    return true;
  } catch (err) {
    // Termasuk "Please subscribe to generate.": disimpan apa adanya, tanpa coba ulang otomatis.
    failJob(clipId, job, 'submit', err);
    return false;
  }
}

function track(clipId) {
  inFlight += 1;
  poll(clipId)
    .catch((err) => log('error', `Pemantauan klip ${clipId} berhenti: ${err.message}`))
    .finally(() => {
      inFlight -= 1;
    });
}

async function poll(clipId) {
  const started = Date.now();
  let failures = 0;
  for (;;) {
    let job;
    try {
      job = locateClip(clipId).clip.job;
    } catch {
      return;
    }
    if (!job || job.status !== 'running') return;
    if (Date.now() - started > POLL_TIMEOUT) {
      failJob(clipId, job, 'poll', new Error('Belum selesai setelah 30 menit. Pakai "Cek lagi" untuk melanjutkan tanpa kredit baru.'));
      return;
    }
    let state;
    try {
      state = await topview.refreshImageTask(job);
      failures = 0;
    } catch (err) {
      failures += 1;
      if (err.code === 'NOT_CONNECTED' || failures >= POLL_MAX_FAILURES) {
        failJob(clipId, job, 'poll', err);
        return;
      }
      await sleep(POLL_INTERVAL);
      continue;
    }
    if (state.status === 'success') {
      await download(clipId, { ...job, durationMs: state.durationMs });
      return;
    }
    if (state.status === 'fail' || state.status === 'failed') {
      failJob(clipId, job, 'generate', new Error(state.errorMessage || 'Topview melaporkan generate gagal tanpa keterangan.'));
      refreshCredit();
      return;
    }
    await sleep(POLL_INTERVAL);
  }
}

/** Mengalirkan unduhan ke berkas sementara, memeriksa byte awal dan batas ukuran, lalu rename. */
async function saveVideo(response, dir, id) {
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > VIDEO_MAX_BYTES) throw new Error(`Video lebih dari ${VIDEO_MAX_BYTES / 1024 / 1024} MB, tidak diunduh.`);
  await fsp.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `${id}.part`);
  const handle = await fsp.open(tmp, 'w');
  let size = 0;
  let head = Buffer.alloc(0);
  try {
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > VIDEO_MAX_BYTES) throw new Error(`Video lebih dari ${VIDEO_MAX_BYTES / 1024 / 1024} MB, unduhan dihentikan.`);
      if (head.length < 16) head = Buffer.concat([head, Buffer.from(chunk)]).subarray(0, 16);
      await handle.write(chunk);
    }
  } catch (err) {
    await handle.close();
    await fsp.rm(tmp, { force: true });
    throw err;
  }
  await handle.close();
  const type = size ? detectVideoType(head) : null;
  if (!type) {
    await fsp.rm(tmp, { force: true });
    throw new Error(size ? 'Berkas dari Topview bukan video MP4, MOV, atau WebM.' : 'Berkas dari Topview kosong.');
  }
  const file = `${id}.${type.extension}`;
  await fsp.rename(tmp, path.join(dir, file));
  return { file, mime: type.mime, bytes: size };
}

async function download(clipId, runningJob) {
  const { durationMs, ...rest } = runningJob;
  const job = { ...rest, status: 'downloading' };
  setClipJob(clipId, job);
  try {
    const artifact = await topview.getDownloadArtifact(job.canvasId, job.nodeId);
    const url = new URL(artifact.url);
    if (url.protocol !== 'https:') throw new Error('Tautan unduh dari Topview bukan HTTPS.');
    const response = await fetch(url, { signal: AbortSignal.timeout(10 * 60_000) });
    if (!response.ok || !response.body) throw new Error(`Unduhan ditolak (HTTP ${response.status}).`);
    const { project, scene, clip } = locateClip(clipId);
    const id = newId('vid');
    const saved = await saveVideo(response, videosDir(project.id), id);
    const { fields, ...actual } = await topview.findCreditCharge({ taskId: job.taskId, since: job.startedAt });
    addClipVideo(clipId, {
      id,
      ...saved,
      durationSec: Number.isFinite(durationMs) ? Math.round(durationMs / 100) / 10 : null,
      canvasId: job.canvasId,
      nodeId: job.nodeId,
      taskId: job.taskId,
      model: job.model,
      modelName: job.modelName,
      taskType: job.taskType,
      params: job.parameters,
      prompt: job.prompt,
      capabilityVersion: job.capabilityVersion,
      createdAt: new Date().toISOString(),
      cost: { estimate: job.costEstimate ?? null, actual },
    });
    log('info', `${clipLabel(scene, clip)}: video tersimpan (${saved.file}).`, { projectId: project.id });
    logCharge(project.id, clipLabel(scene, clip), job.costEstimate, actual, fields);
  } catch (err) {
    failJob(clipId, job, 'download', err);
  }
  refreshCredit();
}

function refreshCredit() {
  topview
    .getCredit()
    .then((credit) => emit('topview', { connected: true, credit }))
    .catch(() => {});
}

/** Melanjutkan klip yang sudah dipesan (punya nodeId dan taskId) tapi berhenti saat dipantau atau diunduh. */
export function resumeClip(projectId, clipId) {
  const { clip } = findClip(projectId, clipId);
  const job = clip.job;
  if (!job || job.status !== 'failed' || !job.nodeId || !job.taskId || !['poll', 'download'].includes(job.stage)) {
    throw new InputError('Klip ini tidak punya pesanan yang bisa dilanjutkan.');
  }
  setClipJob(clipId, { ...job, status: 'running', stage: undefined, error: undefined });
  track(clipId);
}

/** Saat server mulai: lanjutkan klip yang masih berjalan di Topview, di semua proyek. */
export function resumeRunningClips() {
  let count = 0;
  for (const project of allProjects()) {
    for (const clip of project.scenes.flatMap((scene) => scene.clips)) {
      const job = clip.job;
      if (!job) continue;
      if (job.status === 'downloading') setClipJob(clip.id, { ...job, status: 'running' });
      if (job.status === 'running' || job.status === 'downloading') {
        track(clip.id);
        count += 1;
      }
    }
  }
  if (count) log('info', `Melanjutkan ${count} pesanan klip video yang belum selesai.`);
}

/** Berkas video satu klip untuk diputar; null bila nama berkas tidak berbentuk buatan server. */
export function videoFile(projectId, file) {
  if (!/^vid_[0-9a-f]{12}\.(mp4|mov|webm)$/.test(file || '')) return null;
  const full = path.join(videosDir(projectId), file);
  return fs.existsSync(full) ? full : null;
}
