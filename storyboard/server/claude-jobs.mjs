// Job Claude: survei proyek baru dan tulis isi scene (kontrak 4.2, 4.4, 4.5, 5).
// Job hanya di memori; tidak ada yang memotong kredit, jadi job yang hilang saat aplikasi ditutup tidak perlu dipulihkan.
import fs from 'node:fs';
import path from 'node:path';
import { CLAUDE_TIMEOUT_MS, assetsDir } from './config.mjs';
import { emit, log } from './bus.mjs';
import * as store from './store.mjs';
import { claudeError, getStatus, runClaude } from './claude-runner.mjs';
import { SURVEY_KINDS, SURVEY_SCHEMAS, SYSTEM_PROMPT, checkAnswers, checkSceneRequest, checkSurveyKind, sceneSchema, scenePrompt, surveyPrompt } from './claude-content.mjs';
import { ASSET_DESCRIPTION_SCHEMA, ASSET_PROPOSAL_SCHEMA, assetDescriptionPrompt, assetProposalPrompt, checkAssetInstruction } from './claude-content.mjs';
import { checkOutfitTextRequest, outfitTextPrompt, outfitTextSchema } from './claude-content.mjs';
import { MARK_TEXT_SCHEMA, markTextPrompt } from './claude-content.mjs';
import { musicLyricsPrompt, musicLyricsSchema } from './claude-content.mjs';
import { musicStyleFromClaude, musicStylePrompt, musicStyleSchema } from './claude-content.mjs';
import { PANEL_POLISH_SCHEMA, panelPolishFromClaude, panelPolishPrompt } from './claude-content.mjs';
import { CLIP_POLISH_SCHEMA, clipCharacterIds, clipPolishFromClaude, clipPolishPrompt, clipPolishRetryPrompt, clipPolishRoom } from './claude-content.mjs';
import { clipPlanner } from './video.mjs';
import { PROMPT_MAX } from './config.mjs';
import { checkScenePanelsRequest, scenePanelsFromClaude, scenePanelsPrompt, scenePanelsSchema, subPanelsPrompt } from './claude-content.mjs';
import { SHEET_FRAMES_MAX, SUB_DEPTH_MAX, childrenOf, depthOf } from './plan.mjs';
import { SCENE_COMMAND_SCHEMA, checkSceneCommandRequest, sceneCommandFromClaude, sceneCommandPrompt } from './claude-content.mjs';
import * as topview from './topview.mjs';
import { markTextRequest } from './mark.mjs';
import { sectionsFromClaude } from './lyrics.mjs';

const KEEP_FINISHED = 20;
// Galat yang menghentikan sisa antrean "tulis semua". invalid-output hanya menggagalkan scene itu.
const STOPPING = new Set(['not-installed', 'not-logged-in', 'usage-limit', 'timeout', 'failed', 'cancelled']);

const jobs = new Map(); // id -> job (dengan controller dan done)
let active = null;

export function snapshot(job) {
  const { controller, done, ...rest } = job;
  return structuredClone(rest);
}

const publish = (job) => emit('claude', snapshot(job));

export function activeSnapshot() {
  return active ? snapshot(active) : null;
}

export function getJob(jobId) {
  const job = jobs.get(jobId);
  if (!job) throw new store.NotFoundError('Job Claude');
  return snapshot(job);
}

function createJob(kind, { projectId = null, fields = [], sceneIds = [], instruction = '' } = {}) {
  if (active) throw new store.ConflictError('busy', 'Claude masih mengerjakan permintaan lain.', { jobId: active.id });
  const job = {
    id: store.newId('cj'),
    kind,
    projectId,
    status: 'running',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    timeoutMs: CLAUDE_TIMEOUT_MS,
    fields,
    instruction,
    items: sceneIds.map((sceneId) => ({ sceneId, status: 'queued', startedAt: null, finishedAt: null, error: null })),
    result: null,
    error: null,
    controller: new AbortController(),
  };
  jobs.set(job.id, job);
  active = job;
  return job;
}

function finish(job, status, error = null) {
  job.status = status;
  job.error = error;
  job.finishedAt = new Date().toISOString();
  active = null;
  const finished = [...jobs.values()].filter((item) => item.status !== 'running');
  for (const old of finished.slice(0, Math.max(0, finished.length - KEEP_FINISHED))) jobs.delete(old.id);
  publish(job);
}

