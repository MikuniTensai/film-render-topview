import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { auth, UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { AUTH_FILE, DATA_DIR, FALLBACK_IMAGE_SETTINGS, MCP_URL, MCP_SCOPE, REDIRECT_URL, ROOT } from './config.mjs';
import { emit, log } from './bus.mjs';
import { withReferenceLimits } from './reference-limits.mjs';
import { recordNode } from './canvas-ledger.mjs';

export class TopviewError extends Error {
  constructor(message, { code, retryable = false, status = 502, fieldErrors } = {}) {
    super(message);
    this.code = code;
    this.retryable = retryable;
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

export class NotConnectedError extends TopviewError {
  constructor(message = 'Topview belum terhubung. Hubungkan dulu di tab Pengaturan.') {
    super(message, { code: 'NOT_CONNECTED', status: 401 });
  }
}

// --- Penyimpanan kredensial OAuth (data/auth.json, di luar git) ---

function readAuth() {
  try {
    return JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function writeAuth(next) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(AUTH_FILE, JSON.stringify(next, null, 2), { mode: 0o600 });
}

function patchAuth(patch) {
  const next = { ...readAuth(), ...patch };
  for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
  writeAuth(next);
}

class FileOAuthProvider {
  pendingAuthUrl = null;

  get redirectUrl() {
    return REDIRECT_URL;
  }

  get clientMetadata() {
    return {
      client_name: 'Storyboard Lokal',
      redirect_uris: [REDIRECT_URL],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: MCP_SCOPE,
    };
  }

  state() {
    const value = crypto.randomBytes(16).toString('hex');
    patchAuth({ state: value });
    return value;
  }

  clientInformation() {
    const saved = readAuth().client;
    // Pendaftaran klien terikat ke redirect URI. Kalau port berubah, daftar ulang.
    if (!saved || !saved.redirect_uris?.includes(REDIRECT_URL)) return undefined;
    return saved;
  }

  saveClientInformation(client) {
    patchAuth({ client });
  }

  tokens() {
    return readAuth().tokens;
  }

  saveTokens(tokens) {
    // Waktu kedaluwarsa disimpan terpisah: SDK meminta `tokens` disimpan persis seperti diterima.
    const seconds = Number(tokens?.expires_in);
    patchAuth({ tokens, tokensExpireAt: Number.isFinite(seconds) && seconds > 0 ? Date.now() + seconds * 1000 : undefined });
  }

  redirectToAuthorization(url) {
    this.pendingAuthUrl = url.toString();
  }

  saveCodeVerifier(codeVerifier) {
    patchAuth({ codeVerifier });
  }

  codeVerifier() {
    const value = readAuth().codeVerifier;
    if (!value) throw new Error('Code verifier OAuth tidak ada. Mulai ulang proses hubungkan.');
    return value;
  }

  invalidateCredentials(scope) {
    if (scope === 'all') writeAuth({});
    else if (scope === 'client') patchAuth({ client: undefined, tokens: undefined, tokensExpireAt: undefined });
    else if (scope === 'tokens') patchAuth({ tokens: undefined, tokensExpireAt: undefined });
    else if (scope === 'verifier') patchAuth({ codeVerifier: undefined });
  }
}

const provider = new FileOAuthProvider();
let clientPromise = null;

export function isConnected() {
  return Boolean(provider.tokens()?.access_token);
}

async function dropClient() {
  const pending = clientPromise;
  clientPromise = null;
  if (!pending) return;
  try {
    const client = await pending;
    await client.close();
  } catch {
    // Klien yang gagal tersambung tidak perlu ditutup.
  }
}

/** Menutup sambungan MCP tanpa menghapus token (dipakai saat server berhenti). */
export const disconnectClient = dropClient;

/** `returnTo` adalah alamat di aplikasi (hash) tempat browser dikembalikan setelah izin Topview. */
export async function startLogin(returnTo) {
  provider.pendingAuthUrl = null;
  patchAuth({ returnTo });
  const result = await auth(provider, { serverUrl: MCP_URL, scope: MCP_SCOPE });
  if (result === 'AUTHORIZED') return { alreadyConnected: true };
  if (!provider.pendingAuthUrl) throw new TopviewError('Topview tidak memberi alamat otorisasi.');
  return { authUrl: provider.pendingAuthUrl };
}

export async function finishLogin(code, state) {
  const expected = readAuth().state;
  if (!expected || state !== expected) {
    throw new TopviewError('Parameter state OAuth tidak cocok. Ulangi dari tombol Hubungkan Topview.', {
      code: 'STATE_MISMATCH',
      status: 400,
    });
  }
  const result = await auth(provider, { serverUrl: MCP_URL, authorizationCode: code });
  patchAuth({ state: undefined, codeVerifier: undefined });
  if (result !== 'AUTHORIZED') throw new TopviewError('Otorisasi Topview belum selesai.');
  await dropClient();
  log('info', 'Topview terhubung.');
  emit('topview', { connected: true });
}

/** Alamat kembali yang disimpan saat login dimulai. Dibaca sekali lalu dihapus. */
export function takeReturnTo() {
  const { returnTo } = readAuth();
  patchAuth({ returnTo: undefined });
  return returnTo;
}

export async function logout() {
  await dropClient();
  // Pendaftaran klien disimpan supaya login berikutnya tidak mendaftar ulang.
  patchAuth({ tokens: undefined, tokensExpireAt: undefined, state: undefined, codeVerifier: undefined, returnTo: undefined });
  log('info', 'Topview diputus. Token dihapus dari komputer ini.');
  emit('topview', { connected: false });
}

// --- Penyegaran token ---

export const SESSION_EXPIRED = 'Login Topview kedaluwarsa. Hubungkan ulang di Pengaturan.';
// Disegarkan sebelum benar-benar habis, supaya panggilan panjang (submit 120 detik) tidak kedaluwarsa di tengah jalan.
const REFRESH_MARGIN_MS = 5 * 60_000;
// Gerbang Topview tidak menjawab HTTP 401 untuk token kedaluwarsa, tapi galat JSON-RPC
// (-32004 "A non-expired oauth_jwt actor ..." atau -32602 "Missing required header: Topview-Uid"),
// sehingga SDK tidak pernah memicu penyegaran sendiri.
const AUTH_REJECTION = /oauth_jwt|Topview-Uid/i;

export function isAuthRejection(err) {
  return err?.code === 401 || AUTH_REJECTION.test(String(err?.message || ''));
}

let refreshing = null;

/** Satu penyegaran untuk semua panggilan yang menunggu. true bila token baru tersimpan. */
function refreshTokens() {
  if (!provider.tokens()?.refresh_token) return Promise.resolve(false);
  refreshing ||= auth(provider, { serverUrl: MCP_URL, scope: MCP_SCOPE })
    .then(
      (result) => result === 'AUTHORIZED',
      // Hanya nama galat yang dicatat: pesan dari server token tidak dijamin bebas isi kredensial.
      (err) => {
        log('warn', `Penyegaran token Topview gagal (${err?.errorCode || err?.name || 'galat'}).`);
        return false;
      },
    )
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

function tokenExpiring() {
  const expireAt = Number(readAuth().tokensExpireAt);
  return Number.isFinite(expireAt) && expireAt > 0 && Date.now() >= expireAt - REFRESH_MARGIN_MS;
}

/** Token ditolak dan tidak bisa disegarkan: hapus token, kabari UI, kembalikan galat untuk dilempar. */
async function expireSession() {
  await dropClient();
  patchAuth({ tokens: undefined, tokensExpireAt: undefined });
  log('warn', 'Login Topview kedaluwarsa dan tidak bisa disegarkan. Token dihapus, perlu hubungkan ulang.');
  emit('topview', { connected: false, error: SESSION_EXPIRED });
  return new NotConnectedError(SESSION_EXPIRED);
}

// Plugin resmi mengirim pasangan header ini (.mcp.claude.json di plugin topview-browser 1.0.6).
// Nilainya identitas NiteMovie sendiri, bukan meniru plugin.
// shortcut: belum terbukti server Topview menerima nilai client "nitemovie", cek setelah login asli berikutnya.
const APP_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
export const CLIENT_HEADERS = { 'X-Topview-Plugin-Client': 'nitemovie', 'X-Topview-Plugin-Version': APP_VERSION };

function getClient() {
  if (!isConnected()) throw new NotConnectedError();
  if (!clientPromise) {
    clientPromise = (async () => {
      const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
        authProvider: provider,
        requestInit: { headers: CLIENT_HEADERS },
      });
      const client = new Client({ name: 'storyboard-lokal', version: '0.1.0' }, { capabilities: {} });
      await client.connect(transport);
      return client;
    })();
    clientPromise.catch(() => {
      clientPromise = null;
    });
  }
  return clientPromise;
}

// Teks hasil tool Topview berbentuk JSON atau deretan key=value.
export function parseToolText(text) {
  if (!text) return {};
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      // lanjut ke parser key=value
    }
  }
  const out = {};
  const pattern = /(\w+)=("(?:[^"\\]|\\.)*"|\S+)/g;
  let match;
  while ((match = pattern.exec(trimmed))) {
    const raw = match[2];
    out[match[1]] = raw.startsWith('"') ? raw.slice(1, -1) : raw;
  }
  return out;
}

