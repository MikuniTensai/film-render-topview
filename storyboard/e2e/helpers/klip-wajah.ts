// Topview tiruan di browser untuk klip video (kontrak-video.md butir 10). Server uji e2e sengaja tanpa Topview, jadi
// status, daftar model video, dan jawaban /video/preview disuntik di browser. Isi pratinjau TIDAK ditulis tangan: rencana
// dihitung planClip aplikasi yang sedang diuji, atas proyek seed yang dibaca dari API server uji, dengan capabilities
// video tiruan yang sama dengan tes Node (test/fake-topview.mjs). Yang tidak tercakup: refreshProjection, readNodes, dan
// perkiraan biaya di server (dicakup test/klip-tag-wajah-api-vinka.test.mjs melawan MCP tiruan). Ditulis Vinka.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { nitemovie } from './nitemovie.ts';

type Json = Record<string, any>;

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(process.env.NITEMOVIE_APP_DIR || path.join(here, '..', '..'));

let engine: Promise<{ planClip: (input: Json) => Json; caps: Json }> | null = null;
function loadEngine() {
  // topview.mjs membaca config.mjs saat dimuat; folder data diarahkan ke .tmp e2e supaya tidak pernah menyentuh data Ay.
  process.env.STORYBOARD_DATA_DIR ??= path.join(here, '..', '.tmp', 'vinka-ktw-engine');
  const load = (file: string) => import(pathToFileURL(path.join(appDir, file)).href);
  engine ??= Promise.all([load('server/clip-plan.mjs'), load('server/topview.mjs'), load('test/fake-topview.mjs')]).then(([clipPlan, topview, fake]) => ({
    planClip: clipPlan.planClip,
    caps: topview.normalizeVideoCapabilities({ capabilityVersion: `sha256:${'e'.repeat(64)}`, capabilities: structuredClone(fake.VIDEO_MODELS) }),
  }));
  return engine;
}

export interface FakeVideoOptions {
  /** Mengubah proyek yang dilihat browser dan pratinjau (mis. sakelar kunci wajah), tanpa menulis ke server. */
  override?: (project: Json) => Json;
}

/** Rencana pratinjau dari planClip aplikasi; shortCode frame `img_<n>` urut gambar panel bernode. */
export async function planPreview(baseUrl: string, projectId: string, clipIds: string[], { override = (p) => p }: FakeVideoOptions = {}) {
  const { planClip, caps } = await loadEngine();
  const project = override(await nitemovie(baseUrl).project(projectId));
  const nodes = new Map<string, Json>();
  for (const image of project.scenes.flatMap((scene: Json) => scene.panels).flatMap((panel: Json) => panel.images)) {
    if (image.nodeId) nodes.set(image.nodeId, { nodeId: image.nodeId, shortCode: `img_${nodes.size + 1}`, durationMs: null });
  }
  const items = clipIds.map((id) => {
    const scene = project.scenes.find((item: Json) => item.clips.some((clip: Json) => clip.id === id));
    const clip = scene.clips.find((item: Json) => item.id === id);
    const plan = planClip({ project, scene, clip, capabilities: caps, nodes });
    return { ...plan, estimate: plan.problems.length ? null : 1.5, postpaid: false };
  });
  const ready = items.filter((item) => !item.problems.length);
  return {
    previewId: 'pv_e2e_vinka',
    capabilityVersion: caps.capabilityVersion,
    items,
    readyCount: ready.length,
    total: ready.length * 1.5,
    balance: 10,
    canvasName: project.settings.canvasName,
  };
}

/** Browser ini melihat Topview tersambung dengan daftar model video tiruan; /video/preview dijawab planPreview. */
export async function fakeVideoTopview(browser: any, baseUrl: string, projectId: string, options: FakeVideoOptions = {}) {
  const { caps } = await loadEngine();
  const override = options.override || ((p: Json) => p);
  await browser.route(`${baseUrl}/api/topview/status`, (route: any) => route.fulfill({ json: { connected: true, credit: 10 } }));
  await browser.route(`${baseUrl}/api/projects/${projectId}/models*`, (route: any) => route.fulfill({ json: { models: [] } }));
  await browser.route(`${baseUrl}/api/projects/${projectId}/video-models*`, (route: any) => route.fulfill({ json: caps }));
  await browser.route(`${baseUrl}/api/projects/${projectId}/audio-nodes*`, (route: any) => route.fulfill({ json: { canvasId: 'x', nodes: [] } }));
  await browser.route(`${baseUrl}/api/projects/${projectId}/video/preview`, async (route: any) => {
    const { clipIds } = JSON.parse(route.request.postData || '{}');
    // Server mengirim lewat JSON.stringify, yang membuang isian undefined (mis. durationMs frame); tiru sama persis.
    await route.fulfill({ json: JSON.parse(JSON.stringify(await planPreview(baseUrl, projectId, clipIds, { override }))) });
  });
  if (options.override) {
    await browser.route(`${baseUrl}/api/projects/${projectId}`, async (route: any) => {
      if (route.request.method !== 'GET') return route.continue();
      await route.fulfill({ json: override(await (await route.fetch()).json()) });
    });
  }
}

/** Teks petunjuk di bawah "Prompt gerak", spasi dirapikan. */
export const motionHint = (browser: any) =>
  browser.evaluate(() => {
    const field = [...document.querySelectorAll('.field')].find((node) => node.querySelector('label')?.textContent?.trim() === 'Prompt gerak');
    return (field?.querySelector('span.field-hint:not(.numeric)')?.textContent || '').replace(/\s+/g, ' ').trim();
  });

/** Isi "Lihat prompt yang dikirim" di dialog Generate klip. */
export const sentPrompts = (browser: any) =>
  browser.evaluate(() => [...document.querySelectorAll('dialog[open] pre.plan-prompt')].map((node) => node.textContent || ''));