function launch(job, work) {
  publish(job);
  job.done = work(job).catch((err) => {
    log('error', `Job Claude gagal tak terduga: ${err.message}`, { projectId: job.projectId || undefined });
    finish(job, 'failed', claudeError('failed', { detail: err.message }));
  });
}

// Cek login sekali per job: `auth status` lebih bisa dipercaya daripada menebak pesan galat `-p`.
async function preflight() {
  const status = await getStatus();
  if (status.state === 'not-installed' || status.state === 'not-logged-in') return { error: claudeError(status.state) };
  return { cliVersion: status.version };
}

// ---------- Survei ----------

export function startSurvey(body) {
  const kind = body.kind;
  if (!SURVEY_KINDS.includes(kind)) throw new store.InputError('Jenis bantuan survei harus fill, style, atau scenes.');
  const answers = checkAnswers(body.answers);
  checkSurveyKind(kind, answers);
  const job = createJob(`survey-${kind}`);
  launch(job, async () => {
    const check = await preflight();
    if (check.error) return finish(job, 'failed', check.error);
    const result = await runClaude({
      schema: SURVEY_SCHEMAS[kind],
      systemPrompt: SYSTEM_PROMPT,
      prompt: surveyPrompt(kind, answers),
      signal: job.controller.signal,
      meta: { jobId: job.id, kind: job.kind, cliVersion: check.cliVersion },
    });
    if (!result.ok) return finish(job, result.error.code === 'cancelled' ? 'cancelled' : 'failed', result.error);
    job.result = result.output;
    finish(job, 'done');
  });
  return snapshot(job);
}

// ---------- Tulis isi scene ----------

export function startScenes(projectId, body) {
  const project = store.getProject(projectId);
  const request = checkSceneRequest(body);
  for (const sceneId of request.sceneIds) store.findScene(projectId, sceneId);
  const ordered = project.scenes.filter((scene) => request.sceneIds.includes(scene.id));
  const withDraft = ordered.filter((scene) => scene.draft).map((scene) => scene.id);
  if (withDraft.length && !request.replaceDrafts) {
    throw new store.ConflictError('draft-exists', 'Ada scene yang drafnya belum ditinjau.', { sceneIds: withDraft });
  }
  const job = createJob('scenes', {
    projectId,
    fields: request.fields,
    sceneIds: ordered.map((scene) => scene.id),
    instruction: request.instruction,
  });
  launch(job, async () => {
    const check = await preflight();
    if (check.error) return stopQueue(job, check.error);
    for (const item of job.items) {
      if (job.controller.signal.aborted) return stopQueue(job, claudeError('cancelled'));
      const error = await writeScene(job, item, request, check.cliVersion);
      if (error && STOPPING.has(error.code)) return stopQueue(job, error);
    }
    finish(job, 'done');
  });
  return snapshot(job);
}

/** Mengembalikan galat item (atau null). Draf disimpan begitu scene selesai. */
async function writeScene(job, item, request, cliVersion) {
  const { projectId } = job;
  let project;
  try {
    project = store.findScene(projectId, item.sceneId).project;
  } catch {
    item.status = 'skipped'; // scene dihapus selagi job berjalan
    publish(job);
    return null;
  }
  item.status = 'running';
  item.startedAt = new Date().toISOString();
  publish(job);
  const result = await runClaude({
    schema: sceneSchema(request.fields),
    systemPrompt: SYSTEM_PROMPT,
    prompt: scenePrompt({ project, sceneId: item.sceneId, fields: request.fields, instruction: request.instruction }),
    signal: job.controller.signal,
    meta: { jobId: job.id, kind: job.kind, projectId, sceneId: item.sceneId, cliVersion },
  });
  item.finishedAt = new Date().toISOString();
  let error = result.ok ? null : result.error;
  if (result.ok) {
    // Teks kosong dari Claude berarti "tidak ada usulan" untuk isian itu.
    const fields = Object.fromEntries(Object.entries(result.output).filter(([, value]) => value !== ''));
    if (!Object.keys(fields).length) {
      error = claudeError('invalid-output', { raw: JSON.stringify(result.output) });
    } else {
      try {
        store.setSceneDraft(projectId, item.sceneId, { jobId: job.id, requested: request.fields, instruction: request.instruction, fields });
      } catch {
        item.status = 'skipped'; // scene atau proyek dihapus selagi Claude menulis
        publish(job);
        return null;
      }
    }
  }
  item.status = error ? (error.code === 'cancelled' ? 'cancelled' : 'failed') : 'done';
  item.error = error;
  publish(job);
  return error;
}

