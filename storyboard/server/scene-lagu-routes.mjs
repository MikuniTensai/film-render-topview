// Rute susun scene dari lirik dan simpan banyak rentang sekaligus (docs/kontrak-scene-lagu.md bagian 3). index.mjs
// memanggil handleSceneSongApi sebelum rute proyek lain; `parts` sudah tanpa awalan "api".
import crypto from 'node:crypto';
import * as store from './store.mjs';
import { hasWork, planArrangement } from './scene-lagu.mjs';

const PREVIEW_TTL = 10 * 60 * 1000;
// shortcut: pratinjau dan urungkan hanya di memori, hilang saat server mulai ulang; ditingkatkan bila Ay butuh urungkan
// lintas mulai ulang.
const previews = new Map(); // previewId -> { projectId, fingerprint, at }
const undos = new Map(); // id proyek -> catatan susunan terakhir

const busy = (scene) => scene.panels.some(store.hasActiveJob) || (scene.clips || []).some(store.hasActiveJob);
const planFor = (project) => planArrangement(project.scenes, project.music.lyrics.sections, busy);

function preview(projectId) {
  const project = store.getProject(projectId);
  if (!project.music.lyrics.sections.length) throw new store.InputError('Lirik masih kosong.');
  const { rows, changeCount, fingerprint } = planFor(project);
  for (const [id, entry] of previews) if (Date.now() - entry.at > PREVIEW_TTL) previews.delete(id);
  const previewId = `sa_${crypto.randomBytes(8).toString('hex')}`;
  previews.set(previewId, { projectId, fingerprint, at: Date.now() });
  return { previewId, changeCount, rows };
}

// Bentuk scene dan panel sama dengan store.addScene dan store.addPanel (dijaga tes scene-lagu-api).
function newScene(row) {
  return {
    id: store.newId('sc'),
    title: row.title,
    concept: '',
    lyrics: row.lyricsChange?.to ?? '',
    note: '',
    styleOverride: '',
    panels: [
      { id: store.newId('pn'), title: 'Panel 1', prompt: '', aspectRatio: null, images: [], activeImageId: null, job: null, assetIds: [], model: null },
    ],
    draft: null,
    clips: [],
    lipSync: {},
  };
}

function apply(projectId, body) {
  const project = store.getProject(projectId);
  const entry = typeof body.previewId === 'string' ? previews.get(body.previewId) : null;
  const plan = planFor(project);
  if (!entry || entry.projectId !== projectId || Date.now() - entry.at > PREVIEW_TTL || entry.fingerprint !== plan.fingerprint) {
    throw new store.ConflictError('arrange-stale', 'Scene atau lirik berubah sejak pratinjau. Pratinjau dihitung ulang; belum ada yang diubah.');
  }
  const keepLyrics = body.keepLyrics ?? [];
  if (!Array.isArray(keepLyrics) || keepLyrics.some((id) => typeof id !== 'string')) throw new store.InputError('keepLyrics harus daftar id scene.');
  previews.delete(body.previewId);

  const { sections } = project.music.lyrics;
  const record = {
    undoId: `su_${crypto.randomBytes(8).toString('hex')}`,
    order: project.scenes.map((scene) => scene.id),
    links: Object.fromEntries(sections.map((section) => [section.id, section.fromSceneId])),
    fields: {}, // id scene -> { before: { title, lyrics }, after: { title, lyrics } }
    created: [],
  };
  const byId = new Map(project.scenes.map((scene) => [scene.id, scene]));
  project.scenes = plan.rows.map((row) => {
    if (row.action === 'create') {
      const scene = newScene(row);
      record.created.push(scene.id);
      sections.find((section) => section.id === row.sectionId).fromSceneId = scene.id;
      return scene;
    }
    const scene = byId.get(row.sceneId);
    if (row.action === 'update') {
      const before = { title: scene.title, lyrics: scene.lyrics };
      if (row.titleChange) scene.title = row.titleChange.to;
      if (row.lyricsChange && !keepLyrics.includes(scene.id)) scene.lyrics = row.lyricsChange.to;
      if (scene.title !== before.title || scene.lyrics !== before.lyrics) {
        record.fields[scene.id] = { before, after: { title: scene.title, lyrics: scene.lyrics } };
      }
    }
    return scene;
  });
  undos.set(projectId, record);
  store.commitArrangement(project);
  return { project, undoId: record.undoId, created: record.created };
}

function undo(projectId, body) {
  const project = store.getProject(projectId);
  const record = undos.get(projectId);
  if (!record || record.undoId !== body.undoId) {
    throw new store.ConflictError('undo-stale', 'Susunan ini tidak bisa diurungkan lagi: sudah diurungkan, ada susunan yang lebih baru, atau server sempat mulai ulang.');
  }
  undos.delete(projectId);
  const find = (id) => project.scenes.find((scene) => scene.id === id);
  const released = [];
  const kept = [];
  for (const id of record.created) {
    const scene = find(id);
    if (!scene) continue;
    if (hasWork(scene)) kept.push({ sceneId: id, title: scene.title });
    else released.push(id);
  }
  project.scenes = project.scenes.filter((scene) => !released.includes(scene.id));
  for (const section of project.music.lyrics.sections) {
    if (released.includes(section.fromSceneId) && section.id in record.links) section.fromSceneId = record.links[section.id];
  }
  const edited = [];
  for (const [id, { before, after }] of Object.entries(record.fields)) {
    const scene = find(id);
    if (!scene) continue;
    if (scene.title === after.title) scene.title = before.title;
    if (scene.lyrics === after.lyrics) scene.lyrics = before.lyrics;
    if (scene.title !== before.title || scene.lyrics !== before.lyrics) edited.push({ sceneId: id, title: scene.title });
  }
  const rank = new Map(record.order.map((id, index) => [id, index]));
  const old = project.scenes.filter((scene) => rank.has(scene.id)).sort((a, b) => rank.get(a.id) - rank.get(b.id));
  project.scenes = [...old, ...project.scenes.filter((scene) => !rank.has(scene.id))];
  store.commitArrangement(project);
  return { project, released, kept, edited };
}

export async function handleSceneSongApi({ method, parts, body, send }) {
  if (parts[0] !== 'projects' || !parts[1]) return null;
  const projectId = parts[1];
  const rest = parts.slice(2);
  const route = `${method} /${rest.join('/')}`;
  const ok = (data) => send(200, data);
  try {
    if (route === 'POST /scene-arrangement/preview') return ok(preview(projectId));
    if (route === 'POST /scene-arrangement') return ok(apply(projectId, body));
    if (route === 'POST /scene-arrangement/undo') return ok(undo(projectId, body));
    if (method === 'PUT' && rest[0] === 'music' && rest[1] === 'tracks' && rest[2] && rest[3] === 'ranges' && rest.length === 4) {
      return ok({ ranges: store.setSceneRanges(projectId, rest[2], body) });
    }
  } catch (err) {
    if (err instanceof store.ConflictError) return send(409, { error: err.message, code: err.code, ...err.extra });
    throw err;
  }
  return null;
}
