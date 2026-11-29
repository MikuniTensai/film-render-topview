import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ORIGIN, PORT, PROJECT_ID_PATTERN, PUBLIC_DIR, ROOT, imagesDir } from './config.mjs';
import { bus, log, recentLog } from './bus.mjs';
import * as store from './store.mjs';
import * as topview from './topview.mjs';
import * as generate from './generate.mjs';
import { handleClaudeApi } from './claude-routes.mjs';
import { assetImageFile, handleAssetApi, isUploadRequest } from './asset-routes.mjs';
import { handleVideoApi, serveVideo } from './video-routes.mjs';
import { resumeRunningClips } from './video.mjs';
import { handleMusicApi, isMusicUpload, serveMusicFile } from './music-routes.mjs';
import { resumeMusicJobs } from './music-topview.mjs';
import { handleMarkApi, markFile } from './mark-routes.mjs';
import { handleSceneSongApi } from './scene-lagu-routes.mjs';
import { handleCanvasApi } from './canvas-routes.mjs';
import * as faceSimilarity from './face-similarity.mjs';

const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`, `[::1]:${PORT}`]);
const ALLOWED_ORIGINS = new Set([ORIGIN, `http://127.0.0.1:${PORT}`]);
const BODY_LIMIT = 256 * 1024;

// Alamat di aplikasi yang boleh jadi tujuan kembali setelah login Topview.
const RETURN_TO_PATTERN = /^#\/(p\/pr_[0-9a-f]{12}\/[a-z]+)?$/;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

// Berkas dari node_modules yang boleh diambil browser. Daftar tetap, bukan pola,
// supaya isi node_modules lain tidak ikut terbuka.
const VENDOR = {
  '/vendor/preact-htm.js': 'node_modules/htm/preact/standalone.module.js',
  '/fonts/lato-400.woff2': 'node_modules/@fontsource/lato/files/lato-latin-400-normal.woff2',
  '/fonts/lato-700.woff2': 'node_modules/@fontsource/lato/files/lato-latin-700-normal.woff2',
  '/fonts/lato-900.woff2': 'node_modules/@fontsource/lato/files/lato-latin-900-normal.woff2',
};

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function sendFile(res, filePath, cacheControl = 'no-cache') {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      sendJson(res, 404, { error: 'Berkas tidak ditemukan.' });
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

// Menolak path yang keluar dari folder dasar (misalnya lewat "..").
function resolveInside(baseDir, relative) {
  const target = path.resolve(baseDir, `.${path.sep}${relative}`);
  return target === baseDir || target.startsWith(baseDir + path.sep) ? target : null;
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > BODY_LIMIT) throw new store.InputError('Isi permintaan terlalu besar.');
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('bukan objek');
    return parsed;
  } catch {
    throw new store.InputError('Isi permintaan bukan JSON yang valid.');
  }
}

async function topviewStatus() {
  if (!topview.isConnected()) return { connected: false, credit: null };
  try {
    return { connected: true, credit: await topview.getCredit() };
  } catch (err) {
    if (err.code === 'NOT_CONNECTED') return { connected: false, credit: null, error: err.message };
    return { connected: true, credit: null, error: err.message };
  }
}

function handleEvents(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
  });
  res.write('retry: 3000\n\n');
  const send = ({ type, data }) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  const heartbeat = setInterval(() => res.write(': tetap tersambung\n\n'), 25_000);
  bus.on('event', send);
  req.on('close', () => {
    clearInterval(heartbeat);
    bus.off('event', send);
  });
}

async function handleOAuthCallback(url, res) {
  const saved = topview.takeReturnTo();
  const returnTo = RETURN_TO_PATTERN.test(saved || '') ? saved : '#/';
  const redirect = (params) => {
    res.writeHead(302, { Location: `/${returnTo}?${new URLSearchParams(params)}` });
    res.end();
  };
  const error = url.searchParams.get('error');
  if (error) {
    const detail = url.searchParams.get('error_description') || error;
    log('warn', `Otorisasi Topview dibatalkan atau ditolak: ${detail}`);
    redirect({ topview: 'gagal', pesan: detail });
    return;
  }
  const code = url.searchParams.get('code');
  if (!code) {
    redirect({ topview: 'gagal', pesan: 'Topview tidak mengirim kode otorisasi.' });
    return;
  }
  try {
    await topview.finishLogin(code, url.searchParams.get('state'));
    redirect({ topview: 'terhubung' });
  } catch (err) {
    log('error', `Gagal menyelesaikan login Topview: ${err.message}`);
    redirect({ topview: 'gagal', pesan: err.message });
  }
}

