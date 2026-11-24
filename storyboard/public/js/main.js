import { html, render, useEffect } from '/vendor/preact-htm.js';
import {
  PROJECTS_HREF,
  allImages,
  clearNotice,
  closeProject,
  connectEvents,
  getState,
  loadModels,
  loadProjects,
  notify,
  openProject,
  projectHref,
  refreshTopview,
  setState,
  useStore,
} from './store.js';
import { formatCredit } from './ui.js';
import { ProjectsView } from './projects-view.js';
import { SceneView } from './scene-view.js';
import { GalleryView } from './gallery-view.js';
import { SettingsView } from './settings-view.js';
import { LogView } from './log-view.js';
import { DialogHost } from './dialogs.js';

const APP_NAME = 'Papan Storyboard';

const TABS = {
  scene: { label: 'Scene', view: SceneView },
  galeri: { label: 'Galeri', view: GalleryView },
  pengaturan: { label: 'Pengaturan', view: SettingsView },
  log: { label: 'Log', view: LogView },
};

// Alamat: "#/" menu proyek, "#/p/<id proyek>/<tab>" isi satu proyek.
function parseHash() {
  const [path, query = ''] = window.location.hash.replace(/^#\/?/, '').split('?');
  const [head, projectId, tab] = path.split('/');
  const params = new URLSearchParams(query);
  if (head === 'p' && projectId) {
    return { route: { name: 'project', projectId, tab: TABS[tab] ? tab : 'scene' }, params };
  }
  return { route: { name: 'projects', projectId: null, tab: null }, params };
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
  if (previous.name !== route.name || previous.projectId !== route.projectId || previous.tab !== route.tab) {
    window.scrollTo(0, 0);
  }
}

function TopviewStatus({ topview }) {
  if (topview.checking) return html`<span class="meta" role="status">Memeriksa Topview…</span>`;
  if (!topview.connected) {
    return html`<a class="status-link" href=${projectHref('pengaturan')}>Topview belum terhubung</a>`;
  }
  return html`<a class="status-link numeric" href=${projectHref('pengaturan')}>${`Saldo Topview: ${formatCredit(topview.credit)} kredit`}</a>`;
}

const SAVE_TEXT = { saved: 'Semua perubahan tersimpan', saving: 'Menyimpan…', error: 'Ada perubahan yang gagal disimpan' };

function Notices({ state }) {
  return html`
    ${state.live
      ? null
      : html`
          <p class="message message-error" role="alert">
            Sambungan ke server storyboard terputus. Status gambar tidak diperbarui sampai server berjalan lagi
            ("npm start" di folder storyboard).
          </p>
        `}
    ${state.notice
      ? html`
          <div
            class=${state.notice.kind === 'error' ? 'message message-error notice' : 'message notice'}
            role=${state.notice.kind === 'error' ? 'alert' : 'status'}
          >
            <span>${state.notice.text}</span>
            <button type="button" class="button" onClick=${clearNotice}>Tutup pesan</button>
          </div>
        `
      : null}
  `;
}

function ProjectsPage({ state }) {
  return html`
    <header class="topbar">
      <div class="brand">
        <span class="brand-title">${APP_NAME}</span>
        <span class="slate">Menu proyek</span>
      </div>
    </header>
    <main class="main">
      <${Notices} state=${state} />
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
      <header class="topbar">
        <div class="brand">
          <span class="brand-title">${APP_NAME}</span>
        </div>
      </header>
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
  if (!project) return html`<p class="boot-message" role="status">Memuat proyek…</p>`;

  const View = TABS[route.tab].view;
  const counts = { scene: project.scenes.length, galeri: allImages().length };

  return html`
    <header class="topbar">
      <a class="brand brand-link" href=${PROJECTS_HREF}>
        <span class="brand-title">${project.title || 'Tanpa judul'}</span>
        <span class="slate brand-switch">Ganti proyek</span>
      </a>
      <nav class="nav" aria-label="Bagian proyek">
        ${Object.entries(TABS).map(
          ([key, item]) => html`
            <a key=${key} class="nav-link" href=${projectHref(key)} aria-current=${route.tab === key ? 'page' : null}>
              ${item.label}
              ${key in counts ? html`<span class="nav-count">${counts[key]}</span>` : null}
            </a>
          `,
        )}
      </nav>
      <div class="topbar-status">
        <span class="meta" role="status">${SAVE_TEXT[state.saveStatus]}</span>
        <${TopviewStatus} topview=${state.topview} />
      </div>
    </header>
    <main class="main">
      <${Notices} state=${state} />
      <${View} key=${project.id} />
    </main>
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
syncRoute();
refreshTopview().then(() => loadModels());
connectEvents();
