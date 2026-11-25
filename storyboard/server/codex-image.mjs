// Gambar panel lewat Codex CLI di PC ini (model panel "codex", permintaan Ay 25 Nov 2026).
// Tanpa Topview dan tanpa kredit: yang terpakai jatah Codex Ay. Job tetap di panel.job dengan
// status yang sama dengan generate Topview (queued, running, failed), satu proses Codex sekaligus.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CODEX_TIMEOUT_MS, assetsDir, imagesDir } from './config.mjs';
import { log } from './bus.mjs';
import { addPanelImage, findPanel, hasActiveJob, locatePanel, newId, setPanelImageNode, setPanelJob } from './store.mjs';
import { cardSize, composePrompt, findFreeSlot, shareFaces } from './plan.mjs';
import * as topview from './topview.mjs';
import { RESULT_NAME, codexError, errorText, getCodexStatus, runCodexImage } from './codex-runner.mjs';

export const CODEX_MODEL = 'codex';
export const CODEX_NAME = 'Codex';
const ROLE = { character: 'character', environment: 'environment', prop: 'object', custom: 'reference' };
// image_gen menerima paling banyak 5 gambar acuan per panggilan (uji nyata 25 Nov 2026,
// uji-codex/2026-11-25-intro/hasil/CATATAN.md). Lampiran dibatasi di sini, tidak digabung jadi lembar kontak.
export const CODEX_REFERENCE_MAX = 5;

export const isCodexPanel = (projectId, panelId) => findPanel(projectId, panelId).panel.model === CODEX_MODEL;

/**
 * Gambar acuan untuk `--image`, urut `panel.assetIds`: gambar utama aktif tiap aset (bukan Gaya),
 * lalu detail wajah Karakter. `mentions` (id aset -> token) dipakai composePrompt seperti alur Topview.
 */
function attachmentsFor(project, panel) {
  const attachments = [];
  const mentions = new Map();
  const faces = new Map();
  const references = [];
  const textOnly = [];
  const candidates = [];
  for (const id of panel.assetIds) {
    const asset = project.assets.find((item) => item.id === id);
    if (!asset) continue;
    const label = { assetId: asset.id, name: asset.name, kind: asset.kind };
    const main = asset.images.find((image) => image.id === asset.activeImageId);
    if (asset.kind === 'style') {
      textOnly.push({ ...label, code: 'style', reason: 'Aset Gaya hanya dikirim sebagai teks.' });
      continue;
    }
    if (!main || !fs.existsSync(path.join(assetsDir(project.id), main.file))) {
      textOnly.push({ ...label, code: 'no-image', reason: 'Aset belum punya gambar, dikirim sebagai teks.' });
      continue;
    }
    const faceImages = asset.kind === 'character'
      ? asset.faceImages.filter((face) => fs.existsSync(path.join(assetsDir(project.id), face.file)))
      : [];
    candidates.push({ asset, label, main, faceImages });
  }
  // Detail wajah dipangkas ke batas image_gen dengan aturan yang sama dengan batas acuan model Topview
  // (shareFaces): gambar utama tidak pernah dibuang, sisa tempat dibagi bergilir antar Karakter.
  const sent = shareFaces(new Map(candidates.map((item) => [item.asset.id, item.faceImages.length])), panel.prompt, CODEX_REFERENCE_MAX);
  let droppedFaces = 0;
  for (const { asset, label, main, faceImages } of candidates) {
    const kept = faceImages.slice(0, sent.get(asset.id));
    droppedFaces += faceImages.length - kept.length;
    const token = `image${attachments.length + 1}`;
    mentions.set(asset.id, token);
    attachments.push({ file: main.file, text: `<<@${token}>>: main ${ROLE[asset.kind]} reference "${asset.name}".` });
    for (const face of kept) attachments.push({ file: face.file, text: `Face close-up of "${asset.name}".` });
    faces.set(asset.id, kept.length);
    // Bentuk sama dengan acuan Topview supaya daftar aset di dialog Generate bisa dipakai ulang.
    references.push({ ...label, faceNodeIds: kept.map((face) => face.id) });
  }
  return { attachments, mentions, faces, references, textOnly, droppedFaces };
}