/** Rute di bawah /api/projects/:projectId. `parts` sudah tanpa awalan itu. */
async function handleProjectApi({ method, parts, body, url, ok }, projectId) {
  const route = `${method} /${parts.join('/')}`;
  const project = store.getProject(projectId);

  if (route === 'GET /') return ok(project);
  if (route === 'PATCH /') {
    store.updateProjectTitle(projectId, body.title);
    return ok();
  }
  if (route === 'DELETE /') {
    await store.deleteProject(projectId);
    return ok();
  }
  if (route === 'PATCH /settings') return ok(store.updateSettings(projectId, body));

  // --- scene dan panel ---
  if (route === 'POST /scenes') {
    const scene = store.addScene(projectId);
    return ok({ project, sceneId: scene.id });
  }
  if (parts[0] === 'scenes' && parts[1]) {
    const sceneId = parts[1];
    if (parts.length === 2 && method === 'PATCH') {
      store.updateScene(projectId, sceneId, body);
      return ok();
    }
    if (parts.length === 2 && method === 'DELETE') return ok({ project: await store.deleteScene(projectId, sceneId) });
    if (parts[2] === 'move' && method === 'POST') {
      return ok({ project: store.moveScene(projectId, sceneId, Number(body.direction)) });
    }
    if (parts[2] === 'panels' && method === 'POST') {
      // `items`: adegan dari Claude yang dipilih Ay (kontrak-mention-wajah.md bagian 11).
      // `parentId`: panel baru menjadi sub adegan panel itu (kontrak-sub-adegan.md bagian 2).
      if (body && 'items' in body) {
        const panels = store.addPanels(projectId, sceneId, body.items, body.parentId ?? null);
        return ok({ project, panelIds: panels.map((panel) => panel.id) });
      }
      const panel = store.addPanel(projectId, sceneId, body?.parentId ?? null);
      return ok({ project, panelId: panel.id });
    }
    // Rencana Perintah ke Claude (kontrak-mention-wajah.md bagian 12): ubah, tambah, dan urutan sekaligus.
    if (parts[2] === 'panel-plan' && parts.length === 3 && method === 'POST') {
      const panels = store.applyPanelPlan(projectId, sceneId, body);
      return ok({ project, panelIds: panels.map((panel) => panel.id) });
    }
  }
  if (parts[0] === 'panels' && parts[1]) {
    const panelId = parts[1];
    if (parts.length === 2 && method === 'PATCH') {
      // `panel` ikut dikirim: sebutan @ di prompt bisa mengubah assetIds (kontrak-mention-wajah.md bagian 3).
      return ok({ ok: true, panel: store.updatePanel(projectId, panelId, body) });
    }
    if (parts.length === 2 && method === 'DELETE') return ok({ project: await store.deletePanel(projectId, panelId) });
    // Lembar yang dibuat sebelum salinan otomatis (kontrak-aset.md 10.8): dipasang ke panel frame lain lewat tombol.
    if (parts[2] === 'images' && parts[3] && parts[4] === 'sheet-copies' && method === 'POST') {
      return ok({ panelIds: await store.copySheetImage(projectId, panelId, parts[3]) });
    }
    // Lembar induk dipotong ke sub adegannya; otomatis sesudah generate, tombol ini untuk ulang (kontrak-sub-adegan.md 4).
    if (parts[2] === 'images' && parts[3] && parts[4] === 'crops' && parts.length === 5 && method === 'POST') {
      return ok({ panelIds: await store.cropSheetImage(projectId, panelId, parts[3]) });
    }
    // Lembar induk disusun ulang dari gambar aktif sub adegannya, tanpa generate (kontrak-sub-adegan.md 10).
    if (parts[2] === 'sub-sheets' && parts.length === 3 && method === 'POST') {
      return ok(await store.composeSubSheet(projectId, panelId));
    }
    // Varian lembar storyboard (kontrak-sub-adegan.md bagian 13): pakai satu varian, atau buang varian lain sekelompoknya.
    if (parts[2] === 'images' && parts[3] && parts[4] === 'use' && parts.length === 5 && method === 'POST') {
      return ok(await store.useSheetVariant(projectId, panelId, parts[3]));
    }
    if (parts[2] === 'images' && parts[3] && parts[4] === 'other-variants' && parts.length === 5 && method === 'DELETE') {
      return ok(await store.deleteOtherVariants(projectId, panelId, parts[3]));
    }
    // Pilih frame per sub (kontrak-sub-adegan.md 13.6): kotak frame untuk thumbnail, lalu satu frame jadi gambar aktif sub.
    if (parts[2] === 'images' && parts[3] && parts[4] === 'frames' && parts.length === 5 && method === 'GET') {
      return ok(await store.sheetFrameBoxes(projectId, panelId, parts[3]));
    }
    if (parts[2] === 'images' && parts[3] && parts[4] === 'frames' && parts[5] && parts.length === 6 && method === 'POST') {
      return ok(await store.pickSheetFrame(projectId, panelId, parts[3], parts[5]));
    }
    // Cek kemiripan wajah satu gambar, diulang atas permintaan (kontrak-kemiripan-wajah.md bagian 7). Tanpa kredit.
    if (parts[2] === 'images' && parts[3] && parts[4] === 'similarity' && parts.length === 5 && method === 'POST') {
      return ok(faceSimilarity.measureImage(projectId, panelId, parts[3]));
    }
    if (parts[2] === 'images' && parts[3] && parts.length === 4 && method === 'DELETE') {
      await store.deleteImage(projectId, panelId, parts[3]);
      return ok();
    }
    if (parts[2] === 'cancel' && method === 'POST') {
      await generate.cancelQueued(projectId, panelId);
      return ok();
    }
    if (parts[2] === 'resume' && method === 'POST') {
      generate.resumeJob(projectId, panelId);
      return ok();
    }
  }

  // --- generate ---
  if (route === 'POST /generate/preview') return ok(await generate.previewGeneration(projectId, body.panelIds, body));
  if (route === 'POST /generate') return ok(await generate.enqueueGeneration(projectId, body.panelIds, body));
  // Semua gambar proyek yang belum punya hasil ukur kemiripan wajah yang berlaku. Tanpa kredit.
  if (route === 'POST /similarity') return ok(faceSimilarity.measureMissing(projectId));

  // --- canvas dan model proyek ini ---
  if (route === 'POST /canvases') {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 200) throw new store.InputError('Nama canvas wajib diisi, maksimal 200 karakter.');
    const canvas = await topview.createCanvas(name);
    store.updateSettings(projectId, { canvasId: canvas.canvasId, canvasName: canvas.name });
    log('info', `Canvas "${canvas.name}" dibuat di Topview dan dipilih sebagai tujuan.`, { projectId });
    return ok(canvas);
  }
  if (route === 'GET /canvas-link') {
    const { canvasId } = project.settings;
    if (!canvasId) throw new store.InputError('Canvas tujuan belum dipilih.');
    return ok({ webLink: await topview.getCanvasLink(canvasId) });
  }
  if (route === 'GET /models') {
    const { canvasId } = project.settings;
    if (!canvasId) throw new store.InputError('Pilih canvas dulu. Daftar model dibaca per canvas.');
    return ok(await topview.getImageCapabilities(canvasId, { refresh: url.searchParams.get('refresh') === '1' }));
  }
  if (route === 'GET /log') return ok(recentLog(projectId));

  return null;
}

