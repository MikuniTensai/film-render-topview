// Kerangka bersama (SPEK 2.1): topbar, pesan global, DAFTAR SCENE, dan zona isi.
import { html } from '/vendor/preact-htm.js';
import { PROJECTS_HREF, allImages, clearNotice, projectHref } from './store.js';
import { formatCredit } from './ui.js';
import { Icon } from './icons.js';
import { SceneList } from './komponen.js';
import { AntreanDock } from './antrean-view.js';

export const APP_NAME = 'Papan Storyboard';

// Layar yang diberi tempat kolom kanan dan rel di 1240px ke atas.
const SIDE_TABS = ['scene', 'galeri', 'aset', 'musik'];

function TopviewStatus({ topview }) {
  if (topview.checking) return html`<span class="meta" role="status">Memeriksa Topview…</span>`;
  if (!topview.connected) {
    return html`<a class="balance" href=${projectHref('pengaturan')}>Topview belum terhubung</a>`;
  }
  return html`<a class="balance numeric" href=${projectHref('pengaturan')}>${`Saldo Topview: ${formatCredit(topview.credit)} kredit`}</a>`;
}

const SAVE_TEXT = { saved: 'Semua perubahan tersimpan', saving: 'Menyimpan…', error: 'Ada perubahan yang gagal disimpan' };

/** Pesan global: satu baris penuh di bawah topbar, di atas kolom. */
export function Notices({ state }) {
  if (state.live && !state.notice) return null;
  return html`
    <div class="notices">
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
              ${state.notice.action
                ? html`<button
                    type="button"
                    class="button"
                    onClick=${() => {
                      const { run } = state.notice.action;
                      clearNotice();
                      run();
                    }}
                  >
                    ${state.notice.action.label}
                  </button>`
                : null}
              <button type="button" class="button" onClick=${clearNotice}>Tutup pesan</button>
            </div>
          `
        : null}
    </div>
  `;
}

/** Topbar tanpa proyek: menu proyek, memuat, dan proyek gagal dibuka. */
export function PlainTopbar({ label }) {
  return html`
    <header class="topbar topbar-menu">
      <div class="brand">
        <span class="brand-title">${APP_NAME}</span>
        ${label ? html`<span class="slate">${label}</span>` : null}
      </div>
    </header>
  `;
}

function ProjectTopbar({ state, project, tabs }) {
  const title = project.title || 'Tanpa judul';
  const counts = { scene: project.scenes.length, galeri: allImages().length, aset: (project.assets || []).length };
  return html`
    <header class="topbar">
      <a class="chip" href=${PROJECTS_HREF} aria-label=${`${title}, Ganti proyek`} title="Ganti proyek">
        <span class="chip-title">${title}</span>
        <${Icon} name="arrows-left-right" />
      </a>
      <span class="topbar-sep" aria-hidden="true"></span>
      <nav class="tabs tabs-6" aria-label="Bagian proyek">
        ${Object.entries(tabs).map(
          ([key, item]) => html`
            <a key=${key} class="tab" href=${projectHref(key)} aria-current=${state.route.tab === key ? 'page' : null}>
              ${item.label}
              ${key in counts ? html`<span class="nav-count">${counts[key]}</span>` : null}
            </a>
          `,
        )}
      </nav>
      <div class="topbar-end">
        <span
          class=${state.saveStatus === 'error' ? 'save-status status-error' : 'save-status'}
          data-state=${state.saveStatus}
          role="status"
        >
          ${SAVE_TEXT[state.saveStatus]}
        </span>
        <${TopviewStatus} topview=${state.topview} />
      </div>
    </header>
  `;
}

/** Satu proyek terbuka: topbar, pesan, lalu DAFTAR SCENE di kiri dan isi tab di zona tengah. */
export function ProjectShell({ state, project, tabs, children }) {
  const tab = state.route.tab;
  const Tree = tabs[tab].tree || SceneList;
  return html`
    <div class="app-frame">
      <${ProjectTopbar} state=${state} project=${project} tabs=${tabs} />
      <${Notices} state=${state} />
      <main class=${SIDE_TABS.includes(tab) ? `shell shell-${tab} shell-sisi` : `shell shell-${tab}`}>
        <${Tree} />
        ${children}
      </main>
      <${AntreanDock} />
    </div>
  `;
}