export function normalizeToolResult(result) {
  const text = (result.content || [])
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('\n');
  const structured = result.structuredContent;
  const data = structured && Object.keys(structured).length ? structured : parseToolText(text);
  return { data, text, isError: Boolean(result.isError) };
}

function toToolError(name, { data, text }) {
  const message = data.message || data.errorMessage || text || `Tool ${name} gagal.`;
  return new TopviewError(String(message).slice(0, 600), {
    code: data.errorCode || data.code,
    retryable: data.retryable === true || data.retryable === 'true',
    fieldErrors: data.fieldErrors,
  });
}

async function callOnce(name, args, timeout) {
  const client = await getClient();
  const result = await client.callTool({ name, arguments: args }, undefined, { timeout });
  const normalized = normalizeToolResult(result);
  if (normalized.isError || normalized.data.errorCode) throw toToolError(name, normalized);
  return normalized;
}

/**
 * Memanggil satu tool MCP Topview. Gagal sambung dicoba sekali lagi dengan
 * koneksi baru: aman karena tool baca tidak berefek, dan submit berbayar
 * membawa commandId yang membuat pengulangan dengan argumen sama idempoten.
 */
export async function callTool(name, args = {}, options) {
  return (await callToolFull(name, args, options)).data;
}

async function callToolFull(name, args = {}, { timeout = 60_000 } = {}) {
  // Gagal segar di sini belum tentu token mati (bisa jaringan), jadi panggilan tetap dicoba.
  if (isConnected() && tokenExpiring() && !(await refreshTokens()) && !isConnected()) throw await expireSession();
  try {
    return await callOnce(name, args, timeout);
  } catch (err) {
    // UnauthorizedError: SDK sudah mencoba menyegarkan setelah HTTP 401 dan gagal.
    if (err instanceof UnauthorizedError) throw await expireSession();
    if (isAuthRejection(err)) {
      if (!(await refreshTokens())) throw await expireSession();
      // Sambungan baru supaya sesi MCP lama yang terikat token lama tidak dipakai lagi.
      await dropClient();
      try {
        return await callOnce(name, args, timeout);
      } catch (retryErr) {
        if (retryErr instanceof UnauthorizedError || isAuthRejection(retryErr)) throw await expireSession();
        throw retryErr instanceof TopviewError ? retryErr : new TopviewError(`Tidak bisa menghubungi Topview: ${retryErr.message}`, { code: 'TRANSPORT', retryable: true });
      }
    }
    if (err instanceof TopviewError) throw err;
    await dropClient();
    try {
      return await callOnce(name, args, timeout);
    } catch (retryErr) {
      if (retryErr instanceof TopviewError) throw retryErr;
      if (retryErr instanceof UnauthorizedError || isAuthRejection(retryErr)) throw await expireSession();
      throw new TopviewError(`Tidak bisa menghubungi Topview: ${retryErr.message}`, {
        code: 'TRANSPORT',
        retryable: true,
      });
    }
  }
}

