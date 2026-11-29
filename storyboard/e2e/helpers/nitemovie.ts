// Penyiapan data lewat API aplikasi, supaya tiap tes mulai di layar yang diujinya tanpa klik panjang.
// Semua alamat relatif ke app.baseUrl (server uji di 127.0.0.1:4417).

type Json = Record<string, any>;

export interface Panel {
  id: string;
  title: string;
  prompt: string;
  parentId?: string | null;
  images: {
    id: string;
    file: string;
    createdAt?: string;
    storyboard?: Json;
    composedOf?: Json;
    cropOf?: Json;
    variantOf?: Json;
    cinemaBars?: Json;
    unboxedFile?: string;
  }[];
  activeImageId: string | null;
  assetIds: string[];
  model: string | null;
}

export function nitemovie(baseUrl: string) {
  const call = async (method: string, path: string, body?: Json) => {
    const res = await fetch(`${baseUrl}/api${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${data.error}`);
    return data;
  };

  const api = {
    call,
    async newProject(title: string, settings: Json = {}) {
      const { projectId } = await call('POST', '/projects', { title, template: 'kosong', settings: { aspectRatio: '16:9', ...settings } });
      return projectId as string;
    },
    async newScene(projectId: string, fields: Json = {}) {
      const { sceneId } = await call('POST', `/projects/${projectId}/scenes`);
      if (Object.keys(fields).length) await call('PATCH', `/projects/${projectId}/scenes/${sceneId}`, fields);
      return sceneId as string;
    },
    async newPanel(projectId: string, sceneId: string, fields: Json = {}, parentId: string | null = null) {
      const { panelId } = await call('POST', `/projects/${projectId}/scenes/${sceneId}/panels`, parentId ? { parentId } : {});
      if (Object.keys(fields).length) await call('PATCH', `/projects/${projectId}/panels/${panelId}`, fields);
      return panelId as string;
    },
    async newAsset(projectId: string, fields: Json) {
      const { asset } = await call('POST', `/projects/${projectId}/assets`, fields);
      return asset.id as string;
    },
    project: (projectId: string) => call('GET', `/projects/${projectId}`),
    settings: (projectId: string, patch: Json) => call('PATCH', `/projects/${projectId}/settings`, patch),
    async asset(projectId: string, assetId: string) {
      const project = await api.project(projectId);
      return project.assets.find((item: Json) => item.id === assetId);
    },
    /** Rencana dialog Generate dari server (tidak mengirim apa pun). Panel Codex tidak butuh Topview. */
    preview: (projectId: string, panelIds: string[], extra: Json = {}) => call('POST', `/projects/${projectId}/generate/preview`, { panelIds, ...extra }),
    /** Status dan galat tanpa melempar, untuk tes batas rute. */
    async attempt(method: string, path: string, body?: Json) {
      const res = await fetch(`${baseUrl}/api${path}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => null);
      return { status: res.status, error: data?.error ?? null, data };
    },
    /** Berkas gambar panel lewat rute yang sama dengan layar (`/images/<proyek>/<berkas>`). */
    async imageFile(projectId: string, file: string) {
      const res = await fetch(`${baseUrl}/images/${projectId}/${file}`);
      return { status: res.status, bytes: res.ok ? Buffer.from(await res.arrayBuffer()) : null };
    },
    async projectIdByTitle(title: string) {
      const { projects } = await call('GET', '/projects');
      const found = projects.filter((item: Json) => item.title === title);
      if (found.length !== 1) throw new Error(`Proyek seed "${title}" ditemukan ${found.length} kali. Jalankan dengan server baru (tanpa NITEMOVIE_E2E_REUSE).`);
      return found[0].id as string;
    },
    async panelByTitle(projectId: string, title: string): Promise<Panel> {
      const project = await api.project(projectId);
      const panel = project.scenes.flatMap((scene: Json) => scene.panels).find((item: Panel) => item.title === title);
      if (!panel) throw new Error(`Panel "${title}" tidak ada di proyek ${projectId}.`);
      return panel;
    },
  };
  return api;
}

interface Routable {
  route(pattern: string, handler: (route: any) => Promise<void>): Promise<void>;
}

/**
 * Jawaban GET proyek di browser ini diberi job pada panel berjudul `panelTitle`, supaya layar melihat panel yang sedang
 * membuat gambar. Server uji tidak bisa menahan job sungguhan: tanpa Topview pemantauan langsung gagal, dan job Codex
 * ditandai gagal saat server mulai (resumeRunningJobs). Yang diuji hanya aturan layar atas `panel.job`.
 */
export async function injectPanelJob(browser: Routable, baseUrl: string, projectId: string, panelTitle: string, job: (panel: Json) => Json) {
  await browser.route(`${baseUrl}/api/projects/${projectId}`, async (route) => {
    const response = await route.fetch();
    const project = await response.json();
    for (const scene of project.scenes) {
      for (const panel of scene.panels) if (panel.title === panelTitle) panel.job = job(panel);
    }
    await route.fulfill({ json: project });
  });
}

/** Alamat hash satu tab proyek. */
export const projectPath = (projectId: string, tab = 'scene') => `/#/p/${projectId}/${tab}`;

/** Nama unik per run, supaya proyek buatan tes mudah dikenali di menu proyek. */
export const namaUnik = (label: string) => `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