async function handleApi(req, res, url) {
  const { method } = req;
  const parts = url.pathname.split('/').filter(Boolean).slice(1); // buang "api"
  const route = `${method} /${parts.join('/')}`;
  const raw = isUploadRequest(method, url.pathname) || isMusicUpload(method, url.pathname);
  const body = method === 'GET' || method === 'DELETE' || raw ? {} : await readBody(req);
  const ok = (data = { ok: true }) => sendJson(res, 200, data);
  if ((await handleClaudeApi({ method, parts, body, send: (status, data) => sendJson(res, status, data) })) !== null) return;
  if ((await handleAssetApi({ method, parts, body, req, url, send: (status, data) => sendJson(res, status, data) })) !== null) return;
  if ((await handleVideoApi({ method, parts, body, url, send: (status, data) => sendJson(res, status, data) })) !== null) return;
  if ((await handleMusicApi({ method, parts, body, req, url, send: (status, data) => sendJson(res, status, data) })) !== null) return;
  if ((await handleMarkApi({ method, parts, body, url, send: (status, data) => sendJson(res, status, data) })) !== null) return;
  if ((await handleSceneSongApi({ method, parts, body, send: (status, data) => sendJson(res, status, data) })) !== null) return;
  if ((await handleCanvasApi({ method, parts, body, send: (status, data) => sendJson(res, status, data) })) !== null) return;

  // --- daftar proyek ---
  if (route === 'GET /projects') {
    const templates = Object.entries(store.TEMPLATES).map(([id, item]) => ({ id, label: item.label }));
    // "claude" tidak punya build di TEMPLATES: scenenya dikirim UI dari draf survei (kontrak 4.3).
    templates.push({ id: 'claude', label: 'Disusun Claude dari jawaban survei' });
    return ok({ projects: store.listProjects(), templates });
  }
  // POST /projects ditangani handleClaudeApi (perluasan kontrak 4.3).
  if (parts[0] === 'projects' && parts[1]) {
    const handled = await handleProjectApi({ method, parts: parts.slice(2), body, url, ok }, parts[1]);
    if (handled !== null) return handled;
  }

  // --- Topview (satu koneksi untuk semua proyek) ---
  if (route === 'GET /topview/status') return ok(await topviewStatus());
  if (route === 'POST /topview/login') {
    const returnTo = RETURN_TO_PATTERN.test(body.returnTo || '') ? body.returnTo : '#/';
    return ok(await topview.startLogin(returnTo));
  }
  if (route === 'POST /topview/logout') {
    await topview.logout();
    return ok();
  }
  if (route === 'GET /topview/canvases') return ok(await topview.listCanvases());
  if (route === 'POST /topview/estimate') {
    const { credits } = await topview.estimateImageCredits({
      model: body.model,
      aspectRatio: body.aspectRatio,
      resolution: body.resolution,
      quality: body.quality,
    });
    return ok({ estimate: credits });
  }

  return sendJson(res, 404, { error: 'Alamat API tidak dikenal.' });
}

