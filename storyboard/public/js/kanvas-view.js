// Rapikan canvas (KN5): blok di Pengaturan, bagian Canvas tujuan, dan dialog pratinjau, jalan, hasil.
// Mengikuti mockup/2026-11-26-kanvas v1 (SETUJU untuk dibangun). Keadaan disimpan di store bersama (`state.kanvas`),
// jadi Rapikan yang sedang berjalan tetap terlihat saat dialog ditutup atau tab berganti.
import { html, useEffect, useRef } from '/vendor/preact-htm.js';
import { api } from './api.js';
import { getCanvasLink, getState, notify, refreshTopview, setState, useStore } from './store.js';
import { Elapsed, formatCredit } from './ui.js';
import { Icon } from './icons.js';
import { archiveShape, mapSummary, planGroups, stepStates, tidyBusyReason, tidySteps, tidyStatusLine } from './kanvas.js';

const IDLE = { projectId: null, status: null, open: false, view: null, plan: null, banner: null, step: null, running: false, startedAt: null, result: null, error: null, failedStep: null, creditBefore: null, restoreFrom: null, restored: null };

const tidyBase = () => `/api/projects/${getState().project.id}/canvas-tidy`;
const current = () => (getState().kanvas?.projectId === getState().project?.id ? getState().kanvas : { ...IDLE, projectId: getState().project?.id });
const patch = (next) => setState({ kanvas: { ...current(), ...next } });
// Jawaban yang datang sesudah dialog ditutup atau diganti tidak boleh menimpa layar yang lebih baru.
let ticket = 0;

async function loadStatus() {
  try {
    patch({ status: await api.get(tidyBase()) });
  } catch {
    // Baris status hanya pelengkap; tombol Rapikan tetap bisa dipakai.
  }
}

/** Buka canvas di topview.ai. Jendela dibuka saat klik supaya tidak diblokir, alamatnya diisi setelah server menjawab. */
export async function openCanvasInTopview() {
  const tab = window.open('about:blank', '_blank');
  try {
    const { webLink } = await getCanvasLink();
    if (tab) {
      tab.opener = null;
      tab.location.href = webLink;
    } else {
      window.location.href = webLink;
    }
  } catch (err) {
    tab?.close();
    notify('error', err.message);
  }
}

async function openPreview(banner = null) {
  const mine = (ticket += 1);
  patch({ open: true, view: 'memuat', banner: null, error: null });
  try {
    const { plan } = await api.post(`${tidyBase()}/preview`);
    if (mine !== ticket) return;
    patch({ plan, view: plan.empty ? 'rapi' : 'pratinjau', banner });
  } catch (err) {
    if (mine !== ticket) return;
    if (err.status === 401) refreshTopview();
    patch({ view: 'galat', error: err.message });
  }
}

async function run(resume = false) {
  const { plan } = current();
  ticket += 1;
  patch({ view: 'berjalan', running: true, step: 'kartu', startedAt: new Date().toISOString(), error: null, banner: null, failedStep: null, creditBefore: getState().topview.credit });
  try {
    const answer = resume ? await api.post(`${tidyBase()}/resume`, { confirm: true }) : await api.post(tidyBase(), { confirm: true, planSha: plan.planSha });
    await refreshTopview();
    patch({ running: false, step: 'selesai', result: answer.result, view: current().open ? 'selesai' : null });
  } catch (err) {
    if (err.status === 409 && err.code === 'plan-changed') {
      patch({ running: false, plan: err.data.plan, view: 'pratinjau', banner: 'berubah' });
    } else if (err.status === 409) {
      patch({ running: false, plan: { ...plan, busy: err.message }, view: 'pratinjau' });
    } else {
      const status = await api.get(tidyBase()).catch(() => null);
      patch({ running: false, view: 'gagal', open: true, error: err.message, failedStep: status?.journal?.failedStep || current().step, status: status || current().status });
    }
  }
  loadStatus();
}