// Tool lama Topview (topview_*) membungkus argumen di "req" dan hasil di "result".
async function callLegacy(name, req) {
  const data = await callTool(name, { req });
  if (data.code && String(data.code) !== '200') {
    throw new TopviewError(data.message || `Tool ${name} gagal (kode ${data.code}).`, { code: String(data.code) });
  }
  return data.result;
}

export async function getCredit() {
  const result = await callLegacy('topview_get_credit', {});
  return Number(result?.remainCredit ?? 0);
}

/**
 * Rincian perkiraan apa adanya dari Topview: angka yang tidak dikirim tetap null, tanda
 * Unlimited hanya true/false bila Topview menyebutnya. `credits` = yang dibayar (payable).
 */
export function readEstimate(result) {
  const number = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
  const flag = (value) => (value === true || value === 'true' ? true : value === false || value === 'false' ? false : null);
  const estimatedCredits = number(result?.estimatedCredits);
  const estimatedPayableCredits = number(result?.estimatedPayableCredits);
  return {
    credits: estimatedPayableCredits ?? estimatedCredits,
    estimatedCredits,
    estimatedPayableCredits,
    unlimitedAvailable: flag(result?.unlimitedAvailable),
    unlimitedApplied: flag(result?.unlimitedApplied),
    postpaid: /postpaid/i.test(String(result?.billingMode || '')),
  };
}

export async function estimateImageCredits({ taskType = 'text_to_image', model, inputImageCount, aspectRatio, resolution, quality }) {
  const req = { taskType, model, count: 1 };
  if (inputImageCount) req.inputImageCount = inputImageCount;
  if (aspectRatio) req.aspectRatio = aspectRatio;
  if (resolution) req.resolution = resolution;
  if (quality) req.quality = quality;
  return readEstimate(await callLegacy('topview_estimate_task_credits', req));
}

// shortcut: bentuk jawaban topview_list_credit_logs belum pernah terlihat dari akun asli, jadi letak daftar
// dan nama field angka di bawah ini tebakan; yang tidak dikenali menjadi "belum terkonfirmasi", tidak ditebak.
// Perbarui setelah satu jawaban asli tercatat (log menyimpan nama field baris pertama).
const LOG_LISTS = ['records', 'list', 'items', 'rows', 'data'];
const LOG_CREDIT_FIELDS = ['credit', 'credits', 'costCredit', 'consumeCredit', 'changeCredit', 'amount'];
const LOG_PAGE_SIZE = 100;

const utcText = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);

/**
 * Mencocokkan jawaban log kredit dengan satu taskId. Pasti atau tidak sama sekali: hanya satu baris
 * yang memuat taskId persis dan punya angka potongan yang terbaca dihitung terkonfirmasi. Murni, untuk tes.
 */