async function handleRequest(req, res) {
  try {
    // Server ini bisa memakai kredit Topview, jadi hanya menerima permintaan
    // dari halaman aplikasi sendiri: cek Host (DNS rebinding) dan Origin (CSRF).
    if (!ALLOWED_HOSTS.has(req.headers.host)) {
      sendJson(res, 403, { error: 'Host tidak diizinkan.' });
      return;
    }
    const url = new URL(req.url, ORIGIN);
    const pathname = decodeURIComponent(url.pathname);

    if (pathname.startsWith('/api/')) {
      const { origin } = req.headers;
      if (req.method !== 'GET') {
        if (origin && !ALLOWED_ORIGINS.has(origin)) {
          sendJson(res, 403, { error: 'Origin tidak diizinkan.' });
          return;
        }
        const hasBody = Number(req.headers['content-length'] || 0) > 0;
        const type = req.headers['content-type'] || '';
        // Unggah aset menerima berkas mentah. Tipe yang diizinkan bukan tipe "simple request", jadi
        // browser lintas origin tetap harus preflight. Jenis berkasnya dicek dari byte awal.
        if (isUploadRequest(req.method, pathname)) {
          if (!/^(image\/[a-z0-9.+-]+|application\/octet-stream)\s*(;|$)/i.test(type)) {
            sendJson(res, 415, { error: 'Unggah gambar harus memakai Content-Type image/* atau application/octet-stream.' });
            return;
          }
        } else if (isMusicUpload(req.method, pathname)) {
          // Sama dengan unggah gambar: audio/* bukan tipe "simple request", jenisnya dicek dari byte awal.
          if (!/^(audio\/[a-z0-9.+-]+|application\/octet-stream)\s*(;|$)/i.test(type)) {
            sendJson(res, 415, { error: 'Unggah audio harus memakai Content-Type audio/* atau application/octet-stream.' });
            return;
          }
        } else if (hasBody && !type.startsWith('application/json')) {
          sendJson(res, 415, { error: 'Content-Type harus application/json.' });
          return;
        }
      }
      if (pathname === '/api/events' && req.method === 'GET') {
        handleEvents(req, res);
        return;
      }
      await handleApi(req, res, url);
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
      return;
    }
    if (pathname === '/oauth/callback') {
      await handleOAuthCallback(url, res);
      return;
    }
    if (VENDOR[pathname]) {
      sendFile(res, path.join(ROOT, VENDOR[pathname]), 'max-age=86400');
      return;
    }
    if (pathname.startsWith('/images/')) {
      // /images/<id proyek>/<nama berkas>
      const [projectId, ...rest] = pathname.slice('/images/'.length).split('/');
      const file = PROJECT_ID_PATTERN.test(projectId) ? resolveInside(imagesDir(projectId), rest.join('/')) : null;
      if (!file) {
        sendJson(res, 400, { error: 'Path tidak valid.' });
        return;
      }
      // Nama berkas gambar unik per hasil generate, jadi aman di-cache lama.
      sendFile(res, file, 'max-age=31536000, immutable');
      return;
    }
    if (pathname.startsWith('/videos/')) {
      if (!serveVideo(req, res, pathname)) sendJson(res, 404, { error: 'Video tidak ditemukan.' });
      return;
    }
    if (pathname.startsWith('/music-files/')) {
      if (!serveMusicFile(req, res, pathname)) sendJson(res, 404, { error: 'Berkas audio tidak ditemukan.' });
      return;
    }
    if (pathname.startsWith('/asset-images/')) {
      const file = assetImageFile(pathname);
      if (!file) {
        sendJson(res, 400, { error: 'Path tidak valid.' });
        return;
      }
      sendFile(res, file, 'max-age=31536000, immutable');
      return;
    }
    if (pathname.startsWith('/mark-files/')) {
      const file = markFile(pathname);
      if (!file) {
        sendJson(res, 400, { error: 'Path tidak valid.' });
        return;
      }
      sendFile(res, file, 'max-age=31536000, immutable');
      return;
    }
    const file = resolveInside(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname.slice(1));
    if (!file) {
      sendJson(res, 400, { error: 'Path tidak valid.' });
      return;
    }
    sendFile(res, file);
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500 && !(err instanceof topview.TopviewError)) {
      log('error', `Kesalahan server: ${err.message}`);
    }
    if (!res.headersSent) sendJson(res, status, { error: err.message, code: err.code });
    else res.end();
  }
}

