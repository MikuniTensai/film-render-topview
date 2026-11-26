// Gambar panel lewat Codex CLI di PC ini (model panel "codex", permintaan Ay 25 Nov 2026).
// Tanpa Topview dan tanpa kredit: yang terpakai jatah Codex Ay. Job tetap di panel.job dengan
// status yang sama dengan generate Topview (queued, running, failed), satu proses Codex sekaligus.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CODEX_TIMEOUT_MS, assetsDir, imagesDir, marksDir, trashDir } from './config.mjs';
import { log } from './bus.mjs';
import { PngError, decodePng, encodePng } from './png.mjs';
import { MarkImageError, boxProblem, cropForCodex, featherFor, pasteMark } from './mark-image.mjs';
import {
  ConflictError,
  InputError,
  MAX_OUTFIT_IMAGES,
  OUTFIT_LIMITS,
  addOutfitImage,
  addPanelImage,
  findOutfit,
  findPanel,
  hasActiveJob,
  locateOutfit,
  locatePanel,
  newId,
  setOutfitJob,
  setPanelImageNode,
  setPanelJob,
  sha256,
} from './store.mjs';
import { cardSize, composePrompt, findFreeSlot, outfitCountText, outfitFields, outfitIdsOf, panelOutfits, shareFaces } from './plan.mjs';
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
 * Gambar acuan untuk `--image`, urut `panel.assetIds`: gambar utama aktif tiap aset (bukan Gaya), atau gambar
 * setelan bila Karakter bersetelan (kontrak-busana.md bagian 4), lalu detail wajah Karakter. `mentions`
 * (id aset -> token) dipakai composePrompt seperti alur Topview. `blocked`: setelan tanpa gambar, menahan kirim.
 */
