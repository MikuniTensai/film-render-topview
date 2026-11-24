import { html } from '/vendor/preact-htm.js';
import { useStore } from './store.js';
import { formatClock } from './ui.js';
import { Icon } from './icons.js';

// Tingkat log: teks dan ikon (SPEK 1.6), supaya Galat tidak dibedakan dari warna saja.
const LEVEL = {
  info: { label: 'Info', icon: 'info' },
  warn: { label: 'Peringatan', icon: 'warning' },
  error: { label: 'Galat', icon: 'x-circle' },
};

export function LogView() {
  const { log } = useStore();
  const entries = log.slice().reverse();

  return html`
    <section class="island" aria-labelledby="log-title">
      <h1 class="visually-hidden">Log</h1>
      <h2 id="log-title" class="label-caps">Log</h2>
      <p class="meta">Catatan kerja sejak server dinyalakan, terbaru di atas. Arsip lengkap ada di data/log.jsonl.</p>
      ${entries.length
        ? html`
            <div class="log-wrap">
              <ol class="log">
                ${entries.map((entry) => {
                  const level = LEVEL[entry.level];
                  return html`
                    <li class="log-entry" key=${entry.id}>
                      <time class="slate numeric" datetime=${entry.time}>${formatClock(entry.time)}</time>
                      <span class=${`log-level log-level-${entry.level}`}>
                        ${level ? html`<${Icon} name=${level.icon} />` : null}${level ? level.label : entry.level}
                      </span>
                      <span>${entry.message}</span>
                    </li>
                  `;
                })}
              </ol>
            </div>
          `
        : html`
            <div class="empty">
              <p class="prose">
                Belum ada catatan. Login Topview, pengiriman gambar, dan kegagalan akan tercatat di sini.
              </p>
            </div>
          `}
    </section>
  `;
}