store.loadProjects();
generate.resumeRunningJobs();
resumeRunningClips();
resumeMusicJobs();
faceSimilarity.startFaceCheck();

const server = http.createServer(handleRequest);
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} sedang dipakai. Tutup aplikasi lain di port itu, atau jalankan ulang setelah yang lama berhenti.`);
  } else {
    console.error(err);
  }
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Storyboard berjalan di ${ORIGIN}`);
  console.log(topview.isConnected() ? 'Topview: token tersimpan.' : 'Topview: belum terhubung. Hubungkan dari tab Pengaturan.');
});

// "localhost" di Windows bisa mengarah ke IPv6 lebih dulu. Listener kedua ini
// membuat alamat itu tetap terjawab; kalau IPv6 tidak ada, cukup yang IPv4.
const serverV6 = http.createServer(handleRequest);
serverV6.on('error', () => {});
serverV6.listen(PORT, '::1');

export const ready = new Promise((resolve) => server.once('listening', resolve));

/** Menghentikan server dan memastikan project.json selesai ditulis. */
export async function stop() {
  for (const item of [server, serverV6]) {
    item.close();
    item.closeAllConnections();
  }
  await topview.disconnectClient();
  await faceSimilarity.stopFaceCheck();
  await store.flushWrites();
}

async function shutdown() {
  await stop();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
// Windows tidak punya SIGTERM untuk proses lain: NiteMovie (Tauri) meminta berhenti dengan menutup stdin.
// Hanya aktif bila diminta, supaya `npm start` di terminal tidak berhenti saat stdin-nya selesai.
if (process.env.STORYBOARD_STOP_ON_STDIN_END === '1') {
  process.stdin.once('end', shutdown);
  process.stdin.resume();
}
