// Claude tiruan di browser untuk "Sempurnakan dengan Claude" di editor klip (kontrak-claude.md bagian 4.8). Server uji
// sengaja tanpa Claude dan tanpa Topview, jadi POST claude/clip-polish, GET claude/jobs/<id>, dan POST .../cancel dijawab
// di browser. Akhir job (selesai, gagal) dikirim ke store aplikasi lewat trackJob, jalur yang sama dengan event SSE
// `claude`. Yang tetap ke server sungguhan: PATCH clips/<cid> saat "Pakai tulisan Claude" dan ketikan di Prompt gerak.
// Proyek dibuat baru per tes lewat API, jadi tidak ada tes yang menulis ke proyek seed. Ditulis Vinka.
import { namaUnik, nitemovie } from './nitemovie.ts';

type Json = Record<string, any>;

export interface ClipSetup {
  projectId: string;
  sceneId: string;
  clipId: string;
  /** id aset per nama yang diminta, urut sesuai `characters`. */
  ids: string[];
}

/**
 * Proyek baru: canvas dipilih, Karakter `characters` (nama boleh kembar), satu scene, satu klip teks ke video berjudul
 * `title` dengan Prompt gerak `prompt(ids)` (token `@{id}` boleh).
 */
export async function clipProject(baseUrl: string, { characters = ['Vinka'], title = 'Klip Claude', prompt = (ids: string[]) => `@{${ids[0]}} turns.` } = {}): Promise<ClipSetup> {
  const api = nitemovie(baseUrl);
  const projectId = await api.newProject(namaUnik('Proyek sempurnakan klip'));
  await api.settings(projectId, { canvasId: 'canvas_uji_ksc', canvasName: 'Canvas uji KSC' });
  const ids: string[] = [];
  for (const name of characters) ids.push(await api.newAsset(projectId, { kind: 'character', name, description: `${name} short black hair.` }));
  const sceneId = await api.newScene(projectId, { title: 'Scene Sempurnakan' });
  const { clipId } = await api.call('POST', `/projects/${projectId}/scenes/${sceneId}/clips`, { mode: 'text_to_video' });
  await api.call('PATCH', `/projects/${projectId}/clips/${clipId}`, { mode: 'text_to_video', title, prompt: prompt(ids) });
  return { projectId, sceneId, clipId, ids };
}

/** Prompt gerak klip yang tersimpan di server. */
export async function storedPrompt(baseUrl: string, projectId: string, clipId: string) {
  const project = await nitemovie(baseUrl).project(projectId);
  return project.scenes.flatMap((scene: Json) => scene.clips).find((clip: Json) => clip.id === clipId).prompt as string;
}

export interface FakeClaude {
  /** Body tiap POST claude/clip-polish, urut. */
  calls: Json[];
  /** Id job yang diminta batal. */
  cancels: string[];
  /** Snapshot job terakhir yang dibuat tiruan. */
  last(): Json;
}

/** POST clip-polish menjawab job `running` baru; GET job menjawab snapshot terakhir; batal menjadikannya `cancelled`. */
export async function fakeClaudeClip(browser: any, baseUrl: string, projectId: string): Promise<FakeClaude> {
  const calls: Json[] = [];
  const cancels: string[] = [];
  const jobs = new Map<string, Json>();
  let last: Json | null = null;
  await browser.route(`${baseUrl}/api/projects/${projectId}/claude/clip-polish`, async (route: any) => {
    const body = JSON.parse(route.request.postData || '{}');
    calls.push(body);
    const job = {
      id: `cj_e2e_${String(calls.length).padStart(9, '0')}`,
      kind: 'clip-polish',
      projectId,
      clipId: body.clipId,
      status: 'running',
      startedAt: new Date().toISOString(),
      finishedAt: null,
      timeoutMs: 600_000,
      fields: [],
      instruction: '',
      items: [],
      result: null,
      error: null,
    };
    jobs.set(job.id, job);
    last = job;
    await route.fulfill({ json: { job } });
  });
  await browser.route(`${baseUrl}/api/claude/jobs/**`, async (route: any) => {
    const parts = new URL(route.request.url).pathname.split('/');
    const job = jobs.get(parts[4]);
    if (!job) return route.continue();
    if (parts[5] === 'cancel') {
      cancels.push(job.id);
      Object.assign(job, { status: 'cancelled', finishedAt: new Date().toISOString(), error: { code: 'cancelled', message: 'Dibatalkan.', detail: null, raw: null } });
    }
    await route.fulfill({ json: { job } });
  });
  return { calls, cancels, last: () => last! };
}

/** Akhir job dikirim ke store aplikasi seperti event SSE `claude`. */
export async function finishJob(browser: any, job: Json, patch: Json) {
  const snapshot = { ...job, finishedAt: new Date().toISOString(), ...patch };
  await browser.evaluate(async (snap: Json) => {
    const store = await import('/js/store.js');
    store.trackJob(snap);
  }, snapshot);
  Object.assign(job, snapshot);
}

/** Jawaban Claude yang lolos perapian server (bentuk `job.result`, kontrak 4.8). */
export const draft = (prompt: string, notes: string[] = [], chars = 1234) => ({ status: 'done', result: { prompt, chars, limit: 4000, notes } });

/** Galat invalid-output seperti clipPolishFromClaude untuk token Ay yang hilang. */
export const lostToken = (name: string) => ({
  status: 'failed',
  error: {
    code: 'invalid-output',
    message: 'Jawaban Claude tidak sesuai format.',
    detail: `Claude menghapus sebutan ${name} dari Prompt gerak. Sebutan yang sudah ada harus tetap utuh.`,
    raw: '{"prompt":"She turns."}',
  },
});

/** Memilih klip di daftar scene (desktop) atau tombol pindah "Klip 01" (layar sempit). */
export async function openClip(screen: any, browser: any, title = 'Klip Claude') {
  const narrow = (await browser.evaluate(() => window.innerWidth)) < 600;
  await screen.getByRole('button', narrow ? { name: 'Klip 01', exact: true } : { name: new RegExp(`^${title} `) }).tap();
  await screen.getByLabel('Prompt gerak').waitFor();
}

/** Isi textarea Prompt gerak. */
export const motionValue = (browser: any) => browser.evaluate(() => (document.querySelector('textarea[id^="clip-prompt-"]') as HTMLTextAreaElement)?.value ?? null);
