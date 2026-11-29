// Rute klip video (docs/kontrak-video.md bagian 3). index.mjs memanggil handleVideoApi sebelum rute
// proyek lain; `parts` sudah tanpa awalan "api".
import fs from 'node:fs';
import { PROJECT_ID_PATTERN } from './config.mjs';
import * as store from './store.mjs';
import * as topview from './topview.mjs';
import * as video from './video.mjs';

export async function handleVideoApi({ method, parts, body, url, send }) {
  if (parts[0] !== 'projects' || !parts[1]) return null;
  const projectId = parts[1];
  const rest = parts.slice(2);
  const route = `${method} /${rest.join('/')}`;
  const ok = (data = { ok: true }) => send(200, data);

  if (route === 'GET /video-models') {
    const { canvasId } = store.getProject(projectId).settings;
    if (!canvasId) throw new store.InputError('Pilih canvas dulu. Daftar model dibaca per canvas.');
    return ok(await topview.getVideoCapabilities(canvasId, { refresh: url.searchParams.get('refresh') === '1' }));
  }
  if (route === 'GET /audio-nodes') {
    const { canvasId } = store.getProject(projectId).settings;
    if (!canvasId) throw new store.InputError('Pilih canvas dulu. Audio acuan dibaca dari canvas proyek.');
    return ok({ canvasId, nodes: await topview.getCanvasAudioNodes(canvasId) });
  }
  if (route === 'POST /video/preview') return ok(await video.previewClips(projectId, body.clipIds));
  if (route === 'POST /video/generate') return ok(await video.enqueueClips(projectId, body.clipIds, body.previewId));

  if (rest[0] === 'scenes' && rest[1] && rest[2] === 'clips' && rest.length === 3 && method === 'POST') {
    const clip = store.addClip(projectId, rest[1], body);
    return ok({ project: store.getProject(projectId), clipId: clip.id });
  }
  // Satu klip per sub lembar storyboard (kontrak-video.md butir 15).
  if (rest[0] === 'scenes' && rest[1] && rest[2] === 'sub-clips' && rest.length === 3 && method === 'POST') {
    const made = store.addSubClips(projectId, rest[1], { panelId: body.panelId, faceMode: body.faceMode === true });
    return ok({ project: store.getProject(projectId), ...made });
  }
  if (rest[0] !== 'clips' || !rest[1]) return null;
  const clipId = rest[1];
  const tail = `${method} /${rest.slice(2).join('/')}`;
  if (tail === 'PATCH /') return ok({ clip: store.updateClip(projectId, clipId, body) });
  if (tail === 'DELETE /') return ok({ project: await store.deleteClip(projectId, clipId) });
  if (tail === 'POST /move') return ok({ project: store.moveClip(projectId, clipId, Number(body.direction)) });
  if (tail === 'POST /cancel') {
    video.cancelQueuedClip(projectId, clipId);
    return ok();
  }
  if (tail === 'POST /resume') {
    video.resumeClip(projectId, clipId);
    return ok();
  }
  return null;
}

/**
 * /videos/<id proyek>/<berkas> dengan dukungan Range, supaya pemutar bisa melompat ke tengah klip.
 * Mengembalikan false bila path tidak dikenali (pemanggil menjawab 400).
 */
export function serveVideo(req, res, pathname) {
  const [projectId, file, ...extra] = pathname.slice('/videos/'.length).split('/');
  const full = !extra.length && PROJECT_ID_PATTERN.test(projectId) ? video.videoFile(projectId, file) : null;
  if (!full) return false;
  sendRanged(req, res, full, { mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }[file.split('.').pop()]);
  return true;
}

/** Berkas media dengan dukungan Range (206, 416 di luar ukuran). Nama berkas unik per hasil, jadi aman di-cache lama. */
export function sendRanged(req, res, full, type) {
  const size = fs.statSync(full).size;
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      res.end();
      return;
    }
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    fs.createReadStream(full, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { ...headers, 'Content-Length': size });
  fs.createReadStream(full).pipe(res);
}
