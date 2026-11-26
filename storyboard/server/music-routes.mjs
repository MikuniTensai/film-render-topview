// Rute musik proyek (docs/kontrak-musik.md). index.mjs memanggil handleMusicApi sebelum rute proyek lain;
// `parts` sudah tanpa awalan "api".
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { PROJECT_ID_PATTERN, assetsDir, musicDir } from './config.mjs';
import * as store from './store.mjs';
import * as topview from './topview.mjs';
import * as music from './music.mjs';
import { audioFit, deriveRange, sectionSpans, sectionsFromScenes, untimedLabels } from './lyrics.mjs';
import * as musicTopview from './music-topview.mjs';

const { lyricsToSend } = musicTopview;
import { sendRanged } from './video-routes.mjs';

const AUDIO_TYPES = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4' };

/**
 * /music-files/<id proyek>/<berkas> untuk versi lagu (`mt_`), audio acuan (`mr_`), dan rekaman suara Karakter (`av_`,
 * disimpan di assets/), dengan Range. false bila tidak ada.
 */
export function serveMusicFile(req, res, pathname) {
  const [projectId, file, ...extra] = pathname.slice('/music-files/'.length).split('/');
  const match = /^(mt|mr|av)_[0-9a-f]{12}\.(mp3|wav|m4a)$/.exec(file || '');
  if (extra.length || !match || !PROJECT_ID_PATTERN.test(projectId)) return false;
  const full = path.join(match[1] === 'av' ? assetsDir(projectId) : musicDir(projectId), file);
  if (!fs.existsSync(full)) return false;
  sendRanged(req, res, full, AUDIO_TYPES[match[2]]);
  return true;
}

const UPLOAD_PATH = /^\/api\/projects\/pr_[0-9a-f]{12}\/(music\/(references|tracks)|assets\/as_[0-9a-f]{12}\/voice\/audio)$/;

/** Rute musik yang menerima berkas audio mentah, bukan JSON. */
export const isMusicUpload = (method, pathname) => method === 'POST' && UPLOAD_PATH.test(pathname);

/** Model musik dari Topview, atau null bila Topview belum terhubung (teks lirik tetap bisa disusun). */
async function musicModels() {
  try {
    return (await topview.getMusicModels()).models;
  } catch (err) {
    if (err.code === 'NOT_CONNECTED') return null;
    throw err;
  }
}

/** Teks lirik terkirim dan masalah yang menahan kirim (kontrak 4.4). Teks lirik tidak pernah dipotong. */
async function compiled(projectId, wanted) {
  const project = store.getProject(projectId);
  const { draft } = project.music;
  const { text, problems, notes } = lyricsToSend(project);

  const models = await musicModels();
  const name = wanted || draft.model;
  const model = (name ? models?.find((item) => item.submitModel === name) : models?.[0]) ?? null;
  if (!models) problems.push('Topview belum terhubung, batas lirik model belum terbaca.');
  else if (wanted && !model) throw new store.InputError(`Model musik "${wanted}" tidak ada di daftar Topview.`);
  else if (!model) problems.push(name ? `Model musik "${name}" tidak ada lagi di daftar Topview. Pilih model lain.` : 'Topview tidak mengirim model musik.');

  const limit = model?.limits.lyrics ?? null;
  if (model && limit === null) problems.push(`Batas lirik ${model.displayName} tidak terbaca dari Topview.`);
  if (limit !== null && text.length > limit) {
    problems.push(`Lirik ${text.length.toLocaleString('id-ID')} karakter, ${model.displayName} menerima paling banyak ${limit.toLocaleString('id-ID')}.`);
  }
  return {
    model: model?.submitModel ?? null,
    modelName: model?.displayName ?? null,
    modelSource: !model ? null : wanted ? 'query' : draft.model ? 'draft' : 'first',
    text,
    chars: text.length,
    limit,
    singerMarkers: draft.singerMarkers,
    problems,
    notes,
  };
}

/** Calon audio acuan (unggahan dan rekaman Karakter berizin) dan kecocokannya dengan tiap model (kontrak bagian 6). */
async function referenceOptions(projectId) {
  const project = store.getProject(projectId);
  const { references, draft } = project.music;
  const models = await musicModels();
  const item = (kind, id, name, audio) => ({
    kind,
    id,
    name,
    mime: audio.mime,
    bytes: audio.bytes,
    durationSec: audio.durationSec,
    selected: draft.reference?.kind === kind && (draft.reference.referenceId ?? draft.reference.assetId) === id,
    // Hanya rekaman Karakter berizin yang dikirim (diunggah saat Generate ditekan); unggahan belum (kontrak 6).
    sendable: kind === 'karakter',
    fits: fitsFor(audio, models),
  });
  return {
    sendable: true,
    note: `Yang bisa dikirim ke Topview hanya suara acuan Karakter berizin, diunggah saat Generate lagu ditekan. Audio acuan unggahan belum dikirim dari aplikasi.${models ? '' : ' Topview belum terhubung, kecocokan per model belum terbaca.'}`,
    items: [
      ...references.map((reference) => item('unggah', reference.id, reference.originalName, reference)),
      ...project.assets.filter(store.hasUsableVoice).map((asset) => item('karakter', asset.id, asset.name, asset.voice.audio)),
    ],
  };
}