async function restore() {
  patch({ view: 'mengembalikan' });
  try {
    const restored = await api.post(`${tidyBase()}/restore`, { confirm: true });
    patch({ view: 'dikembalikan', restored });
  } catch (err) {
    patch({ view: current().restoreFrom || 'selesai', error: err.message });
  }
  loadStatus();
}

function close() {
  ticket += 1;
  const { running } = current();
  patch({ open: false, view: running ? 'berjalan' : null, banner: null });
  // Fokus kembali ke tombol yang membuka dialog, atau ke "Lihat proses" bila Rapikan masih berjalan.
  requestAnimationFrame(() => document.getElementById(running ? 'kanvas-lihat' : 'kanvas-rapikan')?.focus());
}

// ---------- Blok di Pengaturan ----------

export function KanvasTidy({ settings }) {
  const state = useStore();
  const k = current();
  const busy = tidyBusyReason(state.project);
  const line = tidyStatusLine({ status: k.status, running: k.running, busy });

  useEffect(() => {
    loadStatus();
  }, [state.project.id, settings.canvasId]);
  // Langkah yang berjalan datang lewat event SSE `canvas-tidy` (kontrak bagian 3).
  useEffect(() => {
    const event = state.canvasTidyEvent;
    if (event && current().running && event.step !== 'selesai') patch({ step: event.step });
  }, [state.canvasTidyEvent]);
  // Penanda KN6 dihitung ulang saat proyek berubah (urutan scene, gambar aktif).
  useEffect(() => {
    if (!k.running) loadStatus();
  }, [state.project.updatedAt]);

  const steps = tidySteps(k.plan);
  const at = steps.findIndex((step) => step.key === k.step);
  return html`
    <div class="kanvas-tidy">
      ${line.kind === 'run'
        ? html`
            <div class="run" role="status">
              <div class="run-line">
                <span class="run-title">Merapikan canvas</span>
                <span class="meta numeric">langkah ${Math.max(1, at + 1)} dari ${steps.length}</span>
              </div>
              <div class="progress-line"></div>
              <div class="button-row">
                <button type="button" class="button" id="kanvas-lihat" onClick=${() => patch({ open: true, view: 'berjalan' })}>Lihat proses</button>
              </div>
            </div>
          `
        : line.kind === 'drift' || line.kind === 'failed'
          ? html`
              <div class=${line.kind === 'failed' ? 'message message-error' : 'message'} role="status">
                <p class="message-title">${line.title}</p>
                <p>${line.text}</p>
              </div>
            `
          : html`<p class="meta" id=${line.kind === 'busy' ? 'kanvas-tunggu' : undefined}>${line.text}</p>`}
      <div class="button-row">
        <button
          type="button"
          class="button"
          id="kanvas-rapikan"
          disabled=${Boolean(busy) || k.running}
          aria-describedby=${busy ? 'kanvas-tunggu' : undefined}
          onClick=${() => (k.status?.journal?.status === 'failed' ? patch({ open: true, view: 'gagal', failedStep: k.status.journal.failedStep, error: k.status.journal.error }) : openPreview())}
        >
          Rapikan canvas
        </button>
        <button type="button" class="button" onClick=${openCanvasInTopview}>Buka canvas di Topview</button>
      </div>
      ${k.open ? html`<${KanvasDialog} k=${k} canvasName=${settings.canvasName || 'proyek'} />` : null}
    </div>
  `;
}

// ---------- Dialog ----------

function TidyDialog({ title, sub, onClose, children, footer, focusKey }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    return () => dialog.open && dialog.close();
  }, []);
  // Tiap ganti keadaan fokus pindah ke tombol yang paling mungkin dipakai berikutnya, atau tetap di Tutup.
  useEffect(() => {
    const target = focusKey && ref.current.querySelector(`[data-focus="${focusKey}"]`);
    if (target) target.focus();
    ref.current.querySelector('.dialog-body').scrollTop = 0;
  }, [title, focusKey]);
  return html`
    <dialog
      ref=${ref}
      class="dialog dialog-wide"
      aria-labelledby="kanvas-dlg-title"
      aria-describedby=${sub ? 'kanvas-dlg-sub' : undefined}
      onClick=${(event) => event.target === ref.current && onClose()}
      onCancel=${(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div class="dialog-head">
        <div>
          <h2 id="kanvas-dlg-title" class="section-title">${title}</h2>
          ${sub ? html`<p id="kanvas-dlg-sub" class="meta">${sub}</p>` : null}
        </div>
        <button type="button" class="button button-quiet" onClick=${onClose}>Tutup</button>
      </div>
      <div class="dialog-body">${children}</div>
      ${footer ? html`<div class="dialog-foot">${footer}</div>` : null}
    </dialog>
  `;
}