export function matchCreditLog(result, taskId) {
  const records = Array.isArray(result) ? result : LOG_LISTS.map((key) => result?.[key]).find(Array.isArray) || [];
  const id = String(taskId || '');
  // taskId pendek bisa kebetulan sama dengan angka lain di baris log.
  const matches = id.length < 6 ? [] : records.filter((record) => record && typeof record === 'object' && Object.values(record).some((value) => String(value) === id));
  const fields = Object.keys(matches[0] || records[0] || {});
  if (matches.length !== 1) {
    let reason = 'Tidak ada baris log kredit dengan taskId pesanan ini.';
    if (matches.length) reason = `${matches.length} baris log kredit memuat taskId ini, potongannya tidak dipilih sendiri.`;
    else if (records.length >= LOG_PAGE_SIZE) reason = `Log kredit di rentang waktu ini lebih dari ${LOG_PAGE_SIZE} baris dan taskId tidak ada di halaman pertama.`;
    return { status: 'unconfirmed', reason, fields };
  }
  const field = LOG_CREDIT_FIELDS.find((key) => matches[0][key] !== null && matches[0][key] !== '' && Number.isFinite(Number(matches[0][key])));
  if (!field) return { status: 'unconfirmed', reason: 'Baris log kredit ditemukan, tapi angka potongannya tidak terbaca.', fields };
  return { status: 'confirmed', credits: Math.abs(Number(matches[0][field])), fields };
}

/**
 * Potongan nyata satu pesanan dari log kredit Topview (baca saja), dicari di sekitar waktu kirim
 * sampai sekarang. Tidak pernah melempar galat: kegagalan baca menjadi "belum terkonfirmasi".
 */
export async function findCreditCharge({ taskId, since }) {
  const checkedAt = new Date().toISOString();
  const from = Date.parse(since);
  try {
    const result = await callLegacy('topview_list_credit_logs', {
      startTime: utcText((Number.isFinite(from) ? from : Date.now()) - 2 * 60_000),
      endTime: utcText(Date.now() + 2 * 60_000),
      pageNo: 1,
      pageSize: LOG_PAGE_SIZE,
    });
    return { ...matchCreditLog(result, taskId), checkedAt };
  } catch (err) {
    if (err.code === 'NOT_CONNECTED') return { status: 'unconfirmed', reason: 'Topview tidak terhubung saat log kredit dicek.', checkedAt };
    return { status: 'unconfirmed', reason: `Log kredit Topview tidak terbaca: ${err.message}`, checkedAt };
  }
}

export async function listCanvases() {
  const data = await callTool('list_topview_canvases', { limit: 50 });
  return { canvases: data.canvases || [], hasMore: Boolean(data.hasMore) };
}

export async function createCanvas(name) {
  const data = await callTool('create_topview_canvas', { name });
  const canvas = data.canvas || data;
  if (!canvas.canvasId) throw new TopviewError('Topview tidak mengembalikan canvasId untuk canvas baru.');
  return { canvasId: canvas.canvasId, name: canvas.name || name };
}

export async function getCanvasLink(canvasId) {
  const data = await callTool('open_topview_canvas', { canvasId });
  if (!data.webLink) throw new TopviewError('Topview tidak mengembalikan tautan canvas.');
  return data.webLink;
}

// capabilityVersion berumur pendek, jadi hasilnya hanya disimpan sebentar.
const CAPABILITY_TTL = 5 * 60_000;
const capabilityCache = new Map();

export const IMAGE_TASKS = ['text_to_image', 'image_edit'];

/**
 * Model gambar per canvas, satu entri per model dengan `tasks[taskType]` untuk tiap
 * task yang didukung (G1). `required`/`defaults`/`enums` di akar entri sama dengan
 * task `text_to_image` (atau `image_edit` bila hanya itu), bentuk yang dipakai UI lama.
 */
export async function getImageCapabilities(canvasId, { refresh = false } = {}) {
  const cached = capabilityCache.get(canvasId);
  if (!refresh && cached && Date.now() - cached.at < CAPABILITY_TTL) return withReferenceLimits(cached.value);
  const data = await callTool('get_topview_canvas_generation_capabilities', {
    canvasId,
    mediaType: 'image',
    taskTypes: IMAGE_TASKS,
    include: [],
    ...(refresh ? { refresh: true } : {}),
  });
  if (!data.capabilityVersion || !Array.isArray(data.capabilities)) {
    throw new TopviewError('Daftar model gambar dari Topview tidak terbaca.');
  }
  const byModel = new Map();
  for (const cap of data.capabilities) {
    // storyboard_to_video juga mediaType image, tapi bukan gambar panel.
    if (cap.mediaType !== 'image' || !IMAGE_TASKS.includes(cap.taskType) || cap.generationKind) continue;
    if (!byModel.has(cap.model)) {
      byModel.set(cap.model, { model: cap.model, displayName: cap.displayName || cap.model, preferred: false, tasks: {} });
    }
    const entry = byModel.get(cap.model);
    entry.preferred ||= Boolean(cap.preferred);
    entry.tasks[cap.taskType] = {
      required: cap.requiredParameters || [],
      defaults: cap.defaults || {},
      enums: cap.parameterEnums || {},
      roles: (cap.inputRoles || cap.inputs || []).map(({ role, min, max }) => ({ role, min: Number(min), max: Number(max) })),
    };
  }
  const value = {
    capabilityVersion: data.capabilityVersion,
    models: [...byModel.values()].map((entry) => {
      const { required, defaults, enums } = entry.tasks.text_to_image || entry.tasks.image_edit;
      return { ...entry, required, defaults, enums };
    }),
  };
  capabilityCache.set(canvasId, { at: Date.now(), value });
  lastImageModels = value.models;
  // Batas dipasang saat dibaca, bukan di cache, supaya batas yang baru dipelajari langsung berlaku.
  return withReferenceLimits(value);
}