function orientation(ratio) {
  const [w, h] = String(ratio).split(':').map(Number);
  if (!w || !h || w === h) return 'square';
  return w > h ? 'landscape' : 'portrait';
}

/** Teks yang dikirim ke Codex lewat stdin. `target` path hasil yang diminta. */
export function codexInstruction({ prompt, attachments, aspectRatio, target }) {
  const lines = [
    'Create exactly one image with the image_gen tool for one storyboard panel of a music video.',
    `Aspect ratio: ${aspectRatio} (${orientation(aspectRatio)}). Use the image_gen size closest to this ratio.`,
  ];
  if (attachments.length) {
    lines.push(
      '',
      'Attached images, in attachment order:',
      ...attachments.map((item, index) => `${index + 1}. ${item.text}`),
      'Pass every attached image to image_gen as a reference image (at most 5, which this list never exceeds).',
      'A token like <<@image1>> in the prompt means attachment 1. Keep the face, hair, body and outfit of each referenced person consistent with the attachments.',
    );
  }
  lines.push(
    '',
    `Save the final image as a PNG file at exactly this path: ${target}`,
    'If image_gen stores the file somewhere else, copy it to that path.',
    'Do not create or change any other file, and do not run commands other than what is needed to save the image there.',
    'When finished, reply with one line: the path of the saved image.',
    '',
    'Image prompt:',
    prompt,
  );
  return lines.join('\n');
}

const statusProblem = (status) => {
  if (status.state === 'ready') return null;
  if (status.state === 'not-installed') return `${codexError('not-installed').message} Pasang Codex CLI, atau pilih model Topview.`;
  if (status.state === 'not-logged-in') return codexError('not-logged-in').message;
  return `Status login Codex tidak terbaca. ${status.detail || ''}`.trim();
};

/** Rencana satu panel Codex, bentuknya mengikuti rencana Topview untuk dialog Generate. Tidak menjalankan Codex. */
export function planCodexPanel(projectId, panelId, status) {
  const { project, scene, panel } = findPanel(projectId, panelId);
  const { attachments, mentions, faces, references, textOnly, droppedFaces } = attachmentsFor(project, panel);
  const prompt = composePrompt(project, scene, panel, mentions, faces);
  const aspectRatio = panel.aspectRatio || project.settings.aspectRatio;
  const problems = [];
  const notes = [];
  const statusText = statusProblem(status);
  if (statusText) problems.push(statusText);
  if (references.length > CODEX_REFERENCE_MAX) {
    problems.push(`Panel ini punya ${references.length} aset bergambar, Codex (image_gen) menerima paling banyak ${CODEX_REFERENCE_MAX} gambar acuan. Kurangi aset yang di-@ atau dipilih di panel ini.`);
  } else if (droppedFaces) {
    notes.push(`${droppedFaces} detail wajah tidak ikut dikirim ke Codex karena batas ${CODEX_REFERENCE_MAX} gambar acuan image_gen.`);
  }
  if (!panel.prompt.trim()) problems.push('Prompt panel masih kosong.');
  if (hasActiveJob(panel)) problems.push('Panel ini masih membuat gambar.');
  return {
    panelId,
    engine: 'codex',
    sceneTitle: scene.title,
    panelTitle: panel.title,
    assets: panel.assetIds.map((id) => project.assets.find((asset) => asset.id === id)).filter(Boolean).map(({ id, kind, name }) => ({ id, kind, name })),
    modelSource: 'panel',
    model: CODEX_MODEL,
    modelName: CODEX_NAME,
    taskType: attachments.length ? 'image_edit' : 'text_to_image',
    parameters: { aspectRatio },
    references,
    textOnlyAssets: textOnly,
    referenceIssues: [],
    withoutReferences: false,
    canSendWithoutReferences: false,
    inputs: attachments,
    droppedFaces,
    referenceMax: CODEX_REFERENCE_MAX,
    composedPrompt: prompt,
    prompt: codexInstruction({ prompt, attachments, aspectRatio, target: `<folder sementara job>/${RESULT_NAME}` }),
    estimate: null,
    costEstimate: null,
    notes,
    problems,
  };
}

/** Rencana panel Codex untuk dialog dan untuk kirim; status login dicek sekali per permintaan. */
export async function planCodex(projectId, panelIds) {
  if (!panelIds.length) return [];
  const status = await getCodexStatus();
  return panelIds.map((id) => planCodexPanel(projectId, id, status));
}