const Node = ({ cls }) => html`<span class=${`kv-n ${cls}`}></span>`;

function LayoutMap({ plan, after = false }) {
  const shape = { kartu: 'kv-kartu', wajah: 'kv-wajah', gambar: 'kv-gambar' };
  const archive = plan.archive;
  return html`
    <figure class="kv-map">
      <figcaption class="label-caps">${after ? 'Susunan canvas sekarang' : 'Susunan sesudah dirapikan'}</figcaption>
      <div class="kv-board" role="img" aria-label=${mapSummary(plan, { after })}>
        ${plan.assetRows.length
          ? html`
              <div class="kv-band">
                <div class="kv-row"><span class="kv-tag kv-tag-strong">Aset</span><span class="meta">Satu baris per karakter</span></div>
                ${plan.assetRows.map(
                  (row) => html`
                    <div class="kv-row" key=${row.assetId}>
                      <span class="kv-tag">${row.title}</span>
                      <span class="kv-nodes">${row.items.map((item) => html`<${Node} cls=${`${shape[item.shape]}${item.fresh ? ' kv-baru' : ''}`} />`)}</span>
                    </div>
                  `,
                )}
              </div>
            `
          : null}
        <div class="kv-band">
          ${plan.rows.map(
            (row) => html`
              <div class="kv-row" key=${row.sceneId}>
                <span class="kv-tag kv-tag-strong">${row.title}</span>
                <span class="kv-nodes">
                  ${row.items.length
                    ? row.items.map((item) => html`<${Node} cls=${item.startsWith('upload:') ? 'kv-gambar kv-baru' : 'kv-gambar'} />`)
                    : html`<span class="meta">belum bergambar</span>`}
                </span>
              </div>
            `,
          )}
          <p class="meta kv-gap">Cadangan 3 baris kosong untuk scene baru</p>
        </div>
        ${archive.length
          ? html`
              <div class="kv-band">
                <div class="kv-row"><span class="kv-tag kv-tag-strong">Arsip NiteMovie</span><span class="meta numeric">${archive.length} node</span></div>
                <div class="kv-arsip-grid">
                  <span class="kv-nodes kv-grid">${archive.map((item) => html`<${Node} cls=${`${shape[archiveShape(item.reason)] || ''} kv-arsip`} />`)}</span>
                </div>
              </div>
            `
          : null}
      </div>
      <ul class="kv-legend">
        <li><${Node} cls="kv-kartu" /><span>kartu, gambar, atau wajah yang dipakai</span></li>
        <li><${Node} cls="kv-gambar kv-baru" /><span>baru di canvas: diunggah, atau kartunya diperbarui</span></li>
        ${archive.length ? html`<li><${Node} cls="kv-arsip" /><span>tidak dipakai, dipindah ke arsip</span></li>` : null}
      </ul>
    </figure>
  `;
}

function Groups({ plan }) {
  return html`
    <div class="kv-groups">
      ${planGroups(plan).map(
        (group) => html`
          <details class=${group.n ? 'kv-group' : 'kv-group kv-group-zero'} open=${group.open} key=${group.key}>
            <summary>
              <${Icon} name="caret-right" />
              <span class="kv-group-name">${group.name}</span>
              <span class="kv-count">${group.n}</span>
            </summary>
            <ul>
              ${group.items.length
                ? group.items.map(([title, note]) => html`<li>${title}${note ? html`<span class="meta">${note}</span>` : null}</li>`)
                : html`<li class="meta">Tidak ada.</li>`}
            </ul>
          </details>
        `,
      )}
    </div>
  `;
}