function stopQueue(job, error) {
  for (const item of job.items) if (item.status === 'queued') item.status = 'skipped';
  finish(job, error.code === 'cancelled' ? 'cancelled' : 'failed', error);
}

// ---------- Aset (docs/kontrak-aset.md bagian 5) ----------
// Claude hanya menulis teks: tidak membuat aset, gambar, kartu canvas, atau generate.

/** Usulan aset dari konsep. Hasil hanya di `job.result`; aset baru dibuat saat Ay menerapkannya lewat POST /assets. */
export function startAssetProposals(projectId, body) {
  const project = store.getProject(projectId);
  const instruction = checkAssetInstruction(body);
  const prompt = assetProposalPrompt(project, instruction);
  const job = createJob('assets', { projectId });
  launch(job, async () => {
    const check = await preflight();
    if (check.error) return finish(job, 'failed', check.error);
    const result = await runClaude({
      schema: ASSET_PROPOSAL_SCHEMA,
      systemPrompt: SYSTEM_PROMPT,
      prompt,
      signal: job.controller.signal,
      meta: { jobId: job.id, kind: job.kind, projectId, cliVersion: check.cliVersion },
    });
    if (!result.ok) return finish(job, result.error.code === 'cancelled' ? 'cancelled' : 'failed', result.error);
    job.result = result.output;
    finish(job, 'done');
  });
  return snapshot(job);
}

/** Gambar utama aktif dan detail wajah (Karakter), hanya yang berkasnya masih ada supaya Read tidak gagal. */
function assetImagesForClaude(projectId, asset) {
  const main = asset.images.find((image) => image.id === asset.activeImageId);
  const faces = asset.kind === 'character' ? asset.faceImages : [];
  return [
    ...(main ? [{ label: 'Gambar utama', file: main.file }] : []),
    ...faces.map((face, i) => ({ label: `Detail wajah ${i + 1}`, file: face.file })),
  ]
    .map((image) => ({ ...image, file: path.join(assetsDir(projectId), image.file) }))
    .filter((image) => fs.existsSync(image.file));
}

/** Draf deskripsi satu aset, disimpan di `asset.draft` dan diterapkan dengan pola sha256. */
export function startAssetDescription(projectId, body) {
  const { project, asset } = store.findAsset(projectId, body.assetId);
  const instruction = checkAssetInstruction(body);
  if (body.replaceDraft !== undefined && typeof body.replaceDraft !== 'boolean') throw new store.InputError('replaceDraft harus true atau false.');
  if (asset.draft && !body.replaceDraft) {
    throw new store.ConflictError('draft-exists', 'Aset ini punya draf yang belum ditinjau.', { assetIds: [asset.id] });
  }
  const images = assetImagesForClaude(projectId, asset);
  const prompt = assetDescriptionPrompt(project, asset, instruction, images);
  const job = createJob('asset-description', { projectId });
  job.assetId = asset.id;
  job.imageCount = images.length;
  launch(job, async () => {
    const check = await preflight();
    if (check.error) return finish(job, 'failed', check.error);
    const result = await runClaude({
      schema: ASSET_DESCRIPTION_SCHEMA,
      systemPrompt: SYSTEM_PROMPT,
      prompt,
      signal: job.controller.signal,
      readDir: images.length ? assetsDir(projectId) : null,
      meta: { jobId: job.id, kind: job.kind, projectId, cliVersion: check.cliVersion },
    });
    if (!result.ok) return finish(job, result.error.code === 'cancelled' ? 'cancelled' : 'failed', result.error);
    try {
      store.setAssetDraft(projectId, asset.id, { jobId: job.id, instruction, fields: result.output });
    } catch {
      return finish(job, 'failed', claudeError('failed', { detail: 'Aset atau proyeknya dihapus selagi Claude menulis.' }));
    }
    finish(job, 'done');
  });
  return snapshot(job);
}

// ---------- Draf satu isian teks (Busana dan Tandai) ----------

