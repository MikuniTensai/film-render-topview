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
import {
  assetCharCount,
  cardSize,
  composePrompt,
  faceNodeIds,
  findFreeSlot,
  outfitCountText,
  outfitFields,
  outfitIdsOf,
  outfitStatus,
  panelOutfits,
  referenceInputs,
  referenceStatus,
  resolveParameters,
  shareFaces,
  validatePrompt,
} from './plan.mjs';
import { refreshProjection } from './asset-topview.mjs';
import { learnReferenceLimit, referenceLimit } from './reference-limits.mjs';
import { cancelCodex, enqueueCodex, failInterruptedCodex, failInterruptedOutfits, isCodexPanel, planCodex } from './codex-image.mjs';

const POLL_TIMEOUT = 15 * 60_000;
const POLL_MAX_FAILURES = 5;
const MAX_IN_FLIGHT = 3;
const BATCH_LIMIT = 30;

const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function panelLabel(scene, panel) {
  return `${scene.title} / ${panel.title}`;
}

const TEXT_ONLY_REASON = {
  style: 'Aset Gaya hanya dikirim sebagai teks.',
  'no-image': 'Aset belum punya gambar, dikirim sebagai teks.',
  webp: 'Gambar WebP tidak bisa diunggah ke Topview, aset dikirim sebagai teks.',
};
const ISSUE_MESSAGE = {
  'not-mounted': 'belum terpasang di canvas. Pasang ke canvas dulu, atau kirim tanpa acuan.',
  'no-primary': 'gambar utamanya belum dikirim ke kartu di canvas. Pasang ke canvas lagi, atau kirim tanpa acuan.',
  pending: 'menunggu Topview selesai memproses kartunya. Coba lagi sebentar, atau kirim tanpa acuan.',
  'no-faces': 'punya detail wajah yang belum dikirim ke canvas. Pasang ke canvas lagi, atau kirim tanpa acuan.',
};
// Kalimat sesudah `Setelan "<setelan>" milik <nama>` (kontrak-busana.md bagian 4).
const OUTFIT_ISSUE = {
  'outfit-not-mounted': 'belum dipasang ke canvas. Pasang ke canvas lagi, atau kirim tanpa acuan.',
  'outfit-pending': 'menunggu Topview selesai memproses kartunya. Coba lagi sebentar, atau kirim tanpa acuan.',
  'outfit-no-primary': 'gambarnya belum dikirim ke kartu di canvas. Pasang ke canvas lagi, atau kirim tanpa acuan.',
  'outfit-no-image': 'belum punya gambar. Buat atau unggah gambarnya, atau sebut karakternya tanpa setelan.',
};

/**
 * Aset panel dipilah: acuan yang siap dikirim, aset teks saja, dan aset yang
 * seharusnya jadi acuan tapi belum siap (kontrak-aset.md bagian 7.4). Karakter
 * bersetelan memakai kartu setelan; detail wajahnya tetap dari kartu aset.
 */
function sortAssets(project, panel, canvasId, outfits) {
  const references = [];
  const textOnly = [];
  const issues = [];
  for (const id of panel.assetIds) {
    const asset = project.assets.find((item) => item.id === id);
    const worn = outfits.get(id);
    const status = worn ? outfitStatus(asset, worn.outfit, canvasId) : referenceStatus(asset, canvasId);
    const label = { assetId: asset.id, name: asset.name, kind: asset.kind, ...outfitFields(worn) };
    if (status === 'ready') {
      const mapping = (worn ? worn.outfit : asset).topview[canvasId];
      references.push({ ...label, nodeId: mapping.nodeId, shortCode: mapping.shortCode, faceNodeIds: faceNodeIds(asset, asset.topview[canvasId]) });
    } else if (TEXT_ONLY_REASON[status]) textOnly.push({ ...label, code: status, reason: TEXT_ONLY_REASON[status] });
    else if (OUTFIT_ISSUE[status]) issues.push({ ...label, code: status, message: `Setelan "${worn.outfit.name}" milik ${asset.name} ${OUTFIT_ISSUE[status]}` });
    else issues.push({ ...label, code: status, message: `Aset "${asset.name}" ${ISSUE_MESSAGE[status]}` });
  }
  return { references, textOnly, issues };
}