let lastImageModels = null;

/**
 * Model, resolusi, dan kualitas untuk proyek baru: model `preferred` Topview dari daftar
 * gambar terakhir yang terbaca, dengan nilai bawaan model itu. Proyek baru belum punya
 * canvas, jadi daftar tidak bisa dibaca saat itu; sebelum pernah terbaca dipakai cadangan.
 */
export function newProjectImageSettings() {
  const entry = lastImageModels?.find((item) => item.preferred);
  if (!entry) return { ...FALLBACK_IMAGE_SETTINGS };
  const pick = (key) => {
    const options = entry.enums[key];
    if (!options) return null;
    const wanted = FALLBACK_IMAGE_SETTINGS[key];
    return entry.defaults[key] ?? (options.includes(wanted) ? wanted : options[0]);
  };
  return { model: entry.model, resolution: pick('resolution'), quality: pick('quality') };
}

// --- Video (RENCANA-VIDEO V2, docs/kontrak-video.md) ---

export const VIDEO_TASKS = ['image_to_video', 'text_to_video', 'video_edit'];

/**
 * Model video per canvas, bentuk sama dengan model gambar: satu entri per model, `tasks[taskType]`
 * berisi `required`, `defaults`, `enums`, `roles`, `limits` (inputLimits), `constraints` apa adanya.
 */
export async function getVideoCapabilities(canvasId, { refresh = false } = {}) {
  const key = `video:${canvasId}`;
  const cached = capabilityCache.get(key);
  if (!refresh && cached && Date.now() - cached.at < CAPABILITY_TTL) return cached.value;
  const data = await callTool('get_topview_canvas_generation_capabilities', {
    canvasId,
    mediaType: 'video',
    taskTypes: VIDEO_TASKS,
    include: [],
    ...(refresh ? { refresh: true } : {}),
  });
  const value = normalizeVideoCapabilities(data);
  capabilityCache.set(key, { at: Date.now(), value });
  return value;
}

/** Jawaban mentah capabilities video menjadi `{ capabilityVersion, models }`. Murni, untuk tes. */
export function normalizeVideoCapabilities(data) {
  if (!data.capabilityVersion || !Array.isArray(data.capabilities)) {
    throw new TopviewError('Daftar model video dari Topview tidak terbaca.');
  }
  const byModel = new Map();
  for (const cap of data.capabilities) {
    if (cap.mediaType !== 'video' || !VIDEO_TASKS.includes(cap.taskType) || cap.generationKind) continue;
    if (!byModel.has(cap.model)) {
      byModel.set(cap.model, { model: cap.model, displayName: cap.displayName || cap.model, preferred: {}, tasks: {} });
    }
    const entry = byModel.get(cap.model);
    // `preferred` berlaku per taskType: model bawaan teks ke video bisa beda dengan gambar ke video.
    entry.preferred[cap.taskType] = Boolean(cap.preferred);
    entry.tasks[cap.taskType] = {
      required: cap.requiredParameters || [],
      defaults: cap.defaults || {},
      enums: cap.parameterEnums || {},
      roles: (cap.inputRoles || cap.inputs || []).map(({ role, min, max }) => ({ role, min: Number(min), max: Number(max) })),
      limits: cap.inputLimits || {},
      constraints: cap.constraints || [],
    };
  }
  return { capabilityVersion: data.capabilityVersion, models: [...byModel.values()] };
}

/**
 * Perkiraan kredit satu klip. `credits` null bila Topview tidak memberi angka (tidak pernah dianggap nol).
 * `postpaid`: biaya akhir mengikuti durasi asli hasil (keterangan tool perkiraan).
 */
export async function estimateVideoCredits(req) {
  const clean = Object.fromEntries(Object.entries({ count: 1, ...req }).filter(([, value]) => value !== undefined));
  return readEstimate(await callLegacy('topview_estimate_task_credits', clean));
}

export async function submitVideo({ canvasId, capabilityVersion, taskType, model, prompt, parameters, commandId, layout, inputs }) {
  const args = { canvasId, mediaType: 'video', taskType, model, prompt, capabilityVersion, parameters, commandId, layout };
  if (inputs?.length) args.inputs = inputs;
  const data = await callTool('submit_topview_canvas_generation_task', args, { timeout: 120_000 });
  if (!data.nodeId || !data.taskId) {
    throw new TopviewError('Topview menerima permintaan tapi tidak mengembalikan nodeId dan taskId.');
  }
  recordNode(canvasId, data.nodeId, { kind: 'video' });
  return { nodeId: data.nodeId, taskId: String(data.taskId), status: data.status };
}