/** Satu panggilan Claude yang hasilnya satu teks di `job.result.text`. Tidak ada yang disimpan di proyek. */
function launchText(job, schema, prompt) {
  launch(job, async () => {
    const check = await preflight();
    if (check.error) return finish(job, 'failed', check.error);
    const result = await runClaude({
      schema,
      systemPrompt: SYSTEM_PROMPT,
      prompt,
      signal: job.controller.signal,
      meta: { jobId: job.id, kind: job.kind, projectId: job.projectId, cliVersion: check.cliVersion },
    });
    if (!result.ok) return finish(job, result.error.code === 'cancelled' ? 'cancelled' : 'failed', result.error);
    job.result = { text: result.output.text.trim() };
    finish(job, 'done');
  });
  return snapshot(job);
}

/**
 * Teks Busana (keputusan Ay no. 38 butir 2): draf satu isian setelan (nama, deskripsi busana, instruksi desain
 * ulang). Tidak ada yang tersimpan sampai Ay menyimpan isiannya. `outfitId` kosong = setelan yang sedang dibuat.
 */
export function startOutfitText(projectId, body) {
  const { project, asset } = store.findAsset(projectId, body.assetId);
  if (asset.kind !== 'character') throw new store.InputError('Setelan hanya untuk aset Karakter.');
  const outfit = body.outfitId == null ? null : store.findOutfit(projectId, asset.id, body.outfitId).outfit;
  const request = checkOutfitTextRequest(body);
  const prompt = outfitTextPrompt(project, asset, outfit, request);
  const job = createJob('outfit-text', { projectId });
  Object.assign(job, { assetId: asset.id, outfitId: outfit?.id ?? null, field: request.field });
  return launchText(job, outfitTextSchema(request.field), prompt);
}

/**
 * Instruksi tambahan Tandai (docs/kontrak-tandai.md bagian 3.6): draf untuk isian instruksi sebuah tanda. Claude tidak
 * diberi gambar; layar menaruh hasilnya di isian dan Ay yang menekan kirim.
 */
export function startMarkText(projectId, body) {
  const request = markTextRequest(projectId, body);
  const prompt = markTextPrompt(request.project, request.asset, request);
  const job = createJob('mark-text', { projectId });
  Object.assign(job, { panelId: request.panel.id, imageId: request.image.id, assetId: request.asset.id, scope: request.scope });
  return launchText(job, MARK_TEXT_SCHEMA, prompt);
}

// ---------- Lirik lagu (docs/kontrak-musik.md bagian 4.6) ----------

/**
 * Draf seluruh lirik lagu. Hasil hanya di `job.result.sections` (bentuk badan PUT music/lyrics); lirik tersimpan baru
 * berubah saat Ay memakai draf. Lirik terkunci ditolak sejak awal, sama dengan PUT (409).
 */
export function startMusicLyrics(projectId, body) {
  const project = store.getProject(projectId);
  if (project.music.lyrics.lockedAt) throw new store.ConflictError('lyrics-locked', 'Lirik sudah dikunci. Buka kunci dulu supaya Claude bisa menulis ulang.');
  const instruction = checkAssetInstruction(body);
  const schema = musicLyricsSchema(project);
  const prompt = musicLyricsPrompt(project, instruction);
  const job = createJob('music-lyrics', { projectId, instruction });
  launch(job, async () => {
    const check = await preflight();
    if (check.error) return finish(job, 'failed', check.error);
    const result = await runClaude({
      schema,
      systemPrompt: SYSTEM_PROMPT,
      prompt,
      signal: job.controller.signal,
      meta: { jobId: job.id, kind: job.kind, projectId, cliVersion: check.cliVersion },
    });
    if (!result.ok) return finish(job, result.error.code === 'cancelled' ? 'cancelled' : 'failed', result.error);
    let current;
    try {
      current = store.getProject(projectId).music.lyrics.sections;
    } catch {
      return finish(job, 'failed', claudeError('failed', { detail: 'Proyeknya dihapus selagi Claude menulis.' }));
    }
    job.result = { sections: sectionsFromClaude(result.output.sections, current) };
    finish(job, 'done');
  });
  return snapshot(job);
}

