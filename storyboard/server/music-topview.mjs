// Generate lagu lewat Topview (RENCANA-MUSIK MU4, docs/kontrak-musik.md 4.8): pratinjau, konfirmasi dengan planSha,
// unggah suara acuan Karakter saat submit, submit, pantau, unduh ke versi lagu. Satu job lagu per proyek; tidak ada
// submit berbayar tanpa pratinjau yang cocok, dan penolakan Topview tidak pernah dicoba ulang otomatis.
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { POLL_INTERVAL, assetsDir, musicDir } from './config.mjs';
import { emit, log } from './bus.mjs';
import * as store from './store.mjs';
import * as topview from './topview.mjs';
import { MARKER_MAX, audioFit, compileLyricsDetail } from './lyrics.mjs';
import { TRACK_MAX_BYTES, saveAudioUpload } from './music.mjs';
import { logCharge } from './generate.mjs';

const POLL_TIMEOUT = 15 * 60_000;
const POLL_MAX_FAILURES = 5;
const TASK_TYPE = 'ai_music';

const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const angka = (value) => Number(value).toLocaleString('id-ID', { maximumFractionDigits: 2 });
const isActive = (job) => Boolean(job && job.status !== 'failed');

// ---------- Topview ----------

/** Tool lama Topview membungkus jawaban `{ code, message, result }`; tool `ta_upload_*` belum terlihat bentuknya. */
function unwrap(name, data) {
  if (data?.code && String(data.code) !== '200') {
    throw new topview.TopviewError(data.message || `Tool ${name} gagal (kode ${data.code}).`, { code: String(data.code) });
  }
  return data?.result ?? data ?? {};
}

async function estimateMusic(model) {
  const req = { taskType: TASK_TYPE, model, count: 1 };
  return topview.readEstimate(unwrap('topview_estimate_task_credits', await topview.callTool('topview_estimate_task_credits', { req })));
}

// shortcut: bentuk jawaban ta_upload_credential dan ta_upload_check_file belum pernah terlihat dari akun asli (hanya skema:
// "presigned PUT URL plus its fileId"), jadi nama field di bawah tebakan dan yang tidak dikenali menjadi galat, tidak
// ditebak lebih jauh. Perbarui setelah satu unggah asli.
const UPLOAD_URL_FIELDS = ['uploadUrl', 'url', 'preSignUrl', 'presignedUrl', 'putUrl', 'signedUrl'];
const UPLOAD_DONE_FLAGS = ['exist', 'exists', 'uploaded', 'completed', 'success', 'finished'];

/** Unggah rekaman lewat jalur `ta_upload_*` (s0-musik.md bagian 2). URL bertanda tangan tidak disimpan atau dicatat. */
async function uploadAudio({ bytes, extension, mime }) {
  const credential = unwrap('ta_upload_credential', await topview.callTool('ta_upload_credential', { format: extension }));
  const fileId = credential.fileId ?? credential.id;
  const field = UPLOAD_URL_FIELDS.find((key) => typeof credential[key] === 'string');
  if (!fileId || !field) throw new topview.TopviewError('Topview tidak memberi alamat unggah untuk suara acuan.', { code: 'UPLOAD_FAILED' });
  let url;
  try {
    url = new URL(credential[field]);
  } catch {
    url = null;
  }
  if (url?.protocol !== 'https:') throw new topview.TopviewError('Alamat unggah suara acuan dari Topview bukan HTTPS.', { code: 'UPLOAD_FAILED' });
  let response;
  try {
    response = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': mime, ...(credential.requiredHeaders || credential.headers || {}) },
      body: bytes,
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new topview.TopviewError('Unggah suara acuan ke Topview gagal tersambung. Tidak ada kredit terpakai.', { code: 'UPLOAD_FAILED' });
  }
  if (!response.ok) throw new topview.TopviewError(`Unggah suara acuan ditolak Topview (HTTP ${response.status}). Tidak ada kredit terpakai.`, { code: 'UPLOAD_FAILED' });
  const check = unwrap('ta_upload_check_file', await topview.callTool('ta_upload_check_file', { fileId: String(fileId) }));
  if (UPLOAD_DONE_FLAGS.some((key) => check?.[key] === false || check?.[key] === 'false')) {
    throw new topview.TopviewError('Topview belum menerima berkas suara acuan. Tidak ada kredit terpakai.', { code: 'UPLOAD_FAILED' });
  }
  return String(fileId);
}