/**
 * Jenis, shortCode, judul, dan durasi media beberapa node (frame panel, audio acuan).
 * Durasi dari `data.mediaRef.durationMs` (canvas-mcp-api.md bagian 4); null bila tidak dikirim.
 */
export async function getNodeMedia(canvasId, nodeIds) {
  if (!nodeIds.length) return new Map();
  const data = await callTool('get_topview_canvas_node_details', { canvasId, nodeIds });
  const details = Array.isArray(data.nodeDetails) ? data.nodeDetails : [];
  return new Map(
    details
      .filter((item) => item.nodeId)
      .map((item) => {
        const inner = item.data || {};
        const ms = Number(inner.mediaRef?.durationMs ?? item.mediaRef?.durationMs);
        return [
          item.nodeId,
          {
            nodeId: item.nodeId,
            type: item.type || inner.type || null,
            title: item.title || inner.title || null,
            shortCode: item.shortCode || inner.shortCode || null,
            durationMs: Number.isFinite(ms) ? ms : null,
          },
        ];
      }),
  );
}

/** Node audio di canvas (KV4: potongan lagu ditaruh Ay di topview.ai), dengan durasinya bila ada. */
export async function getCanvasAudioNodes(canvasId) {
  const data = await callTool('get_topview_canvas_state', { canvasId, types: ['audio'], fields: ['nodes.basic', 'nodes.identity'] });
  const ids = (data.nodes || []).filter((node) => (node.type || 'audio') === 'audio').map((node) => node.id || node.nodeId).filter(Boolean);
  const media = await getNodeMedia(canvasId, ids);
  return ids.map((id) => media.get(id) || { nodeId: id, type: 'audio', title: null, shortCode: null, durationMs: null });
}

// --- Kartu aset dan unggah (B1, docs/kontrak-aset.md bagian 7) ---

// Jawaban tool tulis memuat identitas node; letaknya (akar, `node`, atau `geometry`)
// tidak tertulis pasti di dokumen plugin, jadi dibaca dari ketiganya.
function nodeIdentity(data) {
  const node = data.node || {};
  const geometry = data.geometry || node.geometry || {};
  const pick = (key) => data[key] ?? node[key] ?? geometry[key];
  const number = (key) => {
    const value = pick(key);
    return value === undefined || value === null || !Number.isFinite(Number(value)) ? null : Number(value);
  };
  return {
    nodeId: data.nodeId || node.nodeId || node.id || null,
    shortCode: pick('shortCode') || null,
    mentionToken: pick('mentionToken') || null,
    consistencyStatus: pick('consistencyStatus') || null,
    x: number('x'),
    y: number('y'),
    width: number('width'),
    height: number('height'),
  };
}

export async function createAssetNode({ canvasId, assetKind, title, description, mentionName, x, y }) {
  const args = { canvasId, assetKind, title, mentionName, x, y };
  if (description) args.description = description;
  const identity = nodeIdentity(await callTool('create_topview_canvas_asset_node', args));
  if (!identity.nodeId) throw new TopviewError('Topview tidak mengembalikan nodeId untuk kartu aset.');
  recordNode(canvasId, identity.nodeId, { kind: 'asset', title });
  return identity;
}

export async function updateAssetNode({ canvasId, nodeId, patch }) {
  await callTool('update_topview_canvas_asset_node', { canvasId, nodeId, patch });
}

/** shortCode dan consistencyStatus terbaru beberapa node, untuk menunggu `projected`. */
export async function getNodeIdentities(canvasId, nodeIds) {
  const data = await callTool('get_topview_canvas_node_details', { canvasId, nodeIds });
  const details = Array.isArray(data.nodeDetails) ? data.nodeDetails : [];
  return new Map(
    details
      .map((item) => nodeIdentity({ ...(item.data || {}), ...item }))
      .filter((item) => item.nodeId)
      .map((item) => [item.nodeId, item]),
  );
}

/**
 * prepare, lalu PUT berkas ke alamat bertanda tangan. Mengembalikan `objectKey` saja:
 * `uploadUrl` tidak pernah disimpan, dicatat, atau ikut di pesan galat.
 */
export async function uploadImage({ canvasId, fileName, bytes, mime }) {
  const data = await callTool('prepare_topview_canvas_media_upload', { canvasId, fileName, fileSize: bytes.length });
  if (!data.uploadUrl || !data.objectKey) throw new TopviewError('Topview tidak memberi alamat unggah.');
  let response;
  try {
    response = await fetch(data.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mime, ...(data.requiredHeaders || {}) },
      body: bytes,
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new TopviewError('Unggah gambar ke Topview gagal tersambung. Coba lagi.', { code: 'UPLOAD_FAILED', retryable: true });
  }
  if (!response.ok) {
    throw new TopviewError(`Unggah gambar ke Topview ditolak (HTTP ${response.status}). Coba lagi.`, { code: 'UPLOAD_FAILED', retryable: true });
  }
  return data.objectKey;
}

export async function createMediaNode({ canvasId, url, mimeType, title, x, y }) {
  const identity = nodeIdentity(await callTool('create_topview_canvas_media_node', { canvasId, mediaType: 'image', url, mimeType, title, x, y }));
  if (!identity.nodeId) throw new TopviewError('Topview tidak mengembalikan nodeId untuk gambar unggahan.');
  recordNode(canvasId, identity.nodeId, { kind: 'image', title });
  return identity;
}