// --- Antrean (satu proses Codex sekaligus, untuk semua proyek) ---

const queue = [];
let running = null; // { panelId, controller }

export function enqueueCodex(plans, projectId) {
  for (const plan of plans) {
    setPanelJob(plan.panelId, {
      engine: 'codex',
      status: 'queued',
      queuedAt: new Date().toISOString(),
      model: CODEX_MODEL,
      modelName: CODEX_NAME,
      taskType: plan.taskType,
      parameters: plan.parameters,
      prompt: plan.composedPrompt,
      attachments: plan.inputs,
      assetIds: plan.assets.map((asset) => asset.id),
    });
    queue.push(plan.panelId);
  }
  log('info', `${plans.length} panel masuk antrean Codex. Memakai jatah Codex di PC ini, bukan kredit Topview.`, { projectId });
  pump();
}

/** Batalkan job Codex panel ini, yang masih antre maupun yang sedang berjalan. */
export async function cancelCodex(panelId) {
  const index = queue.indexOf(panelId);
  if (index >= 0) {
    queue.splice(index, 1);
    setPanelJob(panelId, null);
    return;
  }
  if (running?.panelId === panelId) {
    running.controller.abort();
    await running.done;
    return;
  }
  // Job tertinggal tanpa proses (misalnya antrean kosong setelah galat tak terduga).
  setPanelJob(panelId, null);
}

let pumping = false;
async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    while (queue.length) {
      const panelId = queue.shift();
      const controller = new AbortController();
      running = { panelId, controller };
      running.done = runJob(panelId, controller.signal).catch((err) => {
        log('error', `Job Codex panel ${panelId} berhenti tak terduga: ${err.message}`);
        failCodex(panelId, null, codexError('failed', err.message));
      });
      await running.done;
      running = null;
    }
  } finally {
    pumping = false;
  }
}

function panelLabel(scene, panel) {
  return `${scene.title} / ${panel.title}`;
}

function failCodex(panelId, job, error) {
  let found;
  try {
    found = locatePanel(panelId);
  } catch {
    return; // panel sudah dihapus
  }
  const current = job || found.panel.job || {};
  if (error.code === 'cancelled') {
    setPanelJob(panelId, null);
    log('info', `${panelLabel(found.scene, found.panel)}: generate Codex dibatalkan.`, { projectId: found.project.id });
    return;
  }
  const message = errorText(error);
  setPanelJob(panelId, { ...current, status: 'failed', stage: 'codex', error: message, errorCode: error.code });
  log('error', `${panelLabel(found.scene, found.panel)}: gagal (codex). ${message}`, { projectId: found.project.id, detail: { errorCode: error.code } });
}

