// Rute pustaka aset (docs/kontrak-aset.md bagian 3 dan 5). index.mjs memanggil
// handleAssetApi sebelum rute lain; `parts` sudah tanpa awalan "api".
import path from 'node:path';
import { PROJECT_ID_PATTERN, assetsDir } from './config.mjs';
import * as store from './store.mjs';
import * as jobs from './claude-jobs.mjs';
import * as assetTopview from './asset-topview.mjs';
import * as codexImage from './codex-image.mjs';

const UPLOAD_PATH = /^\/api\/projects\/pr_[0-9a-f]{12}\/assets\/as_[0-9a-f]{12}\/(images|faces|outfits\/os_[0-9a-f]{12}\/images)$/;
const ASSET_FILE = /^ai_[0-9a-f]{12}\.(png|jpg|webp)$/;

/** Satu-satunya rute API yang menerima badan bukan JSON. */
export const isUploadRequest = (method, pathname) => method === 'POST' && UPLOAD_PATH.test(pathname);

/** /asset-images/<id proyek>/<nama berkas> ke path berkas, atau null bila bentuknya salah. */
export function assetImageFile(pathname) {
  const [projectId, file, ...rest] = pathname.slice('/asset-images/'.length).split('/');
  if (rest.length || !PROJECT_ID_PATTERN.test(projectId) || !ASSET_FILE.test(file || '')) return null;
  return path.join(assetsDir(projectId), file);
}

async function readUpload(req) {
  const declared = Number(req.headers['content-length'] || 0);
  const tooBig = () => new store.UploadError(413, `Berkas lebih dari ${store.UPLOAD_MAX_BYTES / 1024 / 1024} MB.`);
  if (declared > store.UPLOAD_MAX_BYTES) throw tooBig();
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > store.UPLOAD_MAX_BYTES) throw tooBig();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Rute `assets/<aid>/outfits/<oid>/…` (docs/kontrak-busana.md bagian 3). `rest` dimulai dari id setelan. */
async function handleOutfit({ method, rest, projectId, assetId, body, req, url, ok }) {
  const outfitId = rest[0];
  const tail = `${method} /${rest.slice(1).join('/')}`;
  if (tail === 'PATCH /') return ok({ asset: store.updateOutfit(projectId, assetId, outfitId, body) });
  if (tail === 'DELETE /') return ok({ ok: true, ...(await store.deleteOutfit(projectId, assetId, outfitId, { confirm: url.searchParams.get('confirm') === '1' })) });
  if (tail === 'POST /images') {
    store.findOutfit(projectId, assetId, outfitId); // 404 dan 400 (bukan Karakter) sebelum membaca berkas
    const bytes = await readUpload(req);
    return ok({ asset: await store.addOutfitUpload(projectId, assetId, outfitId, bytes, url.searchParams.get('name')) });
  }
  if (tail === 'POST /images/from-panel') return ok({ asset: await store.addOutfitImageFromPanel(projectId, assetId, outfitId, body) });
  if (method === 'DELETE' && rest[1] === 'images' && rest[2] && rest.length === 3) {
    return ok({ asset: await store.deleteOutfitImage(projectId, assetId, outfitId, rest[2]) });
  }
  if (tail === 'POST /topview') return ok({ asset: await assetTopview.mountOutfit(projectId, assetId, outfitId) });
  if (tail === 'POST /redesign/preview') return ok({ plan: await codexImage.previewOutfitRedesign(projectId, assetId, outfitId, body) });
  if (tail === 'POST /redesign') return ok({ job: await codexImage.startOutfitRedesign(projectId, assetId, outfitId, body) });
  if (tail === 'POST /redesign/cancel') return ok({ asset: await codexImage.cancelOutfitRedesign(projectId, assetId, outfitId) });
  return null;
}