/**
 * Batas teks style gabungan untuk model terpilih (atau model pertama, seperti kompilasi lirik). Membaca konfigurasi
 * musik Topview yang ter-cache, tanpa memesan apa pun. Bila tidak terbaca, batas simpan dipakai dan disebut di `note`.
 */
async function musicStyleLimit(project) {
  const fallback = (why) => ({ limit: store.MUSIC_LIMITS.styles, modelName: null, note: `${why} Batas simpan ${store.MUSIC_LIMITS.styles.toLocaleString('id-ID')} karakter yang dipakai; pratinjau generate mengecek ulang batas model.` });
  if (!topview.isConnected()) return fallback('Topview belum terhubung, batas style model belum terbaca.');
  let models;
  try {
    ({ models } = await topview.getMusicModels());
  } catch (err) {
    log('warn', `Batas style model musik tidak terbaca: ${err.message}`, { projectId: project.id });
    return fallback(`Batas style model tidak terbaca (${err.message}).`);
  }
  const { model: wanted } = project.music.draft;
  const model = wanted ? models.find((item) => item.submitModel === wanted) : models[0];
  if (!model) return fallback(wanted ? `Model musik "${wanted}" tidak ada lagi di daftar Topview.` : 'Topview tidak mengirim model musik.');
  if (model.limits.styles === null) return fallback(`Batas style ${model.displayName} tidak terbaca dari Topview.`);
  return { limit: model.limits.styles, modelName: model.displayName, note: null };
}

/**
 * Draf Style, Tema, dan Tag (docs/kontrak-musik.md bagian 4.9). Hasil hanya di `job.result`; draf musik berubah saat Ay
 * memakainya lewat PATCH music/draft. Lirik belum terkunci ditolak sejak awal, karena bahannya lirik terkunci.
 */
export function startMusicStyle(projectId, body) {
  const project = store.getProject(projectId);
  if (!project.music.lyrics.lockedAt) throw new store.ConflictError('lyrics-unlocked', 'Kunci lirik dulu. Claude menyusun style dari lirik terkunci.');
  const instruction = checkAssetInstruction(body);
  const job = createJob('music-style', { projectId, instruction });
  launch(job, async () => {
    const check = await preflight();
    if (check.error) return finish(job, 'failed', check.error);
    const { limit, modelName, note } = await musicStyleLimit(project);
    const result = await runClaude({
      schema: musicStyleSchema(limit),
      systemPrompt: SYSTEM_PROMPT,
      prompt: musicStylePrompt(project, { instruction, limit, modelName }),
      signal: job.controller.signal,
      meta: { jobId: job.id, kind: job.kind, projectId, cliVersion: check.cliVersion },
    });
    if (!result.ok) return finish(job, result.error.code === 'cancelled' ? 'cancelled' : 'failed', result.error);
    const made = musicStyleFromClaude(result.output, { limit, modelName, characters: project.assets.filter((asset) => asset.kind === 'character') });
    if (made.problem) return finish(job, 'failed', claudeError('invalid-output', { detail: made.problem, raw: JSON.stringify(result.output) }));
    job.result = { ...made.draft, notes: [...(note ? [note] : []), ...made.draft.notes] };
    finish(job, 'done');
  });
  return snapshot(job);
}

// ---------- Judul panel dan Prompt visual (docs/kontrak-mention-wajah.md bagian 10) ----------

/**
 * Draf judul dan prompt satu panel dari isian tersimpan (layar menyimpan ketikan dulu). Hasil hanya di `job.result`;
 * panel berubah saat Ay memakainya lewat PATCH panels/<pid>.
 */