async function runJob(panelId, signal) {
  let found;
  try {
    found = locatePanel(panelId);
  } catch {
    return; // panel atau proyeknya dihapus saat antre
  }
  if (found.panel.job?.status !== 'queued') return;
  const job = { ...found.panel.job, status: 'running', startedAt: new Date().toISOString() };
  setPanelJob(panelId, job);

  const status = await getCodexStatus();
  if (status.state !== 'ready') {
    const code = status.state === 'not-installed' ? 'not-installed' : status.state === 'not-logged-in' ? 'not-logged-in' : 'failed';
    return failCodex(panelId, job, codexError(code, status.detail));
  }
  const projectId = found.project.id;
  const files = job.attachments.map((item) => path.join(assetsDir(projectId), item.file));
  const missing = files.find((file) => !fs.existsSync(file));
  if (missing) return failCodex(panelId, job, codexError('failed', `Gambar acuan ${path.basename(missing)} sudah tidak ada. Buka dialog Generate lagi.`));

  // Folder kosong baru per job: Codex hanya boleh menulis di sini, bukan di folder data proyek.
  const jobDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-codex-'));
  let result;
  try {
    const prompt = codexInstruction({ prompt: job.prompt, attachments: job.attachments, aspectRatio: job.parameters.aspectRatio, target: path.join(jobDir, RESULT_NAME) });
    result = await runCodexImage({ prompt, images: files, jobDir, signal, timeoutMs: CODEX_TIMEOUT_MS });
  } finally {
    // Hasil sudah dibaca ke memori; folder sementara job dibuang supaya /tmp (RAM) tidak menumpuk PNG.
    await fsp.rm(jobDir, { recursive: true, force: true });
  }
  log(result.ok ? 'info' : 'warn', `Codex (gambar panel): ${result.ok ? `selesai, hasil dari ${result.source}` : result.error.message}`, {
    projectId,
    detail: { codex: { ms: result.ms, threadId: result.threadId, outcome: result.ok ? 'done' : result.error.code } },
  });
  if (!result.ok) return failCodex(panelId, job, result.error);

  let current;
  try {
    current = locatePanel(panelId);
  } catch {
    return; // panel dihapus selagi Codex bekerja
  }
  const imageId = newId('img');
  const file = `${imageId}.${result.extension}`;
  await fsp.mkdir(imagesDir(projectId), { recursive: true });
  await fsp.writeFile(path.join(imagesDir(projectId), file), result.bytes);
  addPanelImage(panelId, {
    id: imageId,
    file,
    bytes: result.bytes.length,
    model: CODEX_MODEL,
    modelName: CODEX_NAME,
    taskType: job.taskType,
    parameters: job.parameters,
    prompt: job.prompt,
    assetIds: job.assetIds || [],
    referenceNodeIds: [],
    canvasId: null,
    nodeId: null,
    taskId: null,
    createdAt: new Date().toISOString(),
    // Tanpa kredit Topview: log kredit Topview tidak dipanggil (biaya.js membaca `quota`).
    cost: { quota: 'codex', estimate: null, actual: null },
  });
  log('info', `${panelLabel(current.scene, current.panel)}: gambar Codex tersimpan (${file}). Memakai jatah Codex, bukan kredit.`, { projectId });
}

/** Saat server mulai: proses Codex lama sudah mati, jadi job Codex yang belum selesai ditandai gagal. */
export function failInterruptedCodex(panel) {
  setPanelJob(panel.id, {
    ...panel.job,
    status: 'failed',
    stage: 'codex',
    error: 'Aplikasi ditutup sebelum Codex selesai. Tekan Generate lagi.',
    errorCode: 'interrupted',
  });
}

// --- Frame klip: gambar Codex diunggah ke canvas proyek seperti gambar aset (tanpa kredit) ---

/**
 * Gambar Codex yang dipakai sebagai frame klip belum ada di canvas Topview. Diunggah sekali per canvas
 * (prepare, PUT, media node), lalu nodeId disimpan di gambar, jadi clip-plan memperlakukannya seperti
 * gambar Topview. Dipanggil sebelum node frame dibaca.
 */
export async function placeCodexFrames(project, clips) {
  const canvasId = project.settings.canvasId;
  for (const { scene, clip } of clips) {
    for (const frame of [clip.startFrame, clip.endFrame].filter(Boolean)) {
      const panel = scene.panels.find((item) => item.id === frame.panelId);
      const image = panel?.images.find((item) => item.id === frame.imageId);
      if (!image || image.model !== CODEX_MODEL || (image.nodeId && image.canvasId === canvasId)) continue;
      try {
        const bytes = await fsp.readFile(path.join(imagesDir(project.id), image.file));
        const mime = image.file.endsWith('.png') ? 'image/png' : 'image/jpeg';
        const objectKey = await topview.uploadImage({ canvasId, fileName: image.file, bytes, mime });
        const size = cardSize(image.parameters?.aspectRatio);
        const slot = findFreeSlot(await topview.getCanvasNodeBoxes(canvasId), Math.max(0, project.scenes.indexOf(scene)), size);
        const media = await topview.createMediaNode({ canvasId, url: objectKey, mimeType: mime, title: `${scene.title} / ${panel.title} (Codex)`, ...slot });
        setPanelImageNode(panel.id, image.id, { canvasId, nodeId: media.nodeId });
        log('info', `${scene.title} / ${panel.title}: gambar Codex diunggah ke canvas sebagai frame klip (tanpa kredit).`, { projectId: project.id });
      } catch (err) {
        throw new topview.TopviewError(`Gambar Codex panel "${panel.title || 'Tanpa judul'}" gagal diunggah ke canvas Topview: ${err.message}`, {
          code: err.code,
          status: err.status || 502,
        });
      }
    }
  }
}