const spansOf = (project, track) =>
  sectionSpans(project.music.lyrics.sections, track.sectionTimes, Math.round(track.durationSec * 1000), track.ranges);

function untimedProblems(spans) {
  const labels = untimedLabels(spans);
  return labels.length ? [`Bagian belum punya rentang waktu di versi lagu ini: ${labels.join(', ')}. Liriknya tidak ikut diturunkan.`] : [];
}

/** Lirik, penyanyi, dan peringatan lip sync di rentang scene pada satu versi lagu, bawaannya lagu aktif (kontrak bagian 9). */
function derived(projectId, sceneId, wantedTrackId) {
  const { project, scene } = store.findScene(projectId, sceneId);
  const { music: songs } = project;
  const trackId = wantedTrackId || songs.activeTrackId;
  const result = { trackId: trackId ?? null, range: null, lines: [], singers: [], partialSections: [], problems: [] };
  if (!trackId) return { ...result, problems: ['Belum ada lagu aktif. Pilih versi lagu dulu.'] };
  const track = songs.tracks.find((item) => item.id === trackId);
  if (!track) throw new store.NotFoundError('Versi lagu');
  const spans = spansOf(project, track);
  const problems = untimedProblems(spans);
  if (track.lyricsSha && track.lyricsSha !== songs.lyrics.sha) problems.push('Versi lagu ini dibuat dari lirik versi lama; waktu bagian bisa tidak cocok.');
  const range = track.ranges[scene.id] ?? null;
  if (!range) return { ...result, problems: ['Scene ini belum punya rentang di versi lagu ini.', ...problems] };
  const characters = project.assets.filter((asset) => asset.kind === 'character');
  const found = deriveRange(spans, range, characters.map((asset) => asset.id));
  for (const asset of characters) {
    if (scene.lipSync[asset.id] && !found.singers.includes(asset.id)) problems.push(`"${asset.name}" dicentang lip sync tapi tidak menyanyi di rentang scene ini.`);
  }
  return { trackId, range, ...found, problems };
}

const fitsFor = (audio, models) =>
  (models || []).map((model) => ({ submitModel: model.submitModel, displayName: model.displayName, problems: audioFit(audio, model) }));

/**
 * Suara acuan aset Karakter (kontrak bagian 8). Rekaman hanya dikirim ke Topview sebagai suara acuan generate lagu, saat
 * Generate ditekan (music-topview.mjs); tidak pernah ke klon suara.
 */
async function handleVoice(projectId, assetId, tail, { body, req, url, ok }) {
  if (tail === 'GET /') {
    const { asset } = store.findAsset(projectId, assetId);
    if (asset.kind !== 'character') throw new store.InputError('Suara acuan hanya untuk aset Karakter.');
    const models = asset.voice?.audio ? await musicModels() : [];
    return ok({
      voice: asset.voice,
      consentText: store.VOICE_CONSENT_TEXT,
      fits: asset.voice?.audio ? fitsFor(asset.voice.audio, models) : [],
      note: models ? null : 'Topview belum terhubung, kecocokan per model belum terbaca.',
    });
  }
  if (tail === 'PUT /') return ok({ asset: store.setAssetVoice(projectId, assetId, body) });
  if (tail === 'POST /audio') {
    store.checkVoiceUpload(projectId, assetId);
    const saved = await music.saveAudioUpload(req, assetsDir(projectId), 'av', music.REFERENCE_MAX_BYTES);
    try {
      return ok({ asset: await store.setVoiceAudio(projectId, assetId, saved, url.searchParams.get('name')) });
    } catch (err) {
      await fsp.rm(path.join(assetsDir(projectId), saved.file), { force: true });
      throw err;
    }
  }
  if (tail === 'DELETE /audio') return ok({ asset: await store.deleteVoiceAudio(projectId, assetId) });
  return null;
}