export function startPanelPolish(projectId, body) {
  const { project, scene, panel } = store.findPanel(projectId, body.panelId);
  if (!panel.title.trim() && !panel.prompt.trim()) throw new store.InputError('Isi Judul panel atau Prompt visual dulu supaya Claude punya bahan.');
  const seen = { title: panel.title, prompt: panel.prompt, assetIds: [...panel.assetIds] };
  const prompt = panelPolishPrompt(project, scene, panel);
  const job = createJob('panel-polish', { projectId });
  job.panelId = panel.id;
  launch(job, async () => {
    const check = await preflight();
    if (check.error) return finish(job, 'failed', check.error);
    const result = await runClaude({
      schema: PANEL_POLISH_SCHEMA,
      systemPrompt: SYSTEM_PROMPT,
      prompt,
      signal: job.controller.signal,
      meta: { jobId: job.id, kind: job.kind, projectId, cliVersion: check.cliVersion },
    });
    if (!result.ok) return finish(job, result.error.code === 'cancelled' ? 'cancelled' : 'failed', result.error);
    let current;
    try {
      current = store.getProject(projectId);
    } catch {
      return finish(job, 'failed', claudeError('failed', { detail: 'Proyeknya dihapus selagi Claude menulis.' }));
    }
    // Aset yang dihapus selagi Claude menulis ikut terbuang sebagai id yang tidak ada.
    const made = panelPolishFromClaude(result.output, { project: current, panel: seen });
    if (made.problem) return finish(job, 'failed', claudeError('invalid-output', { detail: made.problem, raw: JSON.stringify(result.output) }));
    // Teks yang dibaca Claude; layar menolak "Pakai" bila judul atau prompt sudah berubah sejak itu.
    job.result = { ...made.draft, baseTitle: seen.title, basePrompt: seen.prompt };
    finish(job, 'done');
  });
  return snapshot(job);
}

// ---------- Prompt gerak klip (docs/kontrak-claude.md bagian 4.8) ----------

/**
 * Draf Prompt gerak satu klip dari isian tersimpan. Jatah karakter dan acuan wajah dibaca dari rencana pratinjau
 * (Topview harus terhubung dan canvas dipilih), sebelum job dibuat. Hasil hanya di `job.result`; klip berubah saat Ay
 * memakainya lewat PATCH clips/<cid>.
 */
export async function startClipPolish(projectId, body) {
  const { project, scene, clip } = store.findClip(projectId, body.clipId);
  const checkIdle = () => {
    if (clip.job && clip.job.status !== 'failed') throw new store.ConflictError('clip-busy', 'Klip ini sedang dibuat. Prompt gerak tidak bisa diubah sampai selesai.');
  };
  checkIdle();
  if (active) throw new store.ConflictError('busy', 'Claude masih mengerjakan permintaan lain.', { jobId: active.id });
  const planWith = await clipPlanner(projectId, clip.id);
  // Klip bisa masuk antrean video selagi rencana dibaca dari Topview.
  checkIdle();
  // Prompt adegan satu karakter: bagian otomatis yang akan digantikan Claude tidak ikut dihitung (permintaan Ay 29 Nov
  // 2026: tombol tidak mentok karena prompt panel panjang; Claude menyusun ulang dari struktur cerita scene).
  const base = planWith({ scenePrompt: 'x', prompt: '' });
  if (!base.taskType) throw new store.InputError(base.problems[0]);
  const { fixed, room, parts } = clipPolishRoom(base);
  // Minimal satu karakter per isian.
  if (room < 2) {
    throw new store.InputError(
      `Bagian tetap prompt akhir klip ini sudah ${fixed.toLocaleString('id-ID')} karakter dari batas Topview ${PROMPT_MAX.toLocaleString('id-ID')} ` +
        `(${parts.map((part) => `${part.label} ${part.chars.toLocaleString('id-ID')}`).join(', ')}), jadi tidak ada sisa untuk Prompt adegan dan Prompt gerak. ` +
        'Pendekkan gaya visual scene atau proyek, matikan kunci wajah di Pengaturan, atau matikan suara bawaan klip ini.',
    );
  }
  const seen = { prompt: clip.prompt, scenePrompt: clip.scenePrompt || '', tempo: clip.tempo };
  const characterIds = clipCharacterIds(project, scene, clip);
  const prompt = clipPolishPrompt(project, scene, clip, base, planWith({}).durationAdvice);
  const job = createJob('clip-polish', { projectId });
  job.clipId = clip.id;
  job.attempt = 1;
  launch(job, async () => {
    const check = await preflight();
    if (check.error) return finish(job, 'failed', check.error);
    let ask = prompt;
    // Draf yang membuat prompt akhir lewat batas ditulis ulang sekali dengan angka kelebihannya; tidak pernah dipotong.
    for (;;) {
      const result = await runClaude({
        schema: CLIP_POLISH_SCHEMA,
        systemPrompt: SYSTEM_PROMPT,
        prompt: ask,
        signal: job.controller.signal,
        meta: { jobId: job.id, kind: job.kind, projectId, cliVersion: check.cliVersion, attempt: job.attempt },
      });
      if (!result.ok) return finish(job, result.error.code === 'cancelled' ? 'cancelled' : 'failed', result.error);
      let current;
      try {
        current = store.findClip(projectId, clip.id).project;
      } catch {
        return finish(job, 'failed', claudeError('failed', { detail: 'Klip atau proyeknya dihapus selagi Claude menulis.' }));
      }
      const made = clipPolishFromClaude(result.output, { project: current, clip: seen, characterIds, measure: (texts) => planWith(texts).prompt.length });
      const base = { basePrompt: seen.prompt, baseScenePrompt: seen.scenePrompt };
      // Kata lambat di klip bertempo normal: tulis ulang sekali. Draf kedua yang masih memakainya tetap diserahkan dengan
      // catatan, karena Ay yang menekan Pakai dan kalimat tempo "no slow motion" tetap ada di prompt akhir.
      if (made.draft && !(made.slow.length && job.attempt < 2)) {
        // `basePrompt`, `baseScenePrompt`: teks yang dibaca Claude; layar menolak "Pakai" bila salah satunya sudah berubah.
        job.result = { ...made.draft, ...base };
        return finish(job, 'done');
      }
      if (made.draft) {
        ask = clipPolishRetryPrompt(prompt, { ...made.draft, slow: made.slow });
        job.attempt = 2;
        publish(job);
        continue;
      }
      if (!made.overflow) return finish(job, 'failed', claudeError('invalid-output', { detail: made.problem, raw: JSON.stringify(result.output) }));
      if (job.attempt >= 2) {
        // Draf terakhir ikut di job supaya layar bisa menampilkannya (Pakai nonaktif) untuk disunting Ay sendiri.
        job.overflow = { ...made.overflow, ...base };
        return finish(job, 'failed', claudeError('too-long', { detail: `${made.problem} Claude sudah diminta menulis ulang lebih ringkas sekali.` }));
      }
      ask = clipPolishRetryPrompt(prompt, made.overflow);
      job.attempt = 2;
      publish(job);
    }
  });
  return snapshot(job);
}

