// Tombol dan pop up antrean generate di pojok kanan bawah semua layar proyek (docs/kontrak-antrean.md).
import { html, useEffect, useRef, useState } from '/vendor/preact-htm.js';
import {
  cancelJob,
  cancelQueued,
  cancelQueuedClip,
  cancelRedesign,
  openAsset,
  projectHref,
  selectClip,
  selectPanel,
  selectScene,
  useStore,
} from './store.js';
import { Icon } from './icons.js';
import {
  STATUS_TEXT,
  advance,
  announcement,
  clearHistory,
  codexLanes,
  codexQueueText,
  collectJobs,
  elapsed,
  emptyMemo,
  queueView,
} from './antrean.js';

const OPEN_KEY = 'antrean-terbuka';

// Riwayat sesi: hidup selama halaman terbuka, diganti saat proyek lain dibuka.
let memo = emptyMemo();
const pending = [];

function readOpen() {
  try {
    return window.localStorage.getItem(OPEN_KEY) === '1';
  } catch {
    return false; // penyimpanan diblokir: pop up mulai tertutup
  }
}

function writeOpen(open) {
  try {
    window.localStorage.setItem(OPEN_KEY, open ? '1' : '0');
  } catch {
    // Hanya kenyamanan per browser; tanpa penyimpanan pop up tetap jalan.
  }
}

const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '');

function statusLine(entry, now) {
  const start = clock(entry.startedAt);
  if (entry.status === 'queued') return start ? `Antre sejak ${start}` : 'Antre';
  if (entry.status === 'running') return entry.startedAt ? `Proses ${elapsed(entry.startedAt, now)}, mulai ${start}` : 'Proses';
  const end = clock(entry.finishedAt);
  const text = STATUS_TEXT[entry.status];
  return [end ? `${text} ${end}` : text, start ? `mulai ${start}` : ''].filter(Boolean).join(', ');
}

function runCancel(cancel) {
  if (cancel.type === 'panel') return cancelQueued(cancel.panelId);
  if (cancel.type === 'clip') return cancelQueuedClip(cancel.clipId);
  if (cancel.type === 'outfit') return cancelRedesign(cancel.assetId, cancel.outfitId);
  return cancelJob(cancel.jobId);
}

function goTo(go) {
  if (go.tab === 'aset') {
    if (go.assetId) openAsset(go.assetId);
    else window.location.hash = projectHref('aset');
    return;
  }
  if (go.panelId) selectPanel(go.panelId);
  else if (go.clipId) selectClip(go.clipId);
  else if (go.sceneId) selectScene(go.sceneId);
  window.location.hash = go.step ? `${projectHref(go.tab)}/${go.step}` : projectHref(go.tab);
}

function Row({ entry, now, busy, error, onGo, onCancel }) {
  const body = html`
    <span class="antrean-line">
      <span class="antrean-kind">${entry.kind}</span>
      <span class="slate">${entry.engine}</span>
    </span>
    <span class="antrean-target">${entry.target}${entry.detail ? html`<span class="meta"> · ${entry.detail}</span>` : null}</span>
    <span class="antrean-status numeric">${statusLine(entry, now)}</span>
    ${entry.error ? html`<span class="antrean-error">${entry.error}</span>` : null}
  `;
  return html`
    <li class="antrean-row" data-status=${entry.status}>
      ${entry.go
        ? html`<button type="button" class="antrean-go" onClick=${() => onGo(entry.go)}>${body}</button>`
        : html`<div class="antrean-go">${body}</div>`}
      ${entry.cancel
        ? html`<button
            type="button"
            class="button antrean-cancel"
            disabled=${busy}
            aria-label=${`Batalkan ${entry.kind} ${entry.target}`}
            onClick=${() => onCancel(entry)}
          >
            ${busy ? 'Membatalkan…' : 'Batal'}
          </button>`
        : null}
      ${error ? html`<p class="antrean-error antrean-row-error" role="alert">${error}</p>` : null}
      ${entry.status === 'running' ? html`<span class="progress" aria-hidden="true"></span>` : null}
    </li>
  `;
}