/** Satu pesanan lagu. Tanpa coba ulang: `topview_generate_music` tidak membawa commandId (topview.callToolOnce). */
async function submitMusic(req) {
  const result = unwrap('topview_generate_music', await topview.callToolOnce('topview_generate_music', { req }));
  const taskId = result.taskId ?? result.id;
  if (!taskId) throw new topview.TopviewError('Topview menerima pesanan lagu tapi tidak memberi taskId. Cek Board Topview sebelum generate lagi.');
  return String(taskId);
}

const SUCCESS = new Set(['success', 'succeeded', 'completed', 'complete', 'done', 'finished']);
const FAILURE = new Set(['fail', 'failed', 'failure', 'error', 'cancelled', 'canceled']);
const AUDIO_PATH = /\.(mp3|wav|m4a|aac|flac|ogg|oga|webm|weba)$/i;
const IMAGE_PATH = /\.(png|jpe?g|webp|gif)$/i;

// shortcut: jawaban topview_query_task untuk ai_music belum pernah terlihat, jadi status dan tautan audio dicari dengan
// aturan longgar: semua tautan https yang path-nya berakhiran audio, atau yang kuncinya menyebut audio/music/song dan
// bukan gambar. Perbarui setelah satu jawaban asli tercatat.
/** Status dan tautan audio dari jawaban `topview_query_task`. Murni, untuk tes. */
export function readMusicTask(result) {
  const status = String(result?.status ?? result?.taskStatus ?? result?.state ?? '').toLowerCase();
  const urls = [];
  const walk = (value, key) => {
    if (typeof value === 'string') {
      if (!/^https:\/\//i.test(value)) return;
      let pathname = '';
      try {
        pathname = new URL(value).pathname;
      } catch {
        return;
      }
      if (!IMAGE_PATH.test(pathname) && (AUDIO_PATH.test(pathname) || /audio|music|song/i.test(key))) urls.push(value);
    } else if (Array.isArray(value)) value.forEach((item) => walk(item, key));
    else if (value && typeof value === 'object') for (const [name, item] of Object.entries(value)) walk(item, name);
  };
  walk(result, '');
  return {
    status: SUCCESS.has(status) ? 'success' : FAILURE.has(status) ? 'fail' : 'running',
    errorMessage: result?.errorMessage || result?.errorMsg || result?.failReason || result?.message || null,
    urls: [...new Set(urls)],
  };
}

async function queryMusic(taskId) {
  const req = { taskType: TASK_TYPE, taskId, needCloudFrontUrl: true, shortenUrls: false };
  return readMusicTask(unwrap('topview_query_task', await topview.callTool('topview_query_task', { req })));
}

// ---------- Lirik terkirim ----------

/**
 * Teks lirik yang dikirim (kontrak 4.4) beserta masalah tingkat teks dan catatannya, tanpa batas model (dicek pemanggil).
 * Deskripsi suara yang memuat nama karakter menahan kirim, karena nama bisa ikut dinyanyikan.
 */
export function lyricsToSend(project) {
  const { lyrics, draft } = project.music;
  const detail = compileLyricsDetail(lyrics.sections, project.assets, draft);
  const problems = [];
  const notes = [];
  if (!lyrics.sections.length) problems.push('Lirik masih kosong.');
  else if (!lyrics.lockedAt) problems.push('Lirik belum dikunci. Kunci lirik sebelum membuat musik.');
  for (const { where, name } of detail.names) {
    problems.push(`Penanda "${where}" memuat nama "${name}" dari deskripsi suara. Nama bisa ikut dinyanyikan; ubah deskripsi suara Karakter itu.`);
  }
  if (detail.shortened.length) {
    notes.push(`Penanda penyanyi dipersingkat ke ${MARKER_MAX} karakter di: ${detail.shortened.join(', ')}. Deskripsi yang tidak muat tidak dikirim.`);
  }
  if (draft.singerMarkers && detail.missing.length) {
    const names = project.assets.filter((asset) => detail.missing.includes(asset.id)).map((asset) => asset.name);
    notes.push(`Belum punya deskripsi suara, jadi tidak muncul di penanda: ${names.join(', ')}. Deskripsi diisi di detail aset Karakter.`);
  }
  return { text: detail.text, problems, notes };
}

// ---------- Pratinjau dan konfirmasi ----------

/**
 * Teks style yang dikirim: Style, lalu baris "Theme:" dan "Tags:" bila diisi (Topview hanya punya satu isian style).
 * Draf sebelum tema dan tag ada tidak punya kedua isian itu. Sama persis dengan styleText di public/js/musik.js.
 */
export function stylesToSend(draft) {
  const theme = (draft.theme ?? '').replace(/\s+/g, ' ').trim();
  const tags = draft.tags ?? [];
  return [draft.styles.trim(), theme && `Theme: ${theme}`, tags.length && `Tags: ${tags.join(', ')}`].filter(Boolean).join('\n');
}

/** Rencana generate lagu dari lirik terkunci dan draf musik. Tidak mengirim, mengunggah, atau memesan apa pun. */
export async function previewMusic(projectId) {
  const project = store.getProject(projectId);
  if (!topview.isConnected()) throw new topview.NotConnectedError();
  const { draft, job, tracks } = project.music;
  const { models } = await topview.getMusicModels();
  const model = draft.model ? models.find((item) => item.submitModel === draft.model) ?? null : null;
  const sent = lyricsToSend(project);
  const problems = [...sent.problems];
  const notes = [...sent.notes];
  if (!draft.model) problems.push('Model musik belum dipilih. Pilih model di Draf lagu.');
  else if (!model) problems.push(`Model musik "${draft.model}" tidak ada lagi di daftar Topview. Pilih model lain.`);

  // Field hanya dikirim bila diisi Ay atau wajib (RENCANA-MUSIK aturan 2); boardId tidak dikirim (Board bawaan).
  const fields = { model: draft.model };
  if (draft.instrumental) notes.push('Instrumental: lirik tidak dikirim.');
  else fields.lyrics = sent.text;
  const styles = stylesToSend(draft);
  if (styles) fields.styles = styles;
  if (draft.instrumental) fields.instrumental = true;
  if (draft.enhancePrompt) fields.enhancePrompt = true;
  const lyricsLimit = model?.limits.lyrics ?? null;
  const stylesLimit = model?.limits.styles ?? null;
  if (model && fields.lyrics !== undefined) {
    if (lyricsLimit === null) problems.push(`Batas lirik ${model.displayName} tidak terbaca dari Topview.`);
    else if (fields.lyrics.length > lyricsLimit) {
      problems.push(`Lirik ${angka(fields.lyrics.length)} karakter, ${model.displayName} menerima paling banyak ${angka(lyricsLimit)}.`);
    }
  }
  if (model && fields.styles && stylesLimit !== null && fields.styles.length > stylesLimit) {
    problems.push(`Style beserta tema dan tag ${angka(fields.styles.length)} karakter, ${model.displayName} menerima paling banyak ${angka(stylesLimit)}.`);
  }
  if (draft.instrumental && !fields.styles) problems.push('Instrumental tanpa style: isi style supaya model tahu musik apa yang dibuat.');

  // Suara acuan: satu, hanya rekaman Karakter berizin (kontrak 8), diunggah saat submit saja.
  let reference = null;
  if (draft.reference?.kind === 'unggah') {
    problems.push('Audio acuan unggahan belum dikirim dari aplikasi; yang bisa dikirim hanya suara acuan Karakter berizin. Pilih suara Karakter atau tanpa suara acuan.');
  } else if (draft.reference?.kind === 'karakter') {
    const asset = project.assets.find((item) => item.id === draft.reference.assetId);
    if (!asset || !store.hasUsableVoice(asset)) problems.push('Suara acuan yang dipilih tidak lagi punya rekaman berizin. Pilih Karakter lain atau tanpa suara acuan.');
    else {
      const { file, mime, bytes, durationSec } = asset.voice.audio;
      reference = { assetId: asset.id, name: asset.name, file, mime, bytes, durationSec };
      if (model) problems.push(...audioFit(asset.voice.audio, model));
      notes.push(`Rekaman suara ${asset.name} diunggah ke Topview saat Generate ditekan, bukan sekarang. Topview belum menjelaskan apakah audio acuan dipakai sebagai warna suara atau gaya musik.`);
    }
  }
  const voiceOptions = project.assets.filter(store.hasUsableVoice).map((asset) => ({
    assetId: asset.id,
    name: asset.name,
    durationSec: asset.voice.audio.durationSec,
    problems: model ? audioFit(asset.voice.audio, model) : [],
  }));
  const voiceMissing = project.assets.filter((asset) => asset.kind === 'character' && !store.hasUsableVoice(asset)).map((asset) => asset.name);

  if (tracks.length >= store.MUSIC_LIMITS.tracks) problems.push(`Proyek sudah punya ${store.MUSIC_LIMITS.tracks} versi lagu. Hapus versi yang tidak dipakai dulu.`);
  if (isActive(job)) problems.push('Lagu sedang dibuat. Tunggu sampai selesai.');

  let costEstimate = null;
  if (model) {
    try {
      costEstimate = { ...(await estimateMusic(model.submitModel)), at: new Date().toISOString() };
    } catch (err) {
      if (err.code === 'NOT_CONNECTED') throw err;
      notes.push(`Perkiraan biaya gagal dibaca: ${err.message}`);
    }
    // Perkiraan yang tidak terbaca menahan kirim, tidak pernah dihitung nol (RENCANA-MUSIK aturan 3).
    if (costEstimate?.credits === null || !costEstimate) {
      costEstimate = null;
      problems.push('Perkiraan biaya dari Topview tidak tersedia. Lagu tidak bisa dikirim.');
    }
  }
  const balance = await topview.getCredit();
  if (costEstimate && balance < costEstimate.credits) {
    problems.push(`Saldo ${angka(balance)} kredit, perkiraan biaya ${angka(costEstimate.credits)} kredit. Isi saldo di topview.ai.`);
  }
  return {
    model: model?.submitModel ?? null,
    modelName: model?.displayName ?? null,
    fields,
    chars: fields.lyrics?.length ?? 0,
    lyricsLimit,
    stylesLimit,
    reference,
    voiceOptions,
    voiceMissing,
    estimate: costEstimate?.credits ?? null,
    costEstimate,
    balance,
    problems,
    notes,
    planSha: sha256(JSON.stringify([fields, reference && [reference.assetId, reference.file, reference.bytes], costEstimate?.credits ?? null])),
  };
}

/**
 * Pesan satu lagu hanya dengan `confirm: true` dan `planSha` rencana terbaru. Satu job per proyek: selama job berjalan,
 * tekan ulang dijawab 409 `music-busy` tanpa pesanan baru. Jawaban segera; unggah, submit, dan pantau berjalan di latar.
 */
export async function generateMusic(projectId, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new store.InputError('Isian generate lagu harus objek.');
  const extra = Object.keys(input).filter((key) => !['confirm', 'planSha'].includes(key));
  if (extra.length) throw new store.InputError(`Isian generate lagu tidak dikenal: ${extra.join(', ')}.`);
  if (input.confirm !== true) throw new store.InputError('Generate lagu butuh konfirmasi dari dialog (confirm: true).');
  const busy = () => {
    const { job } = store.getProject(projectId).music;
    if (isActive(job)) throw new store.ConflictError('music-busy', 'Lagu sedang dibuat. Tidak ada pesanan baru; tunggu sampai selesai.', { job });
  };
  busy();
  const plan = await previewMusic(projectId);
  // Dicek lagi sesudah await: tekan ganda yang datang bersamaan berhenti di sini, sebelum job ditulis.
  busy();
  if (input.planSha !== plan.planSha) {
    throw new store.ConflictError('plan-changed', 'Isi generate lagu berubah sejak dialog dibuka. Lihat pratinjaunya lagi; tidak ada kredit terpakai.', { plan });
  }
  if (plan.problems.length) throw new store.InputError(plan.problems[0]);
  const project = store.getProject(projectId);
  const job = store.setMusicJob(projectId, {
    status: 'submitting',
    stage: plan.reference ? 'upload' : 'submit',
    startedAt: new Date().toISOString(),
    model: plan.model,
    modelName: plan.modelName,
    fields: plan.fields,
    reference: plan.reference && { assetId: plan.reference.assetId, name: plan.reference.name, file: plan.reference.file },
    lyricsSha: project.music.lyrics.sha,
    planSha: plan.planSha,
    costEstimate: plan.costEstimate,
    taskId: null,
  });
  log('info', `Generate lagu (${plan.modelName}) dikonfirmasi. Perkiraan potongan ${angka(plan.estimate)} kredit (kredit biasa).`, { projectId });
  submitJob(projectId);
  return { job };
}

// ---------- Job di latar ----------

const currentJob = (projectId) => {
  try {
    return store.getProject(projectId).music.job;
  } catch {
    return null; // proyek dihapus
  }
};

function failJob(projectId, job, stage, err) {
  if (!currentJob(projectId)) return;
  const message = err.message || String(err);
  store.setMusicJob(projectId, { ...job, status: 'failed', stage, error: message, ...(err.code ? { errorCode: err.code } : {}) });
  log('error', `Generate lagu gagal (${stage}). ${message}`, { projectId, detail: err.code ? { errorCode: err.code } : undefined });
}

const extensionOf = (file) => file.split('.').pop();

async function submitJob(projectId) {
  let job = currentJob(projectId);
  if (job?.status !== 'submitting') return;
  try {
    const req = { ...job.fields };
    if (job.reference) {
      const asset = store.getProject(projectId).assets.find((item) => item.id === job.reference.assetId);
      if (!asset || !store.hasUsableVoice(asset) || asset.voice.audio.file !== job.reference.file) {
        throw new Error('Rekaman atau izin suara acuan berubah sejak dialog dikonfirmasi. Buka dialog lagi; tidak ada kredit terpakai.');
      }
      const bytes = await fsp.readFile(path.join(assetsDir(projectId), job.reference.file));
      // Nama berkas asli tidak dikirim: bisa memuat nama orang.
      req.referenceAudio = { fileId: await uploadAudio({ bytes, extension: extensionOf(job.reference.file), mime: asset.voice.audio.mime }) };
      job = store.setMusicJob(projectId, { ...job, stage: 'submit' });
    }
    // Termasuk "Please subscribe to generate.": galat diteruskan apa adanya, tanpa coba ulang.
    const taskId = await submitMusic(req);
    job = store.setMusicJob(projectId, { ...job, status: 'running', stage: null, taskId });
    log('info', `Lagu terkirim ke Topview (${job.modelName}).`, { projectId });
    track(projectId);
  } catch (err) {
    failJob(projectId, job, job.stage, err);
  }
}

const polling = new Set();

function track(projectId) {
  if (polling.has(projectId)) return;
  polling.add(projectId);
  poll(projectId)
    .catch((err) => log('error', `Pemantauan lagu berhenti: ${err.message}`, { projectId }))
    .finally(() => polling.delete(projectId));
}

async function poll(projectId) {
  const started = Date.now();
  let failures = 0;
  for (;;) {
    const job = currentJob(projectId);
    if (job?.status !== 'running') return;
    if (Date.now() - started > POLL_TIMEOUT) {
      failJob(projectId, job, 'poll', new Error('Belum selesai setelah 15 menit. Pakai "Cek lagi" untuk melanjutkan tanpa kredit baru.'));
      return;
    }
    let state;
    try {
      state = await queryMusic(job.taskId);
      failures = 0;
    } catch (err) {
      failures += 1;
      if (err.code === 'NOT_CONNECTED' || failures >= POLL_MAX_FAILURES) {
        failJob(projectId, job, 'poll', err);
        return;
      }
      await sleep(POLL_INTERVAL);
      continue;
    }
    if (state.status === 'success') {
      await download(projectId, job, state.urls);
      return;
    }
    if (state.status === 'fail') {
      failJob(projectId, job, 'generate', new Error(state.errorMessage || 'Topview melaporkan generate lagu gagal tanpa keterangan.'));
      refreshCredit();
      return;
    }
    await sleep(POLL_INTERVAL);
  }
}

/** Respons fetch sebagai "permintaan" untuk saveAudioUpload: batas ukuran, byte awal, ffprobe, lalu rename. */
const asUpload = (response) => ({ headers: { 'content-length': response.headers.get('content-length') }, [Symbol.asyncIterator]: () => response.body[Symbol.asyncIterator]() });

async function download(projectId, runningJob, urls) {
  const job = store.setMusicJob(projectId, { ...runningJob, status: 'downloading' });
  const saved = [];
  try {
    if (!urls.length) throw new Error('Topview menyebut lagu selesai tapi tidak memberi tautan audio. Pakai "Cek lagi" untuk membaca ulang tanpa kredit baru.');
    // Semua keluaran tugas disimpan, tidak hanya yang pertama (RENCANA-MUSIK aturan 5). Tautan yang ternyata bukan audio
    // (misalnya sampul tanpa ekstensi, karena tautan dicari longgar di readMusicTask) dilewati, bukan menggagalkan semuanya.
    const skipped = [];
    for (const link of urls) {
      const url = new URL(link);
      if (url.protocol !== 'https:') throw new Error('Tautan unduh lagu dari Topview bukan HTTPS.');
      const response = await fetch(url, { signal: AbortSignal.timeout(10 * 60_000) });
      if (!response.ok || !response.body) throw new Error(`Unduhan lagu ditolak (HTTP ${response.status}).`);
      try {
        saved.push({ saved: await saveAudioUpload(asUpload(response), musicDir(projectId), 'mt', TRACK_MAX_BYTES), outputIndex: saved.length });
      } catch (err) {
        if (err.status !== 415) throw new Error(`Berkas lagu dari Topview tidak bisa dipakai: ${err.message}`);
        skipped.push(err.message);
      }
    }
    if (!saved.length) throw new Error(`Tidak ada berkas audio MP3, WAV, atau M4A di hasil Topview. ${skipped[0] || ''}`.trim());
    const { fields: logFields, ...actual } = await topview.findCreditCharge({ taskId: job.taskId, since: job.startedAt });
    const { fields } = job;
    store.addTopviewTracks(projectId, saved, {
      request: {
        model: job.model,
        modelName: job.modelName,
        lyrics: fields.lyrics ?? null,
        styles: fields.styles ?? '',
        instrumental: Boolean(fields.instrumental),
        enhancePrompt: Boolean(fields.enhancePrompt),
        reference: job.reference ? { kind: 'karakter', assetId: job.reference.assetId } : null,
      },
      lyricsSha: job.lyricsSha,
      taskId: job.taskId,
      estimate: job.costEstimate?.credits ?? null,
      actualCredits: actual.status === 'confirmed' ? actual.credits : null,
    });
    log('info', `Lagu dari Topview tersimpan: ${saved.length} versi.`, { projectId });
    logCharge(projectId, 'Generate lagu', job.costEstimate, actual, logFields);
  } catch (err) {
    // Berkas yang sudah tersalin dari pesanan ini dibuang supaya "Cek lagi" tidak meninggalkan berkas tanpa versi.
    for (const item of saved) await fsp.rm(path.join(musicDir(projectId), item.saved.file), { force: true });
    failJob(projectId, job, 'download', err);
  }
  refreshCredit();
}

function refreshCredit() {
  topview
    .getCredit()
    .then((credit) => emit('topview', { connected: true, credit }))
    .catch(() => {});
}

/** "Cek lagi": lanjutkan job yang sudah dipesan (punya taskId) tapi berhenti saat dipantau atau diunduh. Tanpa pesanan baru. */
export function resumeMusic(projectId) {
  const { job } = store.getProject(projectId).music;
  if (!job || job.status !== 'failed' || !job.taskId || !['poll', 'download'].includes(job.stage)) {
    throw new store.InputError('Tidak ada pesanan lagu yang bisa dilanjutkan.');
  }
  store.setMusicJob(projectId, { ...job, status: 'running', stage: null, error: null, errorCode: undefined });
  track(projectId);
}

/** Saat server mulai: pesanan yang berjalan dilanjutkan; yang terhenti saat memesan ditandai gagal (pola resumeRunningJobs). */
export function resumeMusicJobs() {
  for (const project of store.allProjects()) {
    const job = project.music?.job;
    if (!job) continue;
    if (job.status === 'submitting') {
      const message =
        job.stage === 'upload'
          ? 'Aplikasi tertutup saat mengunggah suara acuan, sebelum lagu dipesan. Tidak ada kredit terpakai; generate lagi dari dialog.'
          : 'Aplikasi tertutup saat memesan lagu. Pesanan mungkin sudah diterima: cek Board Topview dulu sebelum generate lagi.';
      failJob(project.id, job, job.stage || 'submit', new Error(message));
    } else if (job.status === 'running' || job.status === 'downloading') {
      store.setMusicJob(project.id, { ...job, status: 'running' });
      track(project.id);
    }
  }
}