// ---------- Tambah adegan (docs/kontrak-mention-wajah.md bagian 11) ----------

/**
 * Draf `count` adegan baru untuk satu scene dari isian tersimpan. Hasil hanya di `job.result`; panel baru dibuat saat Ay
 * memakainya lewat POST scenes/<sid>/panels dengan `items`.
 */
export function startScenePanels(projectId, body) {
  const { project, scene } = store.findScene(projectId, body.sceneId);
  // `parentId`: sub adegan untuk panel itu (docs/kontrak-sub-adegan.md bagian 5), bukan adegan lanjutan scene.
  const parent = body.parentId === undefined || body.parentId === null ? null : scene.panels.find((panel) => panel.id === body.parentId);
  if (body.parentId != null && !parent) throw new store.NotFoundError('Panel induk di scene ini');
  if (parent && depthOf(scene.panels, parent) >= SUB_DEPTH_MAX) {
    throw new store.InputError(`Sub adegan paling dalam ${SUB_DEPTH_MAX} tingkat, dan panel ini sudah di tingkat ${SUB_DEPTH_MAX}.`);
  }
  const count = checkScenePanelsRequest(body, parent ? SHEET_FRAMES_MAX - childrenOf(scene.panels, parent.id).length : null);
  if (parent && !parent.title.trim() && !parent.prompt.trim()) throw new store.InputError('Isi Judul panel atau Prompt visual panel ini dulu supaya Claude punya bahan.');
  const material = [scene.concept, scene.lyrics, scene.note, ...scene.panels.map((panel) => panel.prompt)].some((value) => value?.trim());
  if (!material) throw new store.InputError('Isi Konsep, Lirik, atau Catatan adegan scene ini, atau Prompt visual satu panel dulu supaya Claude punya bahan.');
  const prompt = parent ? subPanelsPrompt(project, scene, parent, count) : scenePanelsPrompt(project, scene, count);
  const job = createJob('scene-panels', { projectId });
  job.sceneId = scene.id;
  job.parentId = parent?.id ?? null;
  job.count = count;
  launch(job, async () => {
    const check = await preflight();
    if (check.error) return finish(job, 'failed', check.error);
    const result = await runClaude({
      schema: scenePanelsSchema(count),
      systemPrompt: SYSTEM_PROMPT,
      prompt,
      signal: job.controller.signal,
      meta: { jobId: job.id, kind: job.kind, projectId, cliVersion: check.cliVersion },
    });
    if (!result.ok) return finish(job, result.error.code === 'cancelled' ? 'cancelled' : 'failed', result.error);
    let current;
    try {
      current = store.findScene(projectId, scene.id);
    } catch {
      return finish(job, 'failed', claudeError('failed', { detail: 'Scene atau proyeknya dihapus selagi Claude menulis.' }));
    }
    const made = scenePanelsFromClaude(result.output, { project: current.project, scene: current.scene, count });
    if (made.problem) return finish(job, 'failed', claudeError('invalid-output', { detail: made.problem, raw: JSON.stringify(result.output) }));
    job.result = made.draft;
    finish(job, 'done');
  });
  return snapshot(job);
}