export function AntreanDock() {
  const state = useStore();
  const [open, setOpen] = useState(readOpen);
  const [unseen, setUnseen] = useState({ done: 0, failed: 0 });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState({});
  const [rowErrors, setRowErrors] = useState({});
  const [, setTick] = useState(0);
  const buttonRef = useRef(null);

  const { project } = state;
  if (memo.projectId !== project.id) memo = emptyMemo(project.id);
  const now = new Date().toISOString();
  const step = advance(memo, collectJobs({ project, music: state.music.data, claudeJobs: state.claudeJobs }), now);
  memo = step.memo;
  pending.push(...step.fresh);
  const { active, finished } = queueView(memo);
  const running = active.some((entry) => entry.status === 'running');

  // Yang baru lewat saat pop up tertutup: lencana berubah dan pembaca layar diberi tahu, tanpa notifikasi OS.
  useEffect(() => {
    if (!pending.length) return;
    const fresh = pending.splice(0);
    if (open) return;
    setUnseen((old) => ({
      done: old.done + fresh.filter((entry) => entry.status === 'done').length,
      failed: old.failed + fresh.filter((entry) => entry.status === 'failed').length,
    }));
    setMessage(announcement(fresh));
  });

  // Waktu berjalan hanya perlu berdetak selagi terlihat.
  useEffect(() => {
    if (!open || !running) return undefined;
    const timer = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [open, running]);

  const setOpenState = (next) => {
    setOpen(next);
    writeOpen(next);
    if (next) setUnseen({ done: 0, failed: 0 });
  };
  const close = () => {
    setOpenState(false);
    buttonRef.current?.focus();
  };
  const onKeyDown = (event) => {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      close();
    }
  };
  const onGo = (go) => {
    goTo(go);
    // Di layar sempit pop up menutupi sasarannya.
    if (window.matchMedia('(max-width: 859px)').matches) close();
  };
  const onCancel = async (entry) => {
    setBusy((old) => ({ ...old, [entry.id]: true }));
    setRowErrors((old) => ({ ...old, [entry.id]: null }));
    try {
      await runCancel(entry.cancel);
    } catch (err) {
      setRowErrors((old) => ({ ...old, [entry.id]: `Belum bisa dibatalkan: ${err.message}` }));
    } finally {
      setBusy((old) => ({ ...old, [entry.id]: false }));
    }
  };

  const onClear = () => {
    memo = clearHistory(memo);
    setTick((n) => n + 1);
    buttonRef.current?.focus(); // tombol Bersihkan hilang bersama riwayatnya
  };

  const extra = [unseen.done ? `${unseen.done} baru selesai` : '', unseen.failed ? `${unseen.failed} baru gagal` : ''].filter(Boolean);
  // Varian yang belum masuk antrean tetap job yang tersisa (kontrak-antrean.md bagian 5), jadi ikut di lencana.
  const waiting = active.reduce((total, entry) => total + (entry.pending || 0), 0);
  const left = active.length + waiting;
  const activeText = waiting
    ? `${left} job tersisa (${active.length} berjalan atau antre, ${waiting} varian menunggu giliran)`
    : `${active.length} berjalan atau antre`;
  const label = `Antrean generate: ${active.length ? activeText : 'tidak ada yang berjalan'}${extra.length ? `, ${extra.join(', ')}` : ''}`;
  const codexText = codexQueueText(codexLanes(project));
  const badge = active.length
    ? { tone: 'active', text: left }
    : unseen.failed
      ? { tone: 'failed', text: unseen.failed + unseen.done }
      : unseen.done
        ? { tone: 'done', text: unseen.done }
        : null;
  const loading = (state.music.status === 'loading' && !state.music.data) || state.claude.checking;
  const rowProps = (entry) => ({ entry, now, busy: Boolean(busy[entry.id]), error: rowErrors[entry.id], onGo, onCancel });

  return html`
    <div class="antrean" onKeyDown=${onKeyDown}>
      ${open
        ? html`
            <section id="antrean-panel" class="antrean-panel" aria-labelledby="antrean-judul">
              <div class="antrean-head">
                <h2 id="antrean-judul" class="viewer-title">Antrean generate</h2>
                <button type="button" class="icon-button" aria-label="Tutup antrean" title="Tutup antrean" onClick=${close}>
                  <${Icon} name="x-circle" size="md" />
                </button>
              </div>
              ${state.live
                ? null
                : html`<p class="message message-error" role="alert">Sambungan ke server terputus. Status di sini bisa tertinggal sampai server berjalan lagi.</p>`}
              ${state.music.status === 'error'
                ? html`<p class="message message-error" role="alert">Status generate lagu tidak terbaca: ${state.music.error}</p>`
                : null}
              ${loading ? html`<p class="meta" role="status">Memuat status job…</p>` : null}
              ${!active.length && !finished.length
                ? html`
                    <div class="antrean-empty">
                      <p>Belum ada yang dikerjakan.</p>
                      <p class="meta">Generate panel, klip, lagu, tandai, busana, dan permintaan Claude muncul di sini.</p>
                    </div>
                  `
                : html`
                    <h3 class="label-caps">Sedang berjalan (${active.length})</h3>
                    ${codexText ? html`<p class="meta" data-testid="antrean-codex">${codexText}</p>` : null}
                    ${active.length
                      ? html`<ul class="antrean-list">${active.map((entry) => html`<${Row} key=${entry.id} ...${rowProps(entry)} />`)}</ul>`
                      : html`<p class="meta">Tidak ada yang sedang berjalan.</p>`}
                    <div class="antrean-subhead">
                      <h3 class="label-caps">Selesai dan gagal (${finished.length})</h3>
                      ${finished.length
                        ? html`<button type="button" class="button button-quiet" onClick=${onClear}>
                            Bersihkan riwayat
                          </button>`
                        : null}
                    </div>
                    ${finished.length
                      ? html`<ul class="antrean-list">${finished.map((entry) => html`<${Row} key=${entry.id} ...${rowProps(entry)} />`)}</ul>`
                      : html`<p class="meta">Riwayat sesi ini kosong.</p>`}
                  `}
            </section>
          `
        : null}
      <button
        ref=${buttonRef}
        type="button"
        class="antrean-button"
        data-alert=${unseen.failed ? 'failed' : null}
        aria-expanded=${open ? 'true' : 'false'}
        aria-controls=${open ? 'antrean-panel' : null}
        aria-label=${label}
        title="Antrean generate"
        onClick=${() => (open ? close() : setOpenState(true))}
      >
        <${Icon} name="stack" size="md" />
        ${badge ? html`<span class="antrean-badge numeric" data-tone=${badge.tone} aria-hidden="true">${badge.text}</span>` : null}
      </button>
      <p class="visually-hidden" role="status" aria-live="polite">${message}</p>
    </div>
  `;
}