const PromiseNote = () => html`
  <div class="kv-promise">
    <strong>Tidak ada yang dihapus. Tanpa kredit Topview.</strong>
    <p class="meta">Node NiteMovie hanya dipindah. Yang ditambahkan ke canvas: gambar yang diunggah dan label. Bisa dikembalikan lewat Kembalikan posisi.</p>
  </div>
`;

function Steps({ plan, step, failed }) {
  const steps = stepStates(tidySteps(plan), failed ? { failed } : { current: step });
  return html`
    <ol class="kv-steps">
      ${steps.map(
        (item, index) => html`
          <li class=${`kv-step is-${item.state}`} key=${item.key}>
            <span class="kv-step-no">${index + 1}</span>
            <span class="kv-step-name">${item.name}${item.count !== null ? html` <span class="numeric">(${item.count})</span>` : null}</span>
            <span class="kv-step-state">${item.word}</span>
            ${item.state === 'run' ? html`<div class="progress-line"></div>` : null}
          </li>
        `,
      )}
    </ol>
  `;
}

function KanvasDialog({ k, canvasName }) {
  const state = useStore();
  const { plan } = k;
  const canvas = `Canvas ${canvasName}`;
  const openButton = html`<button type="button" class="button" data-focus="buka" onClick=${openCanvasInTopview}>Buka canvas di Topview</button>`;
  const restoreLink = html`<button type="button" class="button button-quiet" data-focus="kembalikan" onClick=${() => patch({ view: 'kembalikan', restoreFrom: k.view })}>Kembalikan posisi</button>`;
  const created = k.status?.journal?.created;
  const keptText = created
    ? `${created.uploads.length} gambar yang diunggah, ${created.labels.length} label, dan ${created.cards.length} kartu yang diperbarui`
    : 'gambar yang diunggah, label, dan kartu yang diperbarui';
  const steps = tidySteps(plan);
  const stepName = (key) => steps.find((step) => step.key === key)?.name || key;
  const stepNo = (key) => steps.findIndex((step) => step.key === key) + 1;

  const views = {
    memuat: () => ({
      title: 'Rapikan canvas',
      body: html`
        <div class="run" role="status">
          <div class="run-line"><span class="run-title">Membaca canvas ${canvasName} di Topview…</span></div>
          <div class="progress-line"></div>
          <p class="meta">Hanya membaca. Belum ada yang diubah di canvas.</p>
        </div>
      `,
      footer: html`<button type="button" class="button" data-focus="batal" onClick=${close}>Batal</button>`,
      focus: 'batal',
    }),
    galat: () => ({
      title: 'Rapikan canvas',
      sub: canvas,
      body: html`
        <div class="message message-error" role="alert">
          <p class="message-title">Canvas tidak terbaca</p>
          <p>${k.error} Belum ada yang diubah di canvas.</p>
        </div>
      `,
      footer: html`
        <button type="button" class="button button-quiet" onClick=${close}>Tutup</button>
        <button type="button" class="button" data-focus="ulang" onClick=${() => openPreview()}>Coba lagi</button>
      `,
      focus: 'ulang',
    }),
    pratinjau: () => {
      const moved = plan.counts.moves;
      return {
        title: 'Rapikan canvas',
        sub: `${canvas} · pratinjau, belum ada yang diubah`,
        body: html`
          ${k.banner === 'berubah'
            ? html`
                <div class="message" role="alert">
                  <p class="message-title">Canvas atau proyek berubah sejak pratinjau dibuat</p>
                  <p>Belum ada yang dijalankan. Rencana dihitung ulang dari isi canvas dan proyek sekarang. Periksa pratinjau baru ini, lalu tekan Rapikan sekarang lagi.</p>
                </div>
              `
            : null}
          <${PromiseNote} />
          ${plan.busy
            ? html`<p class="message" role="status" id="kanvas-dlg-tunggu">Rapikan menunggu pekerjaan yang sedang berjalan selesai: ${plan.busy}</p>`
            : null}
          ${plan.unknown.count
            ? html`
                <div class="message" role="status">
                  <p class="message-title"><${Icon} name="warning" /> ${plan.unknown.count} node tidak dikenal NiteMovie</p>
                  <p>
                    ${plan.unknown.inside.length
                      ? `${plan.unknown.inside.length} di antaranya berada di area scene atau aset. Node itu tidak dipindah, jadi area di sekitarnya tetap terlihat tidak rapi.`
                      : 'Semuanya di luar area scene dan aset. Node itu tidak dipindah.'}
                    Rinciannya di golongan paling bawah.
                  </p>
                </div>
              `
            : null}
          <div class="kv-layout">
            <${LayoutMap} plan=${plan} />
            <div class="kv-map">
              <p class="label-caps">Yang akan dikerjakan</p>
              <${Groups} plan=${plan} />
            </div>
          </div>
          ${plan.notes.length ? html`<p class="meta">${plan.notes.join(' ')}</p>` : null}
        `,
        footer: html`
          <p class="meta kv-foot-note">${moved ? `${moved} node dipindah.` : 'Tidak ada node yang dipindah.'} Sekitar 1 sampai 2 menit.</p>
          <button type="button" class="button button-quiet" onClick=${close}>Batal</button>
          <button
            type="button"
            class="button"
            data-focus="jalan"
            disabled=${Boolean(plan.busy) || Boolean(tidyBusyReason(state.project))}
            aria-describedby=${plan.busy ? 'kanvas-dlg-tunggu' : undefined}
            onClick=${() => run(false)}
          >
            Rapikan sekarang
          </button>
        `,
        focus: k.banner ? 'jalan' : null,
      };
    },
    rapi: () => ({
      title: 'Rapikan canvas',
      sub: canvas,
      body: html`
        <div class="message" role="status">
          <p class="message-title">Canvas sudah sesuai proyek</p>
          <p>Tidak ada node yang perlu dipindah, diunggah, atau diperbarui. Node di area arsip tetap di sana.</p>
        </div>
        ${plan.unknown.count ? html`<p class="meta">${plan.unknown.count} node tidak dikenal NiteMovie dibiarkan di tempatnya.</p>` : null}
      `,
      footer: html`<button type="button" class="button button-quiet" onClick=${close}>Tutup</button>${openButton}`,
    }),
    berjalan: () => ({
      title: 'Merapikan canvas',
      sub: html`${canvas} · berjalan <${Elapsed} since=${k.startedAt} />`,
      body: html`
        <p class="prose">Jangan ubah canvas di topview.ai sampai selesai. Dialog ini boleh ditutup; Rapikan tetap berjalan dan statusnya terlihat di Pengaturan.</p>
        <div role="status"><${Steps} plan=${plan} step=${k.step} /></div>
        <p class="meta">Tiap langkah dicatat di jurnal. Bila berhenti di tengah, tidak ada yang hilang.</p>
      `,
      footer: html`<button type="button" class="button button-quiet" data-focus="tutup-jalan" onClick=${close}>Tutup, tetap berjalan</button>`,
      focus: 'tutup-jalan',
    }),
    gagal: () => ({
      title: 'Rapikan berhenti',
      sub: canvas,
      body: html`
        <div class="message message-error" role="alert">
          <p class="message-title">Berhenti di langkah ${stepNo(k.failedStep) || '?'}: ${stepName(k.failedStep)}</p>
          <p>Pesan: ${k.error || 'tidak ada pesan'}. Tidak ada yang hilang. Sebagian node mungkin sudah di tempat baru, sisanya masih di posisi lama.</p>
        </div>
        <${Steps} plan=${plan} failed=${k.failedStep} />
        <p class="prose">Lanjutkan membaca canvas lagi dan hanya mengerjakan sisanya. Kembalikan posisi memindah semua node yang sudah dipindah ke posisi sebelum dirapikan.</p>
      `,
      footer: html`
        ${k.status?.journal?.canRestore ? restoreLink : null}
        <button type="button" class="button" data-focus="lanjut" onClick=${() => run(true)}>Lanjutkan</button>
      `,
      focus: 'lanjut',
    }),
    selesai: () => {
      const result = k.result || {};
      const rows = [
        ['Dipindah', result.moved],
        ['Diunggah', result.uploaded],
        ['Kartu diperbarui', result.cardsUpdated],
        ['Label dibuat', result.labelsCreated],
        ['Label diperbarui', result.labelsUpdated],
        ['Di area arsip', result.archived],
      ].filter(([, value]) => value);
      const left = plan ? [...plan.skipped.map((item) => item.title || item.reason), ...plan.notMounted.map((item) => `Aset ${item.title} belum pernah dipasang`)] : [];
      return {
        title: 'Canvas dirapikan',
        sub: `${canvas} · selesai dalam ${result.seconds ?? 0} detik`,
        body: html`
          <div class="message" role="status">
            <p class="message-title">Selesai. Tidak ada node yang dihapus.</p>
            <p>Saldo sebelum ${formatCredit(k.creditBefore)} kredit, sesudah ${formatCredit(state.topview.credit)} kredit.</p>
            ${result.leftover ? html`<p>Masih ada yang belum sesuai rencana. Buka Rapikan canvas lagi untuk melihat sisanya.</p>` : null}
          </div>
          <div class="kv-layout">
            ${plan ? html`<${LayoutMap} plan=${plan} after />` : null}
            <div class="kv-map">
              <p class="label-caps">Yang dikerjakan</p>
              <div class="totals">${rows.map(([name, value]) => html`<div class="totals-row" key=${name}><span>${name}</span><strong>${value}</strong></div>`)}</div>
              ${left.length ? html`<p class="meta">Belum dikerjakan: ${left.join('; ')}.</p>` : null}
            </div>
          </div>
        `,
        footer: html`${restoreLink}${openButton}`,
      };
    },
    kembalikan: () => ({
      title: 'Kembalikan posisi?',
      sub: canvas,
      body: html`
        <p class="prose">
          Node NiteMovie yang dipindah Rapikan terakhir dikembalikan ke posisi sebelum dirapikan, sesuai catatan jurnal. Yang
          sudah dibuat tetap ada di canvas: ${keptText}. Tidak ada yang dihapus.
        </p>
        ${k.error ? html`<p class="message message-error" role="alert">${k.error}</p>` : null}
      `,
      footer: html`
        <button type="button" class="button button-quiet" data-focus="batal-kembali" onClick=${() => patch({ view: k.restoreFrom || 'selesai', error: null })}>Batal</button>
        <button type="button" class="button" onClick=${restore}>Kembalikan posisi</button>
      `,
      focus: 'batal-kembali',
    }),
    mengembalikan: () => ({
      title: 'Kembalikan posisi',
      sub: canvas,
      body: html`<div class="run" role="status"><div class="run-line"><span class="run-title">Memindah node ke posisi sebelum dirapikan…</span></div><div class="progress-line"></div></div>`,
      footer: null,
    }),
    dikembalikan: () => ({
      title: 'Posisi dikembalikan',
      sub: canvas,
      body: html`
        <div class="message" role="status">
          <p class="message-title">${k.restored?.restored ?? 0} node kembali ke posisi sebelum dirapikan.</p>
          <p>
            Tetap ada di canvas:
            ${k.restored
              ? `${k.restored.kept.uploads.length} gambar yang diunggah, ${k.restored.kept.labels.length} label, dan ${k.restored.kept.cards.length} kartu yang diperbarui`
              : keptText}.
            Hapus manual di topview.ai bila tidak dibutuhkan.
          </p>
          ${k.restored?.missing?.length ? html`<p>${k.restored.missing.length} node sudah tidak ada di canvas, jadi tidak dipindah.</p>` : null}
        </div>
      `,
      footer: html`<button type="button" class="button button-quiet" onClick=${close}>Tutup</button>${openButton}`,
    }),
  };

  const view = (views[k.view] || views.memuat)();
  return html`
    <${TidyDialog} title=${view.title} sub=${view.sub} onClose=${close} footer=${view.footer} focusKey=${view.focus}>
      ${view.body}
    <//>
  `;
}