export async function handleMusicApi({ method, parts, body, req, url, send }) {
  if (parts[0] !== 'projects' || !parts[1]) return null;
  const projectId = parts[1];
  const rest = parts.slice(2);
  const route = `${method} /${rest.join('/')}`;
  const ok = (data = { ok: true }) => send(200, data);
  try {
    if (route === 'GET /music-models') {
      store.getProject(projectId);
      return ok(await topview.getMusicModels({ refresh: url.searchParams.get('refresh') === '1' }));
    }
    if (method === 'GET' && rest[0] === 'scenes' && rest[1] && rest[2] === 'derived' && rest.length === 3) {
      return ok(derived(projectId, rest[1], url.searchParams.get('track')));
    }
    if (rest[0] === 'assets' && rest[1] && rest[2] === 'voice') return await handleVoice(projectId, rest[1], `${method} /${rest.slice(3).join('/')}`, { body, req, url, ok });
    if (rest[0] !== 'music') return null;
    if (route === 'GET /music') {
      const project = store.getProject(projectId);
      return ok({ music: project.music, songDurationSec: store.songDurationSec(project) });
    }
    if (route === 'PATCH /music/draft') return ok({ draft: store.updateMusicDraft(projectId, body) });
    if (route === 'PATCH /music/timing') return ok({ timing: store.updateMusicTiming(projectId, body) });
    if (route === 'POST /music/lyrics-from-scenes') return ok({ sections: sectionsFromScenes(store.getProject(projectId).scenes) });
    if (route === 'PUT /music/lyrics') return ok({ lyrics: store.setLyrics(projectId, body.sections) });
    if (route === 'POST /music/lyrics/lock') return ok(store.lockLyrics(projectId, true));
    if (route === 'POST /music/lyrics/unlock') return ok(store.lockLyrics(projectId, false));
    if (route === 'GET /music/lyrics/compiled') return ok(await compiled(projectId, url.searchParams.get('model')));
    if (route === 'GET /music/reference-options') return ok(await referenceOptions(projectId));
    if (route === 'POST /music/preview') return ok(await musicTopview.previewMusic(projectId));
    if (route === 'POST /music/generate') return ok(await musicTopview.generateMusic(projectId, body));
    if (route === 'POST /music/resume') {
      musicTopview.resumeMusic(projectId);
      return ok();
    }
    if (route === 'POST /music/references') {
      store.checkMusicRoom(projectId, 'references');
      const saved = await music.saveAudioUpload(req, musicDir(projectId), 'mr', music.REFERENCE_MAX_BYTES);
      return ok({ reference: store.addMusicReference(projectId, saved, url.searchParams.get('name')) });
    }
    if (method === 'DELETE' && rest[1] === 'references' && rest[2] && rest.length === 3) {
      return ok({ ok: true, draft: await store.deleteMusicReference(projectId, rest[2]) });
    }
    if (route === 'POST /music/tracks') {
      store.checkMusicRoom(projectId, 'tracks');
      const saved = await music.saveAudioUpload(req, musicDir(projectId), 'mt', music.TRACK_MAX_BYTES);
      try {
        return ok({ track: store.addUploadedTrack(projectId, saved, { title: url.searchParams.get('title'), originalName: url.searchParams.get('name') }) });
      } catch (err) {
        // Judul tidak sah baru ketahuan sesudah berkas tertulis; jangan tinggalkan berkas tanpa versi.
        await fsp.rm(path.join(musicDir(projectId), saved.file), { force: true });
        throw err;
      }
    }
    if (rest[1] === 'tracks' && rest[2]) {
      const tail = `${method} /${rest.slice(3).join('/')}`;
      if (tail === 'PATCH /') return ok({ track: store.updateTrack(projectId, rest[2], body) });
      if (tail === 'POST /activate') return ok({ activeTrackId: store.activateTrack(projectId, rest[2]) });
      if (tail === 'DELETE /') return ok({ music: await store.deleteTrack(projectId, rest[2]) });
      if (tail === 'PUT /section-times') {
        const sectionTimes = store.setSectionTimes(projectId, rest[2], body);
        const project = store.getProject(projectId);
        return ok({ sectionTimes, problems: untimedProblems(spansOf(project, project.music.tracks.find((item) => item.id === rest[2]))) });
      }
      if (rest[3] === 'ranges' && rest[4] && rest.length === 5) {
        if (method === 'PUT') return ok({ range: store.setSceneRange(projectId, rest[2], rest[4], body) });
        if (method === 'DELETE') return ok({ range: store.setSceneRange(projectId, rest[2], rest[4], null) });
      }
    }
  } catch (err) {
    if (err instanceof store.ConflictError) return send(409, { error: err.message, code: err.code, ...err.extra });
    throw err;
  }
  return null;
}