// ---------- Perintah ke Claude untuk semua adegan (docs/kontrak-mention-wajah.md bagian 12) ----------

/**
 * Rencana perubahan panel satu scene dari perintah Ay. Hasil hanya di `job.result`; panel berubah saat Ay menerapkannya
 * lewat POST scenes/<sid>/panel-plan dan DELETE panels/<pid>.
 */
export function startSceneCommand(projectId, body) {
  const { project, scene } = store.findScene(projectId, body.sceneId);
  // `panelId`: panel yang sedang dibuka Ay; perintah "ini" berlaku untuknya (kontrak-mention-wajah.md bagian 12).
  const open = body.panelId === undefined || body.panelId === null ? null : scene.panels.find((panel) => panel.id === body.panelId);
  if (body.panelId != null && !open) throw new store.NotFoundError('Panel di scene ini');
  const instruction = checkSceneCommandRequest(body);
  const prompt = sceneCommandPrompt(project, scene, instruction, open?.id ?? null);
  const job = createJob('scene-command', { projectId, instruction });
  job.sceneId = scene.id;
  job.panelId = open?.id ?? null;
  launch(job, async () => {
    const check = await preflight();
    if (check.error) return finish(job, 'failed', check.error);
    const result = await runClaude({
      schema: SCENE_COMMAND_SCHEMA,
      systemPrompt: SYSTEM_PROMPT,
      prompt,
      signal: job.controller.signal,
      meta: { jobId: job.id, kind: job.kind, projectId, sceneId: scene.id, panelId: job.panelId, cliVersion: check.cliVersion },
    });
    if (!result.ok) return finish(job, result.error.code === 'cancelled' ? 'cancelled' : 'failed', result.error);
    let current;
    try {
      current = store.findScene(projectId, scene.id);
    } catch {
      return finish(job, 'failed', claudeError('failed', { detail: 'Scene atau proyeknya dihapus selagi Claude menulis.' }));
    }
    job.result = sceneCommandFromClaude(result.output, { project: current.project, scene: current.scene, openId: job.panelId }).draft;
    // Job hanya di memori; baris ini supaya perintah dan rencananya masih bisa diaudit sesudah aplikasi ditutup.
    // Teks perintah dan judul tulisan Ay sendiri; prompt lengkap tidak dicatat supaya log tetap kecil.
    log('info', `Perintah ke Claude: ${job.result.operations.length} operasi diusulkan`, {
      projectId,
      detail: {
        command: {
          jobId: job.id,
          sceneId: job.sceneId,
          panelId: job.panelId,
          instruction,
          summary: job.result.summary,
          operations: job.result.operations.map((op) => ({
            type: op.type,
            panelId: op.panelId ?? null,
            after: op.after ?? null,
            under: op.under ?? null,
            title: op.title ?? null,
          })),
          order: Boolean(job.result.order),
          notes: job.result.notes,
        },
      },
    });
    finish(job, 'done');
  });
  return snapshot(job);
}

// ---------- Batal ----------

export async function cancelJob(jobId) {
  const job = jobs.get(jobId);
  if (!job) throw new store.NotFoundError('Job Claude');
  if (job.status !== 'running') throw new store.ConflictError('job-finished', 'Job ini sudah selesai.');
  job.controller.abort();
  await job.done;
  return snapshot(job);
}
