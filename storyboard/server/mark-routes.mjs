// Rute Tandai (docs/kontrak-tandai.md bagian 3). index.mjs memanggil handleMarkApi sebelum rute proyek lain;
// `parts` sudah tanpa awalan "api".
import path from 'node:path';
import { PROJECT_ID_PATTERN, marksDir } from './config.mjs';
import * as store from './store.mjs';
import * as mark from './mark.mjs';

// Nama berkas buatan server (codex-image.mjs): potongan yang dikirim dan hasil Codex apa adanya.
const MARK_FILE = /^mk_[0-9a-f]{12}-(potongan|hasil)\.png$/;

export async function handleMarkApi({ method, parts, body, url, send }) {
  if (parts[0] !== 'projects' || !parts[1] || parts[2] !== 'panels' || !parts[3] || parts[4] !== 'marks') return null;
  const [, projectId, , panelId, , ...rest] = parts;
  const route = `${method} /${rest.join('/')}`;
  const ok = (data) => send(200, data);
  try {
    if (route === 'GET /options') return ok(mark.markOptions(projectId, panelId, url.searchParams.get('imageId')));
    if (route === 'POST /preview') return ok({ plan: await mark.previewMark(projectId, panelId, body) });
    if (route === 'POST /') return ok({ job: await mark.startMark(projectId, panelId, body) });
    if (method === 'POST' && rest.length === 2 && rest[1] === 'decision') {
      return ok({ ok: true, panel: store.decideMark(projectId, panelId, rest[0], body.decision) });
    }
  } catch (err) {
    if (err instanceof store.ConflictError) return send(409, { error: err.message, code: err.code, ...err.extra });
    throw err;
  }
  return null;
}

/** /mark-files/<id proyek>/<nama berkas> ke path berkas, atau null bila bentuknya salah. */
export function markFile(pathname) {
  const [projectId, file, ...rest] = pathname.slice('/mark-files/'.length).split('/');
  if (rest.length || !PROJECT_ID_PATTERN.test(projectId) || !MARK_FILE.test(file || '')) return null;
  return path.join(marksDir(projectId), file);
}
