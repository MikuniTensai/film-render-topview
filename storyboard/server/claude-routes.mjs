// Rute fitur Claude (kontrak bagian 4). index.mjs memanggil ini sebelum rute
// lainnya; `parts` sudah tanpa awalan "api". Mengembalikan null bila bukan rute di sini.
import * as store from './store.mjs';
import * as topview from './topview.mjs';
import * as jobs from './claude-jobs.mjs';
import { getStatus } from './claude-runner.mjs';
import { profileState, selectProfile } from './claude-profile.mjs';
import { CLAUDE_TIMEOUT_MS } from './config.mjs';
import { log } from './bus.mjs';

export async function handleClaudeApi({ method, parts, body, send }) {
  const route = `${method} /${parts.join('/')}`;
  try {
    if (route === 'GET /claude/status') {
      return send(200, { ...(await getStatus()), timeoutMs: CLAUDE_TIMEOUT_MS, activeJob: jobs.activeSnapshot() });
    }
    if (route === 'GET /claude/profile') return send(200, profileState());
    if (route === 'PUT /claude/profile') {
      // Login job yang berjalan sudah dicek dengan profil lama; sisa antreannya tidak boleh pindah akun di tengah.
      const running = jobs.activeSnapshot();
      if (running) throw new store.ConflictError('busy', 'Claude masih mengerjakan permintaan lain. Ganti profil setelah selesai atau dibatalkan.', { jobId: running.id });
      if (!selectProfile(body.profile)) throw new store.InputError('Profil Claude Code tidak dikenal.');
      log('info', body.profile === null ? 'Profil Claude Code: ikut lingkungan aplikasi.' : `Profil Claude Code diganti ke "${body.profile}".`);
      return send(200, profileState());
    }
    if (route === 'POST /claude/survey') return send(200, { job: jobs.startSurvey(body) });
    if (parts[0] === 'claude' && parts[1] === 'jobs' && parts[2]) {
      if (parts.length === 3 && method === 'GET') return send(200, { job: jobs.getJob(parts[2]) });
      if (parts.length === 4 && parts[3] === 'cancel' && method === 'POST') return send(200, { job: await jobs.cancelJob(parts[2]) });
    }
    // Perluasan pembuatan proyek: brief, settings, dan scene dari Claude.
    if (route === 'POST /projects') return send(200, { projectId: store.createProject(body, topview.newProjectImageSettings()).id });
    if (parts[0] === 'projects' && parts[1] && parts.length === 4 && method === 'POST') {
      if (parts[2] === 'claude' && parts[3] === 'scenes') return send(200, { job: jobs.startScenes(parts[1], body) });
      if (parts[2] === 'claude' && parts[3] === 'music-lyrics') return send(200, { job: jobs.startMusicLyrics(parts[1], body) });
      if (parts[2] === 'claude' && parts[3] === 'music-style') return send(200, { job: jobs.startMusicStyle(parts[1], body) });
      if (parts[2] === 'claude' && parts[3] === 'panel-polish') return send(200, { job: jobs.startPanelPolish(parts[1], body) });
      if (parts[2] === 'claude' && parts[3] === 'clip-polish') return send(200, { job: await jobs.startClipPolish(parts[1], body) });
      if (parts[2] === 'claude' && parts[3] === 'scene-panels') return send(200, { job: jobs.startScenePanels(parts[1], body) });
      if (parts[2] === 'claude' && parts[3] === 'scene-command') return send(200, { job: jobs.startSceneCommand(parts[1], body) });
      if (parts[2] === 'claude' && parts[3] === 'mark-text') return send(200, { job: jobs.startMarkText(parts[1], body) });
      if (parts[2] === 'drafts' && parts[3] === 'apply') return send(200, { scenes: store.applyDrafts(parts[1], body.items) });
    }
  } catch (err) {
    if (err instanceof store.ConflictError) return send(409, { error: err.message, code: err.code, ...err.extra });
    throw err;
  }
  return null;
}