function attachmentsFor(project, panel, outfits) {
  const attachments = [];
  const mentions = new Map();
  const faces = new Map();
  const references = [];
  const textOnly = [];
  const candidates = [];
  const blocked = [];
  for (const id of panel.assetIds) {
    const asset = project.assets.find((item) => item.id === id);
    if (!asset) continue;
    const worn = outfits.get(id);
    const label = { assetId: asset.id, name: asset.name, kind: asset.kind, ...outfitFields(worn) };
    const owner = worn ? worn.outfit : asset;
    const main = owner.images.find((image) => image.id === owner.activeImageId);
    if (asset.kind === 'style') {
      textOnly.push({ ...label, code: 'style', reason: 'Aset Gaya hanya dikirim sebagai teks.' });
      continue;
    }
    if (worn && !main) {
      blocked.push(`Setelan "${worn.outfit.name}" milik ${asset.name} belum punya gambar. Buat atau unggah gambarnya, atau sebut karakternya tanpa setelan.`);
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
    const wardrobe = label.outfitName ? `, wardrobe "${label.outfitName}"` : '';
    attachments.push({ file: main.file, text: `<<@${token}>>: main ${ROLE[asset.kind]} reference "${asset.name}"${wardrobe}.` });
    for (const face of kept) attachments.push({ file: face.file, text: `Face close-up of "${asset.name}".` });
    faces.set(asset.id, kept.length);
    // Bentuk sama dengan acuan Topview supaya daftar aset di dialog Generate bisa dipakai ulang.
    references.push({ ...label, faceNodeIds: kept.map((face) => face.id) });
  }
  return { attachments, mentions, faces, references, textOnly, droppedFaces, blocked };
}

function orientation(ratio) {
  const [w, h] = String(ratio).split(':').map(Number);
  if (!w || !h || w === h) return 'square';
  return w > h ? 'landscape' : 'portrait';
}

// Kepala dan penutup daftar lampiran per jenis job. Teks panel sama dengan sebelum v8 (tolok ukur 1).
const PURPOSE = {
  panel: {
    head: 'Create exactly one image with the image_gen tool for one storyboard panel of a music video.',
    keep: 'A token like <<@image1>> in the prompt means attachment 1. Keep the face, hair, body and outfit of each referenced person consistent with the attachments.',
  },
  outfit: {
    head: 'Create exactly one image with the image_gen tool: a full-body character turnaround sheet that fixes one wardrobe for a music video character.',
    keep: 'Keep the face, hair and body of the person from the identity and face references. Take clothing only from the wardrobe references.',
  },
  // Tandai (docs/kontrak-tandai.md bagian 4.2): lampiran pertama potongan yang diedit, sisanya acuan.
  mark: {
    head: 'Edit exactly one image with the image_gen tool: redo one marked part of a music video still.',
    keep: 'Attachment 1 is the image to edit. Every other attachment is a reference only: do not copy its pose, framing, background, or lighting.',
  },
};

/** Teks yang dikirim ke Codex lewat stdin. `target` path hasil yang diminta. */
export function codexInstruction({ prompt, attachments, aspectRatio, target, purpose = 'panel' }) {
  const lines = [PURPOSE[purpose].head, `Aspect ratio: ${aspectRatio} (${orientation(aspectRatio)}). Use the image_gen size closest to this ratio.`];
  if (attachments.length) {
    lines.push(
      '',
      'Attached images, in attachment order:',
      ...attachments.map((item, index) => `${index + 1}. ${item.text}`),
      'Pass every attached image to image_gen as a reference image (at most 5, which this list never exceeds).',
      PURPOSE[purpose].keep,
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

export const statusProblem = (status) => {
  if (status.state === 'ready') return null;
  if (status.state === 'not-installed') return `${codexError('not-installed').message} Pasang Codex CLI, atau pilih model Topview.`;
  if (status.state === 'not-logged-in') return codexError('not-logged-in').message;
  return `Status login Codex tidak terbaca. ${status.detail || ''}`.trim();
};

/** Rencana satu panel Codex, bentuknya mengikuti rencana Topview untuk dialog Generate. Tidak menjalankan Codex. */
export function planCodexPanel(projectId, panelId, status) {
  const { project, scene, panel } = findPanel(projectId, panelId);
  const outfits = panelOutfits(project, panel);
  const { attachments, mentions, faces, references, textOnly, droppedFaces, blocked } = attachmentsFor(project, panel, outfits);
  const prompt = composePrompt(project, scene, panel, mentions, faces, outfits);
  const aspectRatio = panel.aspectRatio || project.settings.aspectRatio;
  const problems = [...blocked];
  const notes = [];
  const statusText = statusProblem(status);
  if (statusText) problems.push(statusText);
  if (references.length > CODEX_REFERENCE_MAX) {
    problems.push(`Panel ini punya ${references.length} aset bergambar${outfitCountText(references)}, Codex (image_gen) menerima paling banyak ${CODEX_REFERENCE_MAX} gambar acuan. Kurangi aset yang di-@ atau dipilih di panel ini.`);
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

// --- Antrean (satu proses Codex sekaligus, untuk semua proyek; panel dan desain ulang setelan) ---

const queue = []; // id panel (pn_) atau id setelan (os_), urut masuk
let running = null; // { id, controller, done }
const isOutfitId = (id) => id.startsWith('os_');
const setJob = (id, job) => (isOutfitId(id) ? setOutfitJob(id, job) : setPanelJob(id, job));

export function enqueueCodex(plans, projectId) {
  for (const plan of plans) {
    const { project, panel } = findPanel(projectId, plan.panelId);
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
      outfitIds: outfitIdsOf(project, panel),
    });
    queue.push(plan.panelId);
  }
  log('info', `${plans.length} panel masuk antrean Codex. Memakai jatah Codex di PC ini, bukan kredit Topview.`, { projectId });
  pump();
}

/** Batalkan job Codex panel atau setelan ini, yang masih antre maupun yang sedang berjalan. */
export async function cancelCodex(id) {
  const index = queue.indexOf(id);
  if (index >= 0) {
    queue.splice(index, 1);
    setJob(id, null);
    return;
  }
  if (running?.id === id) {
    running.controller.abort();
    await running.done;
    return;
  }
  // Job tertinggal tanpa proses (misalnya antrean kosong setelah galat tak terduga).
  setJob(id, null);
}

let pumping = false;
async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    while (queue.length) {
      const id = queue.shift();
      const controller = new AbortController();
      running = { id, controller };
      const [run, fail] = isOutfitId(id) ? [runOutfitJob, failOutfitCodex] : [runJob, failCodex];
      running.done = run(id, controller.signal).catch((err) => {
        log('error', `Job Codex ${id} berhenti tak terduga: ${err.message}`);
        fail(id, null, codexError('failed', err.message));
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

/** `stage`: "codex" untuk galat Codex, "mark" untuk galat potong dan tempel Tandai (kontrak-tandai.md bagian 5). */
function failCodex(panelId, job, error, stage = 'codex') {
  let found;
  try {
    found = locatePanel(panelId);
  } catch {
    return; // panel sudah dihapus
  }
  const current = job || found.panel.job || {};
  const isMark = current.kind === 'mark';
  if (error.code === 'cancelled') {
    setPanelJob(panelId, null);
    log('info', `${panelLabel(found.scene, found.panel)}: ${isMark ? 'tandai' : 'generate Codex'} dibatalkan.`, { projectId: found.project.id });
    return;
  }
  const message = errorText(error);
  setPanelJob(panelId, { ...current, status: 'failed', stage, error: message, errorCode: error.code });
  log('error', `${panelLabel(found.scene, found.panel)}: ${isMark ? 'tandai gagal' : 'gagal'} (${stage}). ${message}`, { projectId: found.project.id, detail: { errorCode: error.code } });
}

/**
 * Status login, cek berkas acuan, lalu satu `codex exec` di folder sementara baru. Dipakai job panel, setelan, dan
 * tandai. `edit` ({ bytes, text }): gambar yang diedit, ditulis ke folder job dan dilampirkan pertama.
 * Hasil berbentuk runCodexImage; galat sebelum exec juga `{ ok: false, error }`.
 */
async function execCodex(projectId, job, signal, { purpose, label, dialog, edit = null }) {
  const status = await getCodexStatus();
  if (status.state !== 'ready') {
    const code = status.state === 'not-installed' ? 'not-installed' : status.state === 'not-logged-in' ? 'not-logged-in' : 'failed';
    return { ok: false, error: codexError(code, status.detail) };
  }
  const files = job.attachments.map((item) => path.join(assetsDir(projectId), item.file));
  const missing = files.find((file) => !fs.existsSync(file));
  if (missing) return { ok: false, error: codexError('failed', `Gambar acuan ${path.basename(missing)} sudah tidak ada. Buka dialog ${dialog} lagi.`) };

  // Folder kosong baru per job: Codex hanya boleh menulis di sini, bukan di folder data proyek.
  const jobDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-codex-'));
  // Gambar yang diedit di folder tersendiri, bukan di folder job: pencari hasil mengambil gambar terbaru di folder
  // job, jadi masukan di sana akan terbaca sebagai hasil saat Codex selesai tanpa gambar. Juga bukan di folder
  // proyek, supaya job yang batal tidak meninggalkan berkas.
  const editDir = edit ? fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-codex-masuk-')) : null;
  let result;
  try {
    const attachments = edit ? [{ text: edit.text }, ...job.attachments] : job.attachments;
    if (edit) {
      fs.writeFileSync(path.join(editDir, EDIT_NAME), edit.bytes);
      files.unshift(path.join(editDir, EDIT_NAME));
    }
    const prompt = codexInstruction({ prompt: job.prompt, attachments, aspectRatio: job.parameters.aspectRatio, target: path.join(jobDir, RESULT_NAME), purpose });
    result = await runCodexImage({ prompt, images: files, jobDir, signal, timeoutMs: CODEX_TIMEOUT_MS });
  } finally {
    // Hasil sudah dibaca ke memori; folder sementara job dibuang supaya /tmp (RAM) tidak menumpuk PNG.
    await fsp.rm(jobDir, { recursive: true, force: true });
    if (editDir) await fsp.rm(editDir, { recursive: true, force: true });
  }
  log(result.ok ? 'info' : 'warn', `Codex (${label}): ${result.ok ? `selesai, hasil dari ${result.source}` : result.error.message}`, {
    projectId,
    detail: { codex: { ms: result.ms, threadId: result.threadId, outcome: result.ok ? 'done' : result.error.code } },
  });
  return result;
}

async function runJob(panelId, signal) {
  let found;
  try {
    found = locatePanel(panelId);
  } catch {
    return; // panel atau proyeknya dihapus saat antre
  }
  if (found.panel.job?.status !== 'queued') return;
  if (found.panel.job.kind === 'mark') return runMarkJob(panelId, found, signal);
  const job = { ...found.panel.job, status: 'running', startedAt: new Date().toISOString() };
  setPanelJob(panelId, job);
  const projectId = found.project.id;
  const result = await execCodex(projectId, job, signal, { purpose: 'panel', label: 'gambar panel', dialog: 'Generate' });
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
    outfitIds: job.outfitIds ?? {},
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
    error:
      panel.job.kind === 'mark'
        ? 'Aplikasi ditutup sebelum Codex selesai membuat ulang bagian yang ditandai. Buka Tandai lagi, tidak ada versi baru yang tersimpan.'
        : 'Aplikasi ditutup sebelum Codex selesai. Tekan Generate lagi.',
    errorCode: 'interrupted',
  });
}

// --- Tandai: buat ulang satu bagian gambar panel (docs/kontrak-tandai.md bagian 5 dan 6) ---

const EDIT_NAME = 'potongan.png';
export const MARK_CROP_TEXT = 'The image to edit: a square crop of a music video still.';
const SOURCE_MISSING = 'Gambar asal sudah dihapus, jadi bagian yang ditandai tidak bisa ditempel. Tidak ada versi baru.';

/** Job tandai dari mark.mjs masuk antrean yang sama dengan gambar panel dan desain ulang setelan. */
export function enqueueMark(projectId, panelId, job) {
  const { scene, panel } = findPanel(projectId, panelId);
  // Status login Codex dibaca lewat proses lain (await), jadi dua kiriman bisa sama-sama lolos pratinjau.
  if (hasActiveJob(panel)) throw new InputError('Panel ini masih membuat gambar. Tunggu sampai selesai, atau batalkan.');
  setPanelJob(panelId, job);
  queue.push(panelId);
  log('info', `${panelLabel(scene, panel)}: tandai masuk antrean Codex. Memakai jatah Codex di PC ini, bukan kredit Topview.`, { projectId });
  pump();
}

async function runMarkJob(panelId, found, signal) {
  const projectId = found.project.id;
  const job = { ...found.panel.job, status: 'running', startedAt: new Date().toISOString() };
  setPanelJob(panelId, job);
  const fail = (code, message) => failCodex(panelId, job, { code, message, detail: null }, 'mark');
  // Satu tanda per kirim (MARK_LIMITS.marksPerSend). TD8 mengulang langkah di bawah untuk tiap tanda.
  const [mark] = job.marks;
  const origin = found.panel.images.find((image) => image.id === job.fromImageId);
  if (!origin) return fail('source-missing', SOURCE_MISSING);
  let source;
  try {
    source = decodePng(await fsp.readFile(path.join(imagesDir(projectId), origin.file)));
  } catch (err) {
    return fail('bad-source', `Gambar asal tidak bisa dibaca lagi. ${err instanceof PngError ? err.message : 'Berkasnya tidak ada di folder proyek.'}`);
  }
  if (boxProblem(mark.box, source.width, source.height)) return fail('bad-source', 'Ukuran gambar asal berubah sejak pratinjau. Buka Tandai lagi.');
  // shortcut: potong, skala, dan tulis PNG berjalan sinkron (sekitar 0,6 detik per langkah pada gambar 1672 x 941,
  // diukur 26 Nov), jadi server diam selama itu; pindahkan ke worker thread bila terasa di layar.
  const sent = encodePng(cropForCodex(source, mark.crop));
  const result = await execCodex(projectId, { ...job, prompt: mark.prompt, attachments: mark.attachments }, signal, {
    purpose: 'mark',
    label: 'tandai',
    dialog: 'Tandai',
    edit: { bytes: sent, text: MARK_CROP_TEXT },
  });
  if (!result.ok) return failCodex(panelId, job, result.error);

  let current;
  try {
    current = locatePanel(panelId);
  } catch {
    return; // panel dihapus selagi Codex bekerja
  }
  // Jatah Codex sudah terpakai, jadi hasil yang tidak bisa ditempel tetap disimpan. Di trash/ ia tidak butuh pemilik.
  const reject = async (code, message) => {
    const name = `${mark.id}-hasil-ditolak.${result.extension}`;
    await fsp.mkdir(trashDir(projectId), { recursive: true });
    await fsp.writeFile(path.join(trashDir(projectId), name), result.bytes);
    fail(code, `${message} Hasil Codex disimpan di trash/${name}.`);
  };
  if (!current.panel.images.some((image) => image.id === job.fromImageId)) return reject('source-missing', SOURCE_MISSING);
  if (result.extension !== 'png') return reject('not-png', 'Hasil Codex bukan PNG, jadi tidak ditempel.');
  let picture;
  let pasted;
  try {
    picture = decodePng(result.bytes);
    pasted = pasteMark(source, picture, mark.box, mark.crop);
  } catch (err) {
    if (err instanceof MarkImageError) return reject(err.code, err.message);
    if (err instanceof PngError) return reject('bad-result', `Hasil Codex tidak bisa dibaca. ${err.message}`);
    throw err;
  }

  const imageId = newId('img');
  const file = `${imageId}.png`;
  // Ditulis tanpa chunk tambahan gambar asal: kredensial konten (caBX) terikat pada isi lama.
  const bytes = encodePng(pasted.image);
  const cropFile = `${mark.id}-potongan.png`;
  const resultFile = `${mark.id}-hasil.png`;
  await fsp.mkdir(marksDir(projectId), { recursive: true });
  await fsp.writeFile(path.join(marksDir(projectId), cropFile), sent, { flag: 'wx' });
  await fsp.writeFile(path.join(marksDir(projectId), resultFile), result.bytes, { flag: 'wx' });
  await fsp.mkdir(imagesDir(projectId), { recursive: true });
  await fsp.writeFile(path.join(imagesDir(projectId), file), bytes, { flag: 'wx' });
  const { parameters, prompt, assetIds, outfitIds } = structuredClone(origin);
  addPanelImage(
    panelId,
    {
      id: imageId,
      file,
      bytes: bytes.length,
      model: CODEX_MODEL,
      modelName: CODEX_NAME,
      taskType: job.taskType,
      parameters,
      prompt,
      assetIds,
      outfitIds,
      referenceNodeIds: [],
      // Selalu tanpa node walau gambar asalnya buatan Topview: isinya sudah berbeda dari node itu.
      canvasId: null,
      nodeId: null,
      taskId: null,
      createdAt: new Date().toISOString(),
      cost: { quota: 'codex', estimate: null, actual: null },
      mark: {
        fromImageId: job.fromImageId,
        decision: null,
        decidedAt: null,
        marks: [
          {
            id: mark.id,
            box: mark.box,
            crop: mark.crop,
            feather: featherFor(mark.box.side),
            assetId: mark.assetId,
            assetName: mark.assetName,
            scope: mark.scope,
            instruction: mark.instruction,
            outfitId: mark.outfitId,
            prompt: mark.prompt,
            references: mark.attachments.map(({ role, kind, imageId: id, file: name }) => ({ role, kind, imageId: id, file: name })),
            cropFile,
            resultFile,
            resultSize: { width: picture.width, height: picture.height },
            seam: pasted.seam,
            ms: result.ms,
            threadId: result.threadId,
          },
        ],
      },
    },
    { activate: false },
  );
  log('info', `${panelLabel(current.scene, current.panel)}: versi hasil tandai tersimpan (${file}), belum dijadikan gambar aktif. Memakai jatah Codex, bukan kredit.`, { projectId });
}

// --- Desain ulang busana: lembar turnaround setelan lewat Codex (docs/kontrak-busana.md bagian 6) ---

const REDESIGN_ASPECT = '16:9';
// Acuan busana dari aset yang menggambarkan pakaian, bukan orang atau tempat.
const WARDROBE_KINDS = ['style', 'prop', 'custom'];
const MAX_STYLE_IMAGES = 2;
const UPLOADABLE = ['image/png', 'image/jpeg'];
const REDESIGN_NOTE = 'Tanpa kredit Topview. Memakai jatah Codex di PC ini. Satu gambar sekitar 2 menit (uji 25 Nov: 114 sampai 142 detik).';

function checkRedesignInput(project, asset, outfit, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new InputError('Isian desain ulang harus berupa objek.');
  const extra = Object.keys(input).filter((key) => !['model', 'styleImages', 'baseImageId', 'instruction', 'confirm', 'planSha'].includes(key));
  if (extra.length) throw new InputError(`Isian desain ulang tidak dikenal: ${extra.join(', ')}.`);
  if ((input.model ?? CODEX_MODEL) !== CODEX_MODEL) throw new InputError('Desain ulang lewat model Topview belum tersedia di versi ini. Pilih Codex.');
  const styleImages = input.styleImages ?? [];
  if (!Array.isArray(styleImages) || styleImages.length > MAX_STYLE_IMAGES) throw new InputError(`Acuan busana paling banyak ${MAX_STYLE_IMAGES} gambar.`);
  const styles = styleImages.map((item) => {
    const source = project.assets.find((candidate) => candidate.id === item?.assetId);
    if (!source || !WARDROBE_KINDS.includes(source.kind)) throw new InputError('Acuan busana harus gambar aset Gaya, Prop, atau Lainnya di proyek ini.');
    const image = source.images.find((candidate) => candidate.id === item.imageId);
    if (!image) throw new InputError(`Gambar acuan busana tidak ada di aset ${source.name}.`);
    if (!UPLOADABLE.includes(image.mime)) throw new InputError(`Gambar aset ${source.name} bukan PNG atau JPEG.`);
    return { source, image };
  });
  if (new Set(styles.map((item) => item.image.id)).size !== styles.length) throw new InputError('Gambar acuan busana dipilih dua kali.');
  const base = input.baseImageId == null ? null : outfit.images.find((image) => image.id === input.baseImageId);
  if (input.baseImageId != null && !base) throw new InputError('Versi dasar tidak ada di setelan ini.');
  const instruction = input.instruction ?? '';
  if (typeof instruction !== 'string' || instruction.length > OUTFIT_LIMITS.description) {
    throw new InputError(`Instruksi tambahan berupa teks, maksimal ${OUTFIT_LIMITS.description} karakter.`);
  }
  return { styles, base, instruction: instruction.trim() };
}

/** Teks gambar desain ulang (kontrak 6.3). Aturan busana diambil dari gaya proyek, tidak ditulis mati di sini. */
export function outfitPrompt({ asset, outfit, instruction, stylePrompt }) {
  const person = asset.description.trim();
  const wardrobe = outfit.description.trim();
  const lines = [
    'Sheet layout: one full-body character turnaround sheet of the same person, shown three times from head to shoes: front view, three-quarter view, back view. Neutral standing pose, arms relaxed. Plain light seamless background. No text, no labels, no logos, no watermark.',
    '',
    `Person: ${asset.name}.${person ? ` ${person}` : ''}`,
    `Wardrobe "${outfit.name}"${wardrobe ? `: ${wardrobe}` : '.'}`,
  ];
  if (instruction) lines.push(`Additional instruction: ${instruction}`);
  if (stylePrompt.trim()) {
    lines.push(
      '',
      'Project style rules. Follow every clothing, wardrobe, and modesty rule below. Ignore set, location, lighting, and camera directions in them for this sheet:',
      stylePrompt.trim(),
    );
  }
  return lines.join('\n');
}

/** Rencana desain ulang, bentuknya mengikuti rencana panel Codex supaya dialog Generate bisa dipakai ulang. */
export function planOutfitRedesign(projectId, assetId, outfitId, input, status) {
  const { project, asset, outfit } = findOutfit(projectId, assetId, outfitId);
  const { styles, base, instruction } = checkRedesignInput(project, asset, outfit, input);
  const problems = [];
  const statusText = statusProblem(status);
  if (statusText) problems.push(statusText);
  const inputs = [];
  const main = asset.images.find((image) => image.id === asset.activeImageId);
  if (!main) problems.push(`${asset.name} belum punya gambar utama. Desain ulang memakai wajah dan badan dari gambar itu.`);
  else inputs.push({ file: main.file, imageId: main.id, text: `Identity reference for "${asset.name}": keep this person.` });
  const [face] = asset.faceImages;
  if (face) inputs.push({ file: face.file, imageId: face.id, text: `Face close-up of "${asset.name}": keep this face exactly.` });
  if (base) inputs.push({ file: base.file, imageId: base.id, text: `Current version of wardrobe "${outfit.name}": keep what works and apply the changes.` });
  for (const { source, image } of styles) {
    inputs.push({ file: image.file, imageId: image.id, text: `Wardrobe reference from "${source.name}": take the clothing style only, not the person.` });
  }
  const missing = inputs.find((item) => !fs.existsSync(path.join(assetsDir(project.id), item.file)));
  if (missing) problems.push(`Gambar acuan ${missing.file} tidak ada di folder aset proyek.`);
  if (inputs.length > CODEX_REFERENCE_MAX) problems.push(`${inputs.length} gambar acuan, Codex (image_gen) menerima paling banyak ${CODEX_REFERENCE_MAX}.`);
  if (hasActiveJob(outfit)) problems.push('Setelan ini sedang dibuat ulang. Tunggu sampai selesai, atau batalkan.');
  if (outfit.images.length >= MAX_OUTFIT_IMAGES) problems.push(`Setelan ini sudah punya ${MAX_OUTFIT_IMAGES} versi. Hapus versi yang tidak dipakai dulu.`);
  const composedPrompt = outfitPrompt({ asset, outfit, instruction, stylePrompt: project.settings.stylePrompt || '' });
  return {
    assetId,
    outfitId,
    engine: 'codex',
    model: CODEX_MODEL,
    modelName: CODEX_NAME,
    taskType: 'image_edit',
    parameters: { aspectRatio: REDESIGN_ASPECT },
    references: [{ assetId, name: asset.name, kind: asset.kind, outfitId, outfitName: outfit.name }],
    inputs,
    referenceMax: CODEX_REFERENCE_MAX,
    composedPrompt,
    prompt: codexInstruction({ prompt: composedPrompt, attachments: inputs, aspectRatio: REDESIGN_ASPECT, target: `<folder sementara job>/${RESULT_NAME}`, purpose: 'outfit' }),
    estimate: null,
    costEstimate: null,
    notes: [REDESIGN_NOTE],
    problems,
    planSha: sha256(JSON.stringify([CODEX_MODEL, inputs.map((item) => item.file), composedPrompt])),
  };
}

export async function previewOutfitRedesign(projectId, assetId, outfitId, input) {
  findOutfit(projectId, assetId, outfitId); // 404 dan 400 sebelum memanggil codex login status
  return planOutfitRedesign(projectId, assetId, outfitId, input, await getCodexStatus());
}

/** Kirim ke antrean Codex hanya dengan `confirm: true` dan `planSha` rencana terbaru (kontrak 6.2). */
export async function startOutfitRedesign(projectId, assetId, outfitId, input) {
  if (input?.confirm !== true) throw new InputError('Desain ulang butuh konfirmasi dari dialog (confirm: true).');
  const { confirm, planSha, ...rest } = input;
  const plan = await previewOutfitRedesign(projectId, assetId, outfitId, rest);
  if (plan.problems.length) throw new InputError(plan.problems[0]);
  if (planSha !== plan.planSha) throw new ConflictError('plan-changed', 'Rencana desain ulang berubah sejak dialog dibuka. Lihat pratinjaunya lagi.', { plan });
  const job = {
    engine: 'codex',
    status: 'queued',
    queuedAt: new Date().toISOString(),
    model: CODEX_MODEL,
    modelName: CODEX_NAME,
    parameters: plan.parameters,
    prompt: plan.composedPrompt,
    attachments: plan.inputs,
    planSha: plan.planSha,
  };
  setOutfitJob(outfitId, job);
  queue.push(outfitId);
  const { asset, outfit } = findOutfit(projectId, assetId, outfitId);
  log('info', `Desain ulang setelan "${outfit.name}" milik ${asset.name} masuk antrean Codex. Memakai jatah Codex di PC ini, bukan kredit Topview.`, { projectId });
  pump();
  return job;
}

/** Batal: antre dibuang, berjalan dihentikan; job gagal dibersihkan dari setelan. */
export async function cancelOutfitRedesign(projectId, assetId, outfitId) {
  const { outfit } = findOutfit(projectId, assetId, outfitId);
  if (!outfit.job) throw new InputError('Setelan ini tidak sedang dibuat ulang.');
  if (outfit.job.status === 'failed') setOutfitJob(outfitId, null);
  else await cancelCodex(outfitId);
  return findOutfit(projectId, assetId, outfitId).asset;
}

function outfitLabel({ asset, outfit }) {
  return `Setelan "${outfit.name}" milik ${asset.name}`;
}

function failOutfitCodex(outfitId, job, error) {
  let found;
  try {
    found = locateOutfit(outfitId);
  } catch {
    return; // proyek dihapus
  }
  if (error.code === 'cancelled') {
    setOutfitJob(outfitId, null);
    log('info', `${outfitLabel(found)}: desain ulang Codex dibatalkan.`, { projectId: found.project.id });
    return;
  }
  const message = errorText(error);
  setOutfitJob(outfitId, { ...(job || found.outfit.job || {}), status: 'failed', stage: 'codex', error: message, errorCode: error.code });
  log('error', `${outfitLabel(found)}: desain ulang gagal (codex). ${message}`, { projectId: found.project.id, detail: { errorCode: error.code } });
}

async function runOutfitJob(outfitId, signal) {
  let found;
  try {
    found = locateOutfit(outfitId);
  } catch {
    return; // setelan atau proyeknya dihapus saat antre
  }
  if (found.outfit.job?.status !== 'queued') return;
  const job = { ...found.outfit.job, status: 'running', startedAt: new Date().toISOString() };
  setOutfitJob(outfitId, job);
  const projectId = found.project.id;
  const result = await execCodex(projectId, job, signal, { purpose: 'outfit', label: 'desain ulang busana', dialog: 'Desain ulang busana' });
  if (!result.ok) return failOutfitCodex(outfitId, job, result.error);
  try {
    locateOutfit(outfitId);
  } catch {
    return; // proyek dihapus selagi Codex bekerja
  }
  const id = newId('ai');
  const file = `${id}.${result.extension}`;
  // Folder assets/ dan awalan ai_: disajikan /asset-images seperti gambar aset lain.
  await fsp.mkdir(assetsDir(projectId), { recursive: true });
  await fsp.writeFile(path.join(assetsDir(projectId), file), result.bytes, { flag: 'wx' });
  addOutfitImage(outfitId, {
    id,
    file,
    mime: result.extension === 'png' ? 'image/png' : 'image/jpeg',
    bytes: result.bytes.length,
    source: 'codex',
    from: null,
    model: CODEX_MODEL,
    inputs: job.attachments.map((item) => item.imageId),
    originalName: null,
  });
  log('info', `${outfitLabel(locateOutfit(outfitId))}: versi baru dari Codex tersimpan (${file}). Memakai jatah Codex, bukan kredit.`, { projectId });
}

/** Saat server mulai: job desain ulang Codex yang belum selesai ditandai gagal (prosesnya sudah mati). */
export function failInterruptedOutfits(project) {
  for (const asset of project.assets) {
    for (const outfit of asset.outfits) {
      if (outfit.job?.engine !== 'codex' || outfit.job.status === 'failed') continue;
      setOutfitJob(outfit.id, {
        ...outfit.job,
        status: 'failed',
        stage: 'codex',
        error: 'Aplikasi ditutup sebelum Codex selesai. Tekan Coba lagi.',
        errorCode: 'interrupted',
      });
    }
  }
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
