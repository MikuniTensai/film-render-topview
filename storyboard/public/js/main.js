import { html, render, useEffect } from '/vendor/preact-htm.js';
import {
  PROJECTS_HREF,
  closeProject,
  connectEvents,
  getState,
  loadModels,
  loadProjects,
  notify,
  openProject,
  refreshTopview,
  saveBeforeClose,
  sendSavesNow,
  setState,
  useStore,
} from './store.js';
import { ProjectsView } from './projects-view.js';
import { SceneView } from './scene-view.js';
import { GalleryView } from './gallery-view.js';
import { SettingsView } from './settings-view.js';
import { LogView } from './log-view.js';
import { AssetTree, AssetView } from './aset-view.js';
import { MusikTree, MusikView } from './musik-view.js';
import { DialogHost } from './dialogs.js';
import { APP_NAME, Notices, PlainTopbar, ProjectShell } from './kerangka.js';

// `tree`: kolom kiri tab itu; tanpa isian kolom kiri adalah DAFTAR SCENE.
const TABS = {
  scene: { label: 'Scene', view: SceneView },
  galeri: { label: 'Galeri', view: GalleryView },
  aset: { label: 'Aset', view: AssetView, tree: AssetTree },
  musik: { label: 'Musik', view: MusikView, tree: MusikTree },
  pengaturan: { label: 'Pengaturan', view: SettingsView },
  log: { label: 'Log', view: LogView },
};

// Proyek MV membuka tab Musik paling depan; proyek lain menaruhnya sesudah Aset (mockup Musik v2, keputusan no. 33).
function tabsFor(project) {
  if (project.brief?.videoType !== 'mv') return TABS;
  const { musik, ...rest } = TABS;
  return { musik, ...rest };
}

// Alamat: "#/" menu proyek, "#/p/<id proyek>/<tab>[/<langkah>]" isi satu proyek; langkah hanya untuk tab Musik.
function parseHash() {
  const [path, query = ''] = window.location.hash.replace(/^#\/?/, '').split('?');
  const [head, projectId, tab, step] = path.split('/');
  const params = new URLSearchParams(query);
  if (head === 'p' && projectId) {
    return { route: { name: 'project', projectId, tab: TABS[tab] ? tab : 'scene', step: step || null }, params };
  }
  return { route: { name: 'projects', projectId: null, tab: null, step: null }, params };
}

// Server mengembalikan browser ke alamat asal ditambah ?topview=... setelah halaman izin Topview.
function handleOAuthResult(params) {
  const result = params.get('topview');
  if (!result) return;
  if (result === 'terhubung') {
    notify('info', 'Topview terhubung. Pilih canvas tujuan di Pengaturan, lalu mulai generate dari tab Scene.');
    refreshTopview().then(() => loadModels());
  } else {
    notify('error', `Topview belum terhubung: ${params.get('pesan') || 'otorisasi tidak selesai.'}`);
  }
  history.replaceState(null, '', window.location.hash.split('?')[0]);
}

function syncRoute() {
  const { route, params } = parseHash();
  const previous = getState().route;
  setState({ route });
  handleOAuthResult(params);
  if (route.name === 'projects') {
    if (getState().project) closeProject();
    loadProjects();
  } else if (getState().project?.id !== route.projectId) {
    openProject(route.projectId);
  }
  if (previous.name !== route.name || previous.projectId !== route.projectId || previous.tab !== route.tab || previous.step !== route.step) {
    window.scrollTo(0, 0);
  }
}

function ProjectsPage({ state }) {
  return html`
    <${PlainTopbar} label="Menu proyek" />
    <${Notices} state=${state} />
    <main class="main">
      <${ProjectsView} />
    </main>
  `;
}

function ProjectPage({ state }) {
  const { route } = state;
  // Saat pindah proyek, proyek lama masih di state sebentar. Jangan ditampilkan di alamat proyek lain.
  const project = state.project?.id === route.projectId ? state.project : null;

  if (state.loadError) {
    return html`
      <${PlainTopbar} />
      <main class="main">
        <div class="message message-error" role="alert">
          <p class="message-title">Proyek tidak bisa dibuka.</p>
          <p>${state.loadError}</p>
          <div class="button-row job-actions">
            <a class="button" href=${PROJECTS_HREF}>Kembali ke menu proyek</a>
          </div>
        </div>
      </main>
    `;
  }
  if (!project) {
    return html`
      <${PlainTopbar} />
      <main class="main">
        <section class="island"><p class="meta" role="status">Memuat proyek…</p></section>
      </main>
    `;
  }

  const View = TABS[route.tab].view;

  return html`
    <${ProjectShell} state=${state} project=${project} tabs=${tabsFor(project)}>
      <${View} key=${project.id} />
    <//>
  `;
}

function App() {
  const state = useStore();

  useEffect(() => {
    const title = state.route.name === 'project' && state.project ? `${state.project.title} · ${APP_NAME}` : APP_NAME;
    if (document.title !== title) document.title = title;
  });

  return html`
    ${state.route.name === 'projects' ? html`<${ProjectsPage} state=${state} />` : html`<${ProjectPage} state=${state} />`}
    <${DialogHost} />
  `;
}

const root = document.getElementById('app');
// Pesan "Memuat…" bawaan index.html dibuang dulu supaya tidak tertinggal di bawah aplikasi.
root.textContent = '';
render(html`<${App} />`, root);

window.addEventListener('hashchange', syncRoute);
// Ketikan yang belum lewat jeda simpan tidak hilang saat halaman dimuat ulang, ditutup, atau disembunyikan.
window.addEventListener('pagehide', sendSavesNow);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') sendSavesNow();
});
// Dipanggil jendela NiteMovie sebelum ditutup (src-tauri/src/main.rs).
window.saveBeforeClose = saveBeforeClose;
syncRoute();
refreshTopview().then(() => loadModels());
connectEvents();