/**
 * Menyusun rencana satu panel: model panel atau model proyek (G1, KV1), taskType
 * dari ada tidaknya acuan (B2), parameter dari pengaturan proyek yang disesuaikan
 * ke model itu. `withoutReferences` = Ay memilih "kirim tanpa acuan" di dialog.
 */
function planPanel(projectId, panelId, capabilities, { withoutReferences = false } = {}) {
  const { project, scene, panel } = findPanel(projectId, panelId);
  const canvasId = project.settings.canvasId;
  const modelId = panel.model || project.settings.model;
  const modelSource = panel.model ? 'panel' : 'project';
  const capability = capabilities.models.find((item) => item.model === modelId);
  const assets = panel.assetIds
    .map((id) => project.assets.find((asset) => asset.id === id))
    .map(({ id, kind, name }) => ({ id, kind, name }));
  const outfits = panelOutfits(project, panel);
  const sorted = sortAssets(project, panel, canvasId, outfits);
  const wantsReferences = sorted.references.length + sorted.issues.length > 0;
  const base = {
    panelId,
    sceneTitle: scene.title,
    panelTitle: panel.title,
    assets,
    modelSource,
    textOnlyAssets: sorted.textOnly,
    referenceIssues: sorted.issues,
    withoutReferences: Boolean(withoutReferences && wantsReferences),
    canSendWithoutReferences: false,
  };
  const problems = [];

  if (!capability) {
    const where = modelSource === 'panel' ? 'Pilih model lain di panel ini.' : 'Pilih model lain di Pengaturan.';
    const prompt = composePrompt(project, scene, panel, null, null, outfits);
    return {
      ...base,
      prompt,
      assetChars: assetCharCount(project, panel, null, null, outfits),
      modelName: modelId,
      taskType: null,
      references: [],
      inputs: [],
      parameters: {},
      notes: [],
      problems: [`Model "${modelId}" tidak ada di daftar Topview. ${where}`],
    };
  }

  let references = [];
  let droppedFaces = 0;
  // `max` sudah batas efektif (reference-limits.mjs), bukan selalu angka capabilities.
  const role = capability.tasks.image_edit?.roles.find((item) => item.role === 'reference_image');
  if (wantsReferences && !withoutReferences) {
    base.canSendWithoutReferences = true;
    if (!role) {
      problems.push(`${capability.displayName} tidak menerima gambar acuan. Kirim tanpa acuan (aset dikirim sebagai teks), atau pilih model lain.`);
    } else {
      for (const issue of sorted.issues) problems.push(issue.message);
      // Batas dihitung per gambar yang dikirim: kartu aset ditambah detail wajahnya. Gambar utama aset tidak pernah
      // dibuang; detail wajah dibagi rata antar aset (mengubah keputusan Ay 26, menunggu konfirmasi Ay).
      const sent = shareFaces(new Map(sorted.references.map((item) => [item.assetId, item.faceNodeIds.length])), panel.prompt, role.max);
      references = sorted.references.map((item) => ({ ...item, faceNodeIds: item.faceNodeIds.slice(0, sent.get(item.assetId)) }));
      droppedFaces = referenceInputs(sorted.references).length - referenceInputs(references).length;
      if (references.length > role.max) {
        const faces = droppedFaces ? ' tanpa detail wajah' : '';
        problems.push(
          `Panel ini punya ${references.length} acuan gambar${outfitCountText(references)}${faces}, ${capability.displayName} menerima paling banyak ${role.max}. Kurangi aset yang di-@ atau dipilih di panel ini, atau kirim tanpa acuan.`,
        );
      }
    }
  }

  const taskType = references.length ? 'image_edit' : 'text_to_image';
  const task = capability.tasks[taskType];
  const mentions = new Map(references.map((item) => [item.assetId, item.shortCode]));
  const faces = new Map(references.map((item) => [item.assetId, item.faceNodeIds.length]));
  const prompt = composePrompt(project, scene, panel, mentions, faces, outfits);
  const assetChars = assetCharCount(project, panel, mentions, faces, outfits);
  const outfitChars = outfits.size ? assetChars - assetCharCount(project, panel, mentions, faces) : 0;
  const inputs = referenceInputs(references);

  let resolved = { parameters: {}, notes: [], problems: [] };
  if (task) resolved = resolveParameters({ displayName: capability.displayName, ...task }, project.settings, panel);
  else problems.push(`${capability.displayName} tidak bisa membuat gambar tanpa acuan. Pilih model lain.`);
  const promptProblem = validatePrompt(panel, prompt, assetChars, outfitChars);
  if (promptProblem) problems.push(promptProblem);
  if (hasActiveJob(panel)) problems.push('Panel ini masih membuat gambar.');
  return {
    ...base,
    prompt,
    assetChars,
    model: capability.model,
    modelName: capability.displayName,
    taskType,
    references,
    droppedFaces,
    referenceMax: role?.max ?? null,
    inputs,
    parameters: resolved.parameters,
    notes: resolved.notes,
    problems: [...resolved.problems, ...problems],
  };
}

