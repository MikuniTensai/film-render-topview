// Rute Rapikan canvas (docs/kontrak-kanvas.md bagian 3). index.mjs memanggil handleCanvasApi sebelum rute proyek;
// `parts` sudah tanpa awalan "api".
import * as store from './store.mjs';
import * as tidy from './canvas-tidy.mjs';

export async function handleCanvasApi({ method, parts, body, send }) {
  if (parts[0] !== 'projects' || !parts[1] || parts[2] !== 'canvas-tidy') return null;
  const [, projectId, , ...rest] = parts;
  const route = `${method} /${rest.join('/')}`;
  const ok = (data) => send(200, data);
  try {
    if (route === 'GET /') return ok(tidy.tidyStatus(projectId));
    if (route === 'POST /preview') return ok({ plan: await tidy.previewTidy(projectId) });
    if (route === 'POST /') return ok(await tidy.runTidy(projectId, body));
    if (route === 'POST /resume') return ok(await tidy.resumeTidy(projectId, body));
    if (route === 'POST /restore') return ok(await tidy.restoreTidy(projectId, body));
  } catch (err) {
    if (err instanceof store.ConflictError) return send(409, { error: err.message, code: err.code, ...err.extra });
    throw err;
  }
  return null;
}
