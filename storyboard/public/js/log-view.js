import { html } from '/vendor/preact-htm.js';
import { projectHref, useStore } from './store.js';
import { formatClock } from './ui.js';
import { Icon } from './icons.js';

// Tingkat log: teks dan ikon (SPEK 1.6), supaya Galat tidak dibedakan dari warna saja.
const LEVEL = {
  info: { label: 'Info', icon: 'info' },
  warn: { label: 'Peringatan', icon: 'warning' },
  error: { label: 'Galat', icon: 'x-circle' },
};

const EMPTY_TEXT = 'Belum ada catatan. Login Topview, pengiriman gambar, dan kegagalan akan tercatat di sini.';

/** Pulau LOG kecil di kolom kanan Scene dan Galeri (C4): 3 entri terbaru, tidak tampil di bawah 860px. */
export function LogMini() {
  const { log } = useStore();
  const entries = log.slice(-3).reverse();
  return html`
    <section class="island log-island" aria-labelledby="log-mini-judul">
      <div class="island-head">
        <h2 id="log-mini-judul" class="label-caps">Log</h2>
        <a class="text-link" href=${projectHref('log')}>Buka tab Log</a>
      </div>
      ${entries.length
        ? html`
            <ol class="log-mini">
              ${entries.map((entry) => {
                const level = LEVEL[entry.level];
                return html`
                  <li key=${entry.id} class=${`log-mini-row log-mini-${entry.level}`}>
                    <${Icon} name=${level ? level.icon : 'info'} />
                    <span class="visually-hidden">${level ? level.label : entry.level}: </span>
                    <span class="log-mini-text" title=${entry.message}>${entry.message}</span>
                  </li>
                `;
              })}
            </ol>
          `
        : html`<p class="meta">${EMPTY_TEXT}</p>`}
    </section>
  `;
}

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
              <p class="prose">${EMPTY_TEXT}</p>
            </div>
          `}
    </section>
  `;
}