function checkWithoutReferences(panelIds, value) {
  if (value === undefined) return new Set();
  if (!Array.isArray(value) || value.some((id) => !panelIds.includes(id))) {
    throw new InputError('withoutReferences harus daftar id panel yang ikut dipilih.');
  }
  return new Set(value);
}

/** Status proyeksi kartu aset yang dipakai panel terpilih, dibaca ulang sebelum merencanakan. Hanya baca. */
async function refreshPanelAssets(project, panelIds) {
  const assetIds = [...new Set(panelIds.flatMap((id) => findPanel(project.id, id).panel.assetIds))];
  if (assetIds.length) await refreshProjection(project.id, assetIds, project.settings.canvasId);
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

const estimateKey = (plan) => JSON.stringify([plan.taskType, plan.model, plan.inputs.length, plan.parameters]);

// Perkiraan terakhir yang tampil di dialog per panel. Disimpan ke job hanya bila rencana yang dikirim
// sama dengan yang diperkirakan; generate tanpa dialog tidak memanggil perkiraan (biaya tidak dikarang).
const ESTIMATE_TTL = 10 * 60_000;
const shownEstimates = new Map(); // panelId -> { key, estimate, at }

function confirmedEstimate(plan) {
  const shown = shownEstimates.get(plan.panelId);
  shownEstimates.delete(plan.panelId);
  if (!shown || Date.now() - shown.at > ESTIMATE_TTL || shown.key !== estimateKey(plan)) return null;
  return shown.estimate;
}

const creditText = (value) => (Number.isFinite(value) ? `${value.toLocaleString('id-ID')} kredit` : 'tidak diketahui');

/** Rencana + perkiraan kredit, untuk dialog konfirmasi. Tidak mengirim apa pun yang berbayar. */
export async function previewGeneration(projectId, panelIds, { withoutReferences } = {}) {
  const project = getProject(projectId);
  checkPanelIds(projectId, panelIds);
  const textOnly = checkWithoutReferences(panelIds, withoutReferences);
  // Panel bermodel Codex tidak butuh Topview; yang tersisa tetap lewat alur Topview.
  const codexIds = panelIds.filter((id) => isCodexPanel(projectId, id));
  const topviewIds = panelIds.filter((id) => !codexIds.includes(id));
  const planned = new Map((await planCodex(projectId, codexIds)).map((item) => [item.panelId, item]));
  if (!topviewIds.length) {
    const items = panelIds.map((id) => planned.get(id));
    return { items, readyCount: items.filter((item) => !item.problems.length).length, total: 0, balance: null, canvasName: project.settings.canvasName };
  }
  if (!topview.isConnected()) throw new topview.NotConnectedError();
  const canvasId = requireCanvas(project);
  await refreshPanelAssets(project, topviewIds);
  const capabilities = await topview.getImageCapabilities(canvasId);
  for (const id of topviewIds) planned.set(id, planPanel(projectId, id, capabilities, { withoutReferences: textOnly.has(id) }));
  const items = panelIds.map((id) => planned.get(id));

  const estimates = new Map();
  const at = new Date().toISOString();
  for (const item of items) {
    if (item.problems.length || item.engine === 'codex') continue;
    const inputImageCount = item.inputs.length;
    const key = estimateKey(item);
    if (!estimates.has(key)) {
      estimates.set(key, {
        ...(await topview.estimateImageCredits({ taskType: item.taskType, model: item.model, inputImageCount, ...item.parameters })),
        at,
      });
    }
    item.costEstimate = estimates.get(key);
    item.estimate = item.costEstimate.credits;
    shownEstimates.set(item.panelId, { key, estimate: item.costEstimate, at: Date.now() });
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

export async function enqueueGeneration(projectId, panelIds, { withoutReferences } = {}) {
  const project = getProject(projectId);
  checkPanelIds(projectId, panelIds);
  const textOnly = checkWithoutReferences(panelIds, withoutReferences);
  const codexIds = panelIds.filter((id) => isCodexPanel(projectId, id));
  const topviewIds = panelIds.filter((id) => !codexIds.includes(id));
  const codexPlans = await planCodex(projectId, codexIds);
  const codexBlocked = codexPlans.find((plan) => plan.problems.length);
  if (codexBlocked) throw new InputError(`${codexBlocked.sceneTitle} / ${codexBlocked.panelTitle}: ${codexBlocked.problems[0]}`);
  if (!topviewIds.length) {
    enqueueCodex(codexPlans, projectId);
    return { queued: codexPlans.length };
  }
  if (!topview.isConnected()) throw new topview.NotConnectedError();
  const canvasId = requireCanvas(project);
  await refreshPanelAssets(project, topviewIds);
  const capabilities = await topview.getImageCapabilities(canvasId);

  const plans = topviewIds.map((id) => planPanel(projectId, id, capabilities, { withoutReferences: textOnly.has(id) }));
  const blocked = plans.find((plan) => plan.problems.length);
  if (blocked) throw new InputError(`${blocked.sceneTitle} / ${blocked.panelTitle}: ${blocked.problems[0]}`);
  if (codexPlans.length) enqueueCodex(codexPlans, projectId);

  let total = 0;
  for (const plan of plans) {
    const costEstimate = confirmedEstimate(plan);
    total += costEstimate?.credits ?? NaN;
    setPanelJob(plan.panelId, {
      status: 'queued',
      queuedAt: new Date().toISOString(),
      canvasId,
      model: plan.model,
      modelName: plan.modelName,
      taskType: plan.taskType,
      parameters: plan.parameters,
      prompt: plan.prompt,
      inputs: plan.inputs,
      assetIds: plan.assets.map((asset) => asset.id),
      outfitIds: outfitIdsOf(project, findPanel(projectId, plan.panelId).panel),
      costEstimate,
    });
    queue.push(plan.panelId);
  }
  log('info', `${plans.length} panel masuk antrean generate. Perkiraan potongan ${creditText(total)} (kredit biasa).`, { projectId });
  pump();
  return { queued: plans.length + codexPlans.length };
}

export async function cancelQueued(projectId, panelId) {
  const { panel } = findPanel(projectId, panelId);
  // Proses Codex lokal bisa dihentikan juga saat berjalan; pesanan Topview tidak.
  if (panel.job?.engine === 'codex' && panel.job.status !== 'failed') return cancelCodex(panelId);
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
  // Tidak dikirim ulang otomatis (berbayar): batasnya hanya dipakai rencana berikutnya.
  const learned = learnReferenceLimit(job.model, message);
  if (learned) {
    log('info', `Batas gambar acuan ${job.modelName || job.model} disimpan: ${learned}. Generate berikutnya memangkas detail wajah ke batas ini.`, {
      projectId: found.project.id,
    });
    emit('models', { model: job.model });
  }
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
      taskType: job.taskType || 'text_to_image',
      model: job.model,
      prompt: job.prompt,
      parameters: job.parameters,
      layout: { ...slot, ...size },
      inputs: job.inputs,
    };

    // Job yang antre sebelum batas acuan dipelajari dari galat panel lain akan ditolak Topview juga.
    const limit = referenceLimit(job.model);
    if (limit && job.inputs?.length > limit) {
      throw new Error(`${job.inputs.length} gambar acuan, batas ${job.modelName || job.model} ${limit}. Buka dialog Generate lagi supaya acuan dipangkas; tidak ada kredit terpakai.`);
    }
    let capabilities = await topview.getImageCapabilities(job.canvasId);
    let result;
    try {
      result = await topview.submitImage({ ...request, capabilityVersion: capabilities.capabilityVersion, commandId: job.commandId });
    } catch (err) {
      if (err.code !== 'CAPABILITY_VERSION_EXPIRED') throw err;
      // Submit pertama ditolak sebelum membuat node, jadi ini niat baru dengan commandId baru.
      capabilities = await topview.getImageCapabilities(job.canvasId, { refresh: true });
      // Rencana yang sudah dikonfirmasi Ay tidak diganti diam-diam (RENCANA-VIDEO aturan 5).
      if (!planStillValid(capabilities, request)) {
        throw new Error('Pilihan model di Topview berubah sejak dialog konfirmasi. Buka dialog generate lagi; tidak ada kredit terpakai.');
      }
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

function planStillValid(capabilities, request) {
  const task = capabilities.models.find((item) => item.model === request.model)?.tasks[request.taskType];
  if (!task) return false;
  const role = task.roles.find((item) => item.role === 'reference_image');
  if (request.inputs?.length && (!role || request.inputs.length > role.max)) return false;
  return Object.entries(request.parameters).every(([key, value]) => !task.enums[key] || task.enums[key].includes(value));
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

    // Dicek sebelum gambar disimpan, jadi gambar yang tampil sudah membawa biayanya.
    const { fields, ...actual } = await topview.findCreditCharge({ taskId: job.taskId, since: job.startedAt });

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
      taskType: job.taskType || 'text_to_image',
      parameters: job.parameters,
      prompt: job.prompt,
      assetIds: job.assetIds || [],
      outfitIds: job.outfitIds ?? {},
      referenceNodeIds: (job.inputs || []).map((input) => input.source.nodeId),
      canvasId: job.canvasId,
      nodeId: job.nodeId,
      taskId: job.taskId,
      createdAt: new Date().toISOString(),
      cost: { estimate: job.costEstimate ?? null, actual },
    });
    log('info', `${panelLabel(scene, panel)}: gambar tersimpan (${file}).`, { projectId: project.id });
    logCharge(project.id, panelLabel(scene, panel), job.costEstimate, actual, fields);
  } catch (err) {
    failJob(panelId, job, 'download', err);
  }
  refreshCredit();
}

/** Satu baris log biaya per pesanan selesai. `fields` = nama field baris log Topview, bahan memperbaiki pencocokan. */
export function logCharge(projectId, label, estimate, actual, fields) {
  const planned = `perkiraan ${creditText(estimate?.credits ?? NaN)}`;
  const message =
    actual.status === 'confirmed'
      ? `${label}: biaya ${planned}, potongan nyata ${creditText(actual.credits)} (log kredit Topview).`
      : `${label}: biaya ${planned}, potongan nyata belum terkonfirmasi. ${actual.reason}`;
  log('info', message, { projectId, detail: fields?.length ? { creditLogFields: fields } : undefined });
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
    failInterruptedOutfits(project);
    for (const scene of project.scenes) {
      for (const panel of scene.panels) {
        const job = panel.job;
        if (!job) continue;
        if (job.engine === 'codex') {
          if (job.status !== 'failed') failInterruptedCodex(panel);
          continue;
        }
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