export async function setNodeParent({ canvasId, nodeId, parentId, x, y }) {
  await callTool('set_topview_canvas_node_parent', { canvasId, nodeId, parentId, x, y });
}

export async function getCanvasNodeBoxes(canvasId) {
  const data = await callTool('get_topview_canvas_state', { canvasId, fields: ['nodes.geometry', 'nodes.hierarchy'] });
  return (data.nodes || [])
    .filter((node) => !node.parentId)
    .map((node) => ({
      x: Number(node.x) || 0,
      y: Number(node.y) || 0,
      width: Number(node.width) || 0,
      height: Number(node.height) || 0,
    }));
}

export async function submitImage({ canvasId, capabilityVersion, taskType = 'text_to_image', model, prompt, parameters, commandId, layout, inputs }) {
  const args = { canvasId, mediaType: 'image', taskType, model, prompt, capabilityVersion, parameters, commandId, layout };
  // Panel tanpa acuan mengirim argumen yang sama persis dengan sebelum B2.
  if (inputs?.length) args.inputs = inputs;
  const data = await callTool('submit_topview_canvas_generation_task', args, { timeout: 120_000 });
  if (!data.nodeId || !data.taskId) {
    throw new TopviewError('Topview menerima permintaan tapi tidak mengembalikan nodeId dan taskId.');
  }
  recordNode(canvasId, data.nodeId, { kind: 'image' });
  return { nodeId: data.nodeId, taskId: String(data.taskId), status: data.status };
}

export async function refreshImageTask({ canvasId, nodeId, taskId }) {
  const data = await callTool('refresh_topview_canvas_generation_task', { canvasId, nodeId, taskId });
  const durationMs = Number(data.mediaRef?.durationMs);
  return {
    status: String(data.status || '').toLowerCase(),
    errorMessage: data.errorMessage || data.message || null,
    // Hanya video; mediaRef berbentuk objek bila jawaban membawa structuredContent.
    durationMs: Number.isFinite(durationMs) ? durationMs : null,
  };
}

export async function getDownloadArtifact(canvasId, nodeId) {
  const { data, text } = await callToolFull('download_topview_canvas_nodes', { canvasId, nodeIds: [nodeId] });
  const artifacts = Array.isArray(data.downloadArtifacts) ? data.downloadArtifacts : [];
  const artifact = artifacts.find((item) => item.nodeId === nodeId) || artifacts[0];
  if (artifact?.url) return { url: artifact.url, fileName: artifact.fileName || '' };
  // Tanpa structuredContent, teksnya berbentuk "artifacts=[nodeId fileName=… url=…]".
  const url = /url=(https:\/\/[^\s\]]+)/.exec(text)?.[1];
  if (!url) throw new TopviewError('Topview tidak memberi tautan unduh untuk gambar ini.');
  return { url, fileName: /fileName=([^\s\]]+)/.exec(text)?.[1] || '' };
}

// --- Musik (RENCANA-MUSIK MU2, docs/kontrak-musik.md bagian 3) ---

/** Jawaban `topview_get_generation_config` untuk musik menjadi daftar model dengan batasnya. Murni, untuk tes. */
export function normalizeMusicConfig(result) {
  if (!Array.isArray(result?.models)) throw new TopviewError('Daftar model musik dari Topview tidak terbaca.');
  const number = (value) => (value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value));
  return {
    models: result.models
      .filter((item) => item?.submitModel)
      .map((item) => {
        const parameters = item.raw?.parameters || {};
        const audio = parameters.inputAudioLimits;
        return {
          submitModel: item.submitModel,
          displayName: item.displayName || item.submitModel,
          requiredSubmitFields: item.requiredSubmitFields || [],
          options: item.submitParameterOptions || {},
          limits: {
            lyrics: number(parameters.maxLyricsLength),
            styles: number(parameters.maxPromptLength),
            audio: audio
              ? {
                  extensions: (audio.allowedExtensions || []).map((extension) => String(extension).replace(/^\./, '').toLowerCase()),
                  minDurationSec: number(audio.minDuration),
                  maxDurationSec: number(audio.maxDuration),
                  maxBytes: number(audio.maxFileSize),
                  maxCount: number(audio.maxAudios),
                }
              : null,
          },
          styleTags: Array.isArray(parameters.styleTags) ? parameters.styleTags : [],
        };
      }),
  };
}

let musicConfigCache = null;

/** Model musik main-site. Musik berlirik tidak ada di capabilities canvas, jadi dibaca dari konfigurasi ini. */
export async function getMusicModels({ refresh = false } = {}) {
  if (!refresh && musicConfigCache && Date.now() - musicConfigCache.at < CAPABILITY_TTL) return musicConfigCache.value;
  // Batas lirik, style, dan audio acuan hanya ada di `raw`, yang baru dikirim bila diminta (docs/s0-musik.md bagian 3).
  const value = normalizeMusicConfig(
    await callLegacy('topview_get_generation_config', { type: 'music', taskType: 'ai_music', includeRawConfig: true, ...(refresh ? { refresh: true } : {}) }),
  );
  musicConfigCache = { at: Date.now(), value };
  return value;
}

