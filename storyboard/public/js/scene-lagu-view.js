// Susun scene dari lirik di Daftar scene, dialog pratinjaunya, dan kepala scene berisi bagian lirik
// (docs/kontrak-scene-lagu.md bagian 5). Waktu dan hitungan ada di scene-lagu.js.
import { html, useEffect, useState } from '/vendor/preact-htm.js';
import { api } from './api.js';
import {
  closeDialog,
  deleteScene,
  flushSaves,
  getState,
  loadMusic,
  notify,
  openDialog,
  reloadProject,
  undoDelete,
  useStore,
} from './store.js';
import { Dialog, pad2 } from './ui.js';
import { arrangeChangeCount, formatSpan, pendingArrangement, pendingText, sceneTimes, sectionEstimates, timeText } from './scene-lagu.js';
import { singerNames } from './musik.js';

const root = (projectId) => `/api/projects/${projectId}/scene-arrangement`;

/** Waktu semua scene proyek yang dibuka; Map kosong selama data musik belum terbaca. */
export function useSceneTimes() {
  const { project, music } = useStore();
  return sceneTimes(project?.scenes || [], music.status === 'ready' ? music.data : null);
}

/** Catatan dan tombol "Susun scene dari lirik". Hanya tampil bila ada yang perlu disusun. */
export function ArrangeNote({ className = '' }) {
  const { project, music } = useStore();
  if (music.status !== 'ready' || !project) return null;
  const pending = pendingArrangement(project.scenes, music.data.lyrics.sections);
  if (!pending.any) return null;
  return html`
    <div class=${`arrange-note ${className}`}>
      <p class="meta">${pendingText(pending)}</p>
      <button type="button" class="button" onClick=${() => openDialog({ type: 'scene-arrange' })}>Susun scene dari lirik</button>
    </div>
  `;
}

const ACTION_TEXT = {
  create: 'Scene baru',
  keep: 'Tetap',
  move: 'Dipindah',
  update: 'Diperbarui',
  busy: 'Tidak diubah: gambar atau klipnya sedang dibuat',
  orphan: 'Tanpa bagian lirik, tetap ada',
};

function rowStatus(row) {
  const parts = [ACTION_TEXT[row.action]];
  if (row.moved && row.fromIndex !== null && row.action !== 'move') parts.push(`pindah dari nomor ${pad2(row.fromIndex + 1)}`);
  if (row.action === 'move') parts[0] = `Dipindah dari nomor ${pad2(row.fromIndex + 1)}`;
  return parts.join(', ');
}

function contentText(row) {
  const parts = [];
  if (row.images) parts.push(`${row.images} gambar`);
  if (row.clips) parts.push(`${row.clips} klip`);
  return parts.join(', ');
}

async function undoArrangement(projectId, undoId, deleted) {
  // Hapus scene kosong yang belum terkirim ikut dibatalkan; yang sudah terkirim tetap terhapus.
  for (const id of deleted) undoDelete(id);
  let result;
  try {
    result = await api.post(`${root(projectId)}/undo`, { undoId });
  } catch (err) {
    notify('error', err.message);
    return;
  }
  if (getState().project?.id === projectId) {
    await reloadProject();
    loadMusic();
  }
  const names = (list) => list.map((item) => `"${item.title || 'Tanpa judul'}"`).join(', ');
  let text = 'Susunan scene diurungkan.';
  if (result.kept.length) text += ` ${result.kept.length} scene baru tetap ada karena sudah berisi: ${names(result.kept)}.`;
  if (result.edited.length) text += ` Judul atau lirik ${names(result.edited)} tidak dikembalikan karena sudah disunting sesudah disusun.`;
  notify('info', text);
}

