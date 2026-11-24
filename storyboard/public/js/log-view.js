import { html } from '/vendor/preact-htm.js';
import { useStore } from './store.js';
import { formatClock } from './ui.js';

const LEVEL = { info: 'Info', warn: 'Peringatan', error: 'Galat' };

export function LogView() {
  const { log } = useStore();
  const entries = log.slice().reverse();

  return html`
    <div class="view">
      <div class="view-head">
        <div>
          <h1 class="page-title">Log</h1>
          <p class="meta">Catatan kerja sejak server dinyalakan, terbaru di atas. Arsip lengkap ada di data/log.jsonl.</p>
        </div>
      </div>
      ${entries.length
        ? html`
            <ol class="log">
              ${entries.map(
                (entry) => html`
                  <li class="log-entry" key=${entry.id}>
                    <time class="slate numeric" datetime=${entry.time}>${formatClock(entry.time)}</time>
                    <span class=${entry.level === 'error' ? 'log-level-error' : 'meta'}>${LEVEL[entry.level] || entry.level}</span>
                    <span>${entry.message}</span>
                  </li>
                `,
              )}
            </ol>
          `
        : html`
            <div class="empty">
              <p class="prose">
                Belum ada catatan. Login Topview, pengiriman gambar, dan kegagalan akan tercatat di sini.
              </p>
            </div>
          `}
    </div>
  `;
}