export async function handleAssetApi({ method, parts, body, req, url, send }) {
  if (parts[0] !== 'projects' || !parts[1]) return null;
  const projectId = parts[1];
  const rest = parts.slice(2);
  const route = `${method} /${rest.join('/')}`;
  const ok = (data = { ok: true }) => send(200, data);
  try {
    if (route === 'GET /assets') return ok({ assets: store.getProject(projectId).assets });
    if (route === 'POST /assets') return ok({ asset: await store.createAsset(projectId, body) });
    if (route === 'POST /claude/assets') return ok({ job: jobs.startAssetProposals(projectId, body) });
    if (route === 'POST /claude/asset-description') return ok({ job: jobs.startAssetDescription(projectId, body) });
    if (route === 'POST /claude/outfit-text') return ok({ job: jobs.startOutfitText(projectId, body) });

    if (rest[0] !== 'assets' || !rest[1]) return null;
    const assetId = rest[1];
    const tail = `${method} /${rest.slice(2).join('/')}`;
    if (tail === 'PATCH /' && 'mainOutfitId' in body) {
      // Dikirim sendiri: balasannya berbeda (followingPanels), dan tidak ada perubahan setengah jadi (kontrak-busana 3).
      if (Object.keys(body).length > 1) throw new store.InputError('mainOutfitId dikirim sendiri, tanpa isian aset lain.');
      return ok(store.setMainOutfit(projectId, assetId, body.mainOutfitId));
    }
    if (tail === 'PATCH /') {
      const asset = store.updateAsset(projectId, assetId, body);
      if (!('name' in body) && !('description' in body)) return ok({ asset });
      return ok({ asset: await assetTopview.syncAssetText(projectId, assetId) });
    }
    if (tail === 'POST /topview') return ok({ asset: await assetTopview.mountAsset(projectId, assetId) });
    if (tail === 'POST /topview/refresh') {
      const { project } = store.findAsset(projectId, assetId);
      if (!project.settings.canvasId) throw new store.InputError('Canvas tujuan belum dipilih.');
      await assetTopview.refreshProjection(projectId, [assetId], project.settings.canvasId);
      return ok({ asset: store.findAsset(projectId, assetId).asset });
    }
    if (tail === 'DELETE /') {
      await store.deleteAsset(projectId, assetId, { confirm: url.searchParams.get('confirm') === '1' });
      return ok();
    }
    if (tail === 'POST /images') {
      store.findAsset(projectId, assetId); // 404 sebelum membaca berkas
      const bytes = await readUpload(req);
      return ok({ asset: await store.addAssetUpload(projectId, assetId, bytes, url.searchParams.get('name')) });
    }
    if (tail === 'POST /images/from-panel') return ok({ asset: await store.addAssetImageFromPanel(projectId, assetId, body) });
    if (method === 'DELETE' && rest[2] === 'images' && rest[3] && rest.length === 4) {
      return ok({ asset: await store.deleteAssetImage(projectId, assetId, rest[3]) });
    }
    if (tail === 'POST /draft/apply') {
      const asset = store.applyAssetDraft(projectId, assetId, body);
      // Sama dengan PATCH deskripsi: kartu Topview ikut diperbarui. fields kosong berarti draf dibuang.
      return ok({ asset: body.fields.length ? await assetTopview.syncAssetText(projectId, assetId) : asset });
    }
    if (tail === 'POST /faces') {
      store.findAsset(projectId, assetId); // 404 sebelum membaca berkas
      const bytes = await readUpload(req);
      return ok({ asset: await store.addFaceUpload(projectId, assetId, bytes, url.searchParams.get('name')) });
    }
    if (tail === 'POST /faces/order') return ok({ asset: store.orderFaceImages(projectId, assetId, body.faceImageIds) });
    if (method === 'DELETE' && rest[2] === 'faces' && rest[3] && rest.length === 4) {
      return ok({ asset: await store.deleteFaceImage(projectId, assetId, rest[3]) });
    }
    if (tail === 'POST /outfits') return ok({ asset: store.createOutfit(projectId, assetId, body) });
    if (rest[2] === 'outfits' && rest[3]) return await handleOutfit({ method, rest: rest.slice(3), projectId, assetId, body, req, url, ok });
  } catch (err) {
    if (err instanceof store.ConflictError) return send(409, { error: err.message, code: err.code, ...err.extra });
    throw err;
  }
  return null;
}