// --- Musik: pesanan berbayar tanpa commandId (docs/kontrak-musik.md 4.8). Blok ini dipakai server/music-topview.mjs ---

const unsureOrder = (err) =>
  err instanceof TopviewError
    ? err
    : new TopviewError(`Sambungan ke Topview putus saat memesan (${err.message}). Pesanan mungkin sudah diterima; cek Board Topview sebelum generate lagi.`, {
        code: 'TRANSPORT_UNSURE',
      });

/**
 * Satu panggilan tool tanpa coba ulang saat sambungan putus: `topview_generate_music` tidak membawa commandId, jadi
 * mengulang sesudah putus bisa memesan dua kali. Penolakan login dicoba sekali lagi sesudah token disegarkan, karena
 * permintaan yang ditolak gerbang belum diproses.
 */
export async function callToolOnce(name, args = {}, { timeout = 120_000 } = {}) {
  if (isConnected() && tokenExpiring() && !(await refreshTokens()) && !isConnected()) throw await expireSession();
  try {
    return (await callOnce(name, args, timeout)).data;
  } catch (err) {
    if (err instanceof UnauthorizedError) throw await expireSession();
    if (!isAuthRejection(err)) throw unsureOrder(err);
    if (!(await refreshTokens())) throw await expireSession();
    await dropClient();
    try {
      return (await callOnce(name, args, timeout)).data;
    } catch (retryErr) {
      if (retryErr instanceof UnauthorizedError || isAuthRejection(retryErr)) throw await expireSession();
      throw unsureOrder(retryErr);
    }
  }
}

// --- Rapikan canvas (RENCANA-KANVAS KN3, docs/kontrak-kanvas.md bagian 6) ---
// Hanya baca state, pindah, dan label teks. Tidak ada tool hapus di sini (keputusan 19).

const DETAILS_BATCH = 50;
const TRANSFORM_BATCH = 50;
const finite = (value) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));

/**
 * Seluruh node canvas dengan semua proyeksi (KN1: kunci `id`, `type`, `label`, `x`, `y`, `width`, `height`,
 * `parentId`, `shortCode`, `assetKind`). Ukuran yang tidak dikirim tetap null, tidak ditebak di sini.
 */
export async function getCanvasState(canvasId) {
  const data = await callTool('get_topview_canvas_state', { canvasId });
  const nodes = (Array.isArray(data.nodes) ? data.nodes : [])
    .map((node) => ({
      id: node.id || node.nodeId || null,
      type: node.type || null,
      label: node.label ?? node.title ?? null,
      x: finite(node.x) ?? 0,
      y: finite(node.y) ?? 0,
      width: finite(node.width),
      height: finite(node.height),
      parentId: node.parentId || null,
      shortCode: node.shortCode || null,
      assetKind: node.assetKind || null,
      generationStatus: node.generationStatus || node.status || null,
    }))
    .filter((node) => node.id);
  return { revision: data.revision ?? null, nodes };
}

/** `hidden` dan `locked` hanya ada di node details (KN1), dibaca per 50 node. */
export async function getNodeFlags(canvasId, nodeIds) {
  const flags = new Map();
  for (let start = 0; start < nodeIds.length; start += DETAILS_BATCH) {
    const data = await callTool('get_topview_canvas_node_details', { canvasId, nodeIds: nodeIds.slice(start, start + DETAILS_BATCH) });
    for (const item of Array.isArray(data.nodeDetails) ? data.nodeDetails : []) {
      const inner = item.data || {};
      const flag = (key) => inner[key] === true || item[key] === true;
      if (item.nodeId) flags.set(item.nodeId, { hidden: flag('hidden'), locked: flag('locked') });
    }
  }
  return flags;
}

/** Pindah banyak node dengan `transform_topview_canvas_nodes`, 50 per panggilan (skema tool). Ukuran tidak dikirim. */
export async function moveNodes(canvasId, moves, onBatch = () => {}) {
  for (let start = 0; start < moves.length; start += TRANSFORM_BATCH) {
    const batch = moves.slice(start, start + TRANSFORM_BATCH);
    await callTool('transform_topview_canvas_nodes', { canvasId, transforms: batch.map(({ nodeId, x, y }) => ({ nodeId, x, y })) });
    onBatch(batch);
  }
}

/** Label teks dengan ukuran bawaan server (360 x 180, KN1). `key` mengikat label ke scene di buku node. */
export async function createTextNode({ canvasId, title, content, x, y, key }) {
  const identity = nodeIdentity(await callTool('create_topview_canvas_text_node', { canvasId, title, content, x, y }));
  if (!identity.nodeId) throw new TopviewError('Topview tidak mengembalikan nodeId untuk label teks.');
  recordNode(canvasId, identity.nodeId, { kind: 'label', title, key });
  return identity;
}

export async function updateTextNode({ canvasId, nodeId, title, content }) {
  await callTool('update_topview_canvas_node', { canvasId, nodeId, patch: { title, content } });
}