export function ArrangeDialog() {
  const { project, music } = useStore();
  const projectId = project.id;
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const [keepLyrics, setKeepLyrics] = useState(() => new Set());
  const [deletes, setDeletes] = useState(() => new Set());
  const [round, setRound] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setPlan(null);
    // Ketikan yang belum terkirim dikirim dulu supaya pratinjau dihitung dari isi yang sama dengan layar.
    flushSaves()
      .then(() => api.post(`${root(projectId)}/preview`))
      .then((data) => {
        if (cancelled) return;
        setPlan(data);
        setSending(false);
      })
      .catch((err) => !cancelled && setError(err));
    return () => {
      cancelled = true;
    };
  }, [round]);

  const toggle = (set, setter, id, on) => {
    const next = new Set(set);
    if (on) next.add(id);
    else next.delete(id);
    setter(next);
  };
  const count = plan ? arrangeChangeCount(plan.rows, keepLyrics, deletes) : 0;
  const times = music.status === 'ready' ? sectionEstimates(music.data) : new Map();

  const apply = async () => {
    setSending(true);
    setError(null);
    let result;
    try {
      await flushSaves();
      result = await api.post(root(projectId), { previewId: plan.previewId, keepLyrics: [...keepLyrics].filter((id) => plan.rows.some((row) => row.sceneId === id)) });
    } catch (err) {
      setError(err);
      // Pratinjau usang dihitung ulang; centang yang sudah dipilih tetap.
      if (err.code === 'arrange-stale') setRound((n) => n + 1);
      else setSending(false);
      return;
    }
    closeDialog();
    if (getState().project?.id === projectId) {
      await reloadProject();
      loadMusic();
    }
    const deleted = [...deletes].filter((id) => getState().project?.scenes.some((scene) => scene.id === id));
    for (const id of deleted) deleteScene(id);
    const created = result.created.length;
    const updated = plan.rows.filter((row) => row.action === 'update').length;
    let text = `Scene disusun dari lirik: ${created} scene baru`;
    if (updated) text += `, ${updated} diperbarui`;
    text += '.';
    if (deleted.length) text += ` ${deleted.length} scene kosong dihapus.`;
    notify('info', text, { label: 'Urungkan', run: () => undoArrangement(projectId, result.undoId, deleted) });
  };

  const footer = html`
    <button type="button" class="button" onClick=${closeDialog}>Batal</button>
    <button type="button" class="button button-generate" disabled=${!plan || sending || !count} onClick=${apply}>
      ${sending ? 'Menerapkan…' : count ? `Terapkan ${count} perubahan` : 'Tidak ada perubahan'}
    </button>
  `;

  const created = plan ? plan.rows.filter((row) => row.action === 'create').length : 0;
  const existing = plan ? plan.rows.length - created : 0;

  return html`
    <${Dialog} title="Susun scene dari lirik" onClose=${closeDialog} footer=${footer}>
      ${error ? html`<p class="message message-error" role="alert">${error.message}</p>` : null}
      ${!plan && !error ? html`<p class="meta" role="status">Menghitung susunan…</p>` : null}
      ${plan
        ? html`
            <p class="prose">
              Satu scene untuk tiap bagian lirik, urut lagu: ${created} scene baru, ${existing} scene yang sudah ada
              tetap beserta gambar dan klipnya. Tidak ada scene yang dihapus kecuali yang kamu centang di bawah.
            </p>
            ${count
              ? null
              : html`<p class="message" role="status">Scene sudah sesuai lirik. Tidak ada yang perlu disusun.</p>`}
            <ol class="plan-list arrange-list">
              ${plan.rows.map((row) => {
                const time = row.sectionId ? times.get(row.sectionId) : null;
                const what = contentText(row);
                return html`
                  <li class="plan-item" key=${row.sceneId || row.sectionId}>
                    <div class="plan-row">
                      <strong><span class="arrange-num numeric">${pad2(row.toIndex + 1)}</span> ${row.title || 'Tanpa judul'}</strong>
                      <span class="meta numeric">${time ? `${formatSpan(time)} · perkiraan` : ''}</span>
                    </div>
                    <p class="meta">${rowStatus(row)}${what ? ` · ${what}` : ''}</p>
                    ${row.titleChange
                      ? html`<p class="meta">Judul "${row.titleChange.from || 'kosong'}" jadi "${row.titleChange.to}".</p>`
                      : null}
                    ${row.lyricsTooLong
                      ? html`<p class="plan-problem">Lirik bagian ini lebih dari 4.000 karakter, jadi tidak disalin ke scene.</p>`
                      : null}
                    ${row.action === 'update' && row.lyricsChange
                      ? html`
                          <label class="checkbox">
                            <input
                              type="checkbox"
                              checked=${!keepLyrics.has(row.sceneId)}
                              onChange=${(event) => toggle(keepLyrics, setKeepLyrics, row.sceneId, !event.target.checked)}
                            />
                            Samakan lirik scene dengan bagian ${row.label}
                          </label>
                          <details>
                            <summary>Lihat lirik lama dan baru</summary>
                            <p class="meta">Lirik scene sekarang</p>
                            <pre class="plan-prompt">${row.lyricsChange.from || '(kosong)'}</pre>
                            <p class="meta">Lirik dari bagian ${row.label}</p>
                            <pre class="plan-prompt">${row.lyricsChange.to}</pre>
                          </details>
                        `
                      : null}
                    ${row.offerDelete
                      ? html`
                          <label class="checkbox">
                            <input
                              type="checkbox"
                              checked=${deletes.has(row.sceneId)}
                              onChange=${(event) => toggle(deletes, setDeletes, row.sceneId, event.target.checked)}
                            />
                            Hapus scene kosong ini (bisa diurungkan 10 detik)
                          </label>
                        `
                      : null}
                  </li>
                `;
              })}
            </ol>
            <p class="meta">
              Waktu di sini perkiraan dari tempo dan jumlah bar${music.data?.activeTrackId ? ', diskalakan ke panjang lagu aktif' : ''}.
              Sesudah disusun, gambar tiap scene bisa langsung dibuat dari panelnya.
            </p>
          `
        : null}
    <//>
  `;
}

/** Kepala scene di tab Scene: bagian lirik, waktu, baris (baca saja), dan penyanyinya. */
export function SceneSong({ scene }) {
  const { project } = useStore();
  const times = useSceneTimes();
  const time = times.get(scene.id);
  const [open, setOpen] = useState(() => window.matchMedia('(min-width: 1240px)').matches);
  if (!time) return null;
  const { section } = time;
  const characters = project.assets.filter((asset) => asset.kind === 'character');
  if (!section) {
    return html`
      <section class="island scene-song" aria-label="Bagian lirik scene ini">
        <p class="meta">${time.kind ? `${formatSpan(time)} · ` : ''}Scene ini tanpa bagian lirik.</p>
      </section>
    `;
  }
  const sectionSingers = singerNames(section.singers, characters);
  return html`
    <details class="island scene-song" open=${open} onToggle=${(event) => setOpen(event.target.open)}>
      <summary class="scene-song-summary">
        <span class="label-caps">Bagian lirik</span>
        <span class="scene-song-head">
          <strong>${section.label}</strong>
          <span class="meta numeric">${timeText(time)}</span>
        </span>
        ${sectionSingers ? html`<span class="meta">Penyanyi: ${sectionSingers}</span>` : null}
      </summary>
      <ol class="scene-song-lines">
        ${section.lines.map((line) => {
          const own = line.singers ? singerNames(line.singers, characters) : '';
          return html`<li key=${line.id}><span>${line.text}</span>${own ? html` <span class="meta">(${own})</span>` : null}</li>`;
        })}
      </ol>
      ${time.kind === 'perkiraan'
        ? html`<p class="meta">
            Waktu perkiraan dari tempo dan jumlah bar${time.noTrack ? '; belum ada lagu aktif' : ', diskalakan ke panjang lagu aktif'}.
          </p>`
        : null}
    </details>
  `;
}
