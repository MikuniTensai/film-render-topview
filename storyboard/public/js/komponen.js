// Komponen yang dipakai lebih dari satu layar (kerangka, Scene, Galeri). Dipindah dari scene-view.js
// tanpa ubah perilaku supaya jalur scene dan galeri tidak menyunting berkas yang sama.
import { html, useState } from '/vendor/preact-htm.js';
import {
  addClip,
  addScene,
  attempt,
  cancelQueued,
  imageUrl,
  projectHref,
  resumeJob,
  selectClip,
  selectPanel,
  selectScene,
  setActiveImage,
  useStore,
} from './store.js';
import { Elapsed, cssAspect, pad2 } from './ui.js';
import { Icon } from './icons.js';
import { ClaudeStart, ClaudeStatus } from './claude-view.js';
import { groupModels } from './model-groups.js';

/**
 * Opsi <select> model gambar atau video, dikelompokkan per keluarga (lihat groupModels).
 * Pemanggil membekukan `pinned` dengan useMemo: kalau kelompok atas ikut berubah tiap pilihan,
 * panah atas/bawah di select tertutup meloncat karena opsi terpilih pindah tempat.
 */
export function modelOptions(list, { pinned, isPreferred, label = (item) => item.displayName } = {}) {
  return groupModels(list, { pinned, isPreferred }).map(
    (group) => html`<optgroup key=${group.label} label=${group.label}>
      ${group.items.map((item) => html`<option key=${item.model} value=${item.model}>${label(item)}</option>`)}
    </optgroup>`,
  );
}

/**
 * Pemilih model yang terkunci selama daftar Topview belum ada: tetap menunjukkan model yang akan dipakai
 * dan apa yang harus dilakukan supaya semua model bisa dipilih.
 */
export function LockedModel({ id, label, value, connected, hasCanvas, status, error, onRetry }) {
  let reason;
  if (!connected) reason = 'Hubungkan Topview di Pengaturan untuk memilih model lain.';
  else if (!hasCanvas) reason = 'Pilih canvas Topview di Pengaturan untuk melihat semua model.';
  else if (status === 'error') reason = `Daftar model tidak bisa dibaca dari Topview: ${error}`;
  else if (status === 'ready') reason = 'Topview tidak mengirim daftar model untuk canvas ini.';
  else reason = 'Memuat daftar model dari Topview…';
  const loading = connected && hasCanvas && status !== 'error' && status !== 'ready';

  return html`
    <div class="field">
      <label class="field-label" for=${id}>${label}</label>
      <select id=${id} class="select" disabled aria-describedby=${`${id}-hint`}><option>${value}</option></select>
      <span id=${`${id}-hint`} class="field-hint" role=${loading ? 'status' : null}>${reason}</span>
      ${!connected || !hasCanvas
        ? html`<a class="link-target" href=${projectHref('pengaturan')}>Buka Pengaturan</a>`
        : loading
          ? null
          : html`<div class="button-row"><button type="button" class="button" onClick=${onRetry}>Coba lagi</button></div>`}
    </div>
  `;
}

export const isBusy = (panel) => Boolean(panel.job && panel.job.status !== 'failed');
export const activeImage = (panel) => panel.images.find((image) => image.id === panel.activeImageId) || null;

export function sceneSummary(scene) {
  const withImage = scene.panels.filter((panel) => panel.images.length).length;
  const busy = scene.panels.filter(isBusy).length;
  const clips = scene.clips || [];
  const parts = [`${scene.panels.length} panel`, `${withImage} bergambar`];
  if (clips.length) parts.push(`${clips.length} klip`);
  const busyAll = busy + clips.filter(isBusy).length;
  if (busyAll) parts.push(`${busyAll} sedang dibuat`);
  if (scene.draft) parts.push('draf menunggu');
  return parts.join(', ');
}

/** Keterangan pendek klip di daftar scene: durasi hasil, keadaan job, atau "rencana". */
export function clipStateLabel(clip) {
  const job = clip.job;
  if (job?.status === 'failed') return 'gagal';
  if (job?.status === 'queued') return 'antre';
  if (job) return 'dibuat';
  const video = clip.videos.find((item) => item.id === clip.activeVideoId);
  if (video) return Number.isFinite(video.durationSec) ? `${Math.round(video.durationSec)} dtk` : 'selesai';
  return 'rencana';
}

// Tab yang punya penampil scene sendiri. Dari tab lain, klik di DAFTAR SCENE membuka tab Scene.
const TREE_STAYS = ['scene', 'galeri'];

/** DAFTAR SCENE di kerangka (860px ke atas, semua tab proyek). */
export function SceneList() {
  const { project, route, selectedSceneId, selectedPanelId, selectedClipId } = useStore();
  const scenes = project.scenes;
  const openScene = () => {
    if (!TREE_STAYS.includes(route.tab)) window.location.hash = projectHref('scene');
  };
  const add = async () => {
    await attempt(addScene);
    openScene();
  };

  return html`
    <nav class="island tree" aria-label="Daftar scene">
      <div class="list-head">
        <h2 class="label-caps">Daftar scene</h2>
        <button type="button" class="icon-button" aria-label="Tambah scene" title="Tambah scene" onClick=${add}>
          <${Icon} name="plus" />
        </button>
      </div>
      <${ClaudeStatus} />
      ${scenes.length
        ? html`
            <ol class="tree-list">
              ${scenes.map((scene, index) => {
                const active = scene.id === selectedSceneId;
                const title = scene.title || 'Tanpa judul';
                return html`
                  <li key=${scene.id}>
                    <button
                      type="button"
                      class="tree-row"
                      aria-current=${active ? 'true' : null}
                      aria-expanded=${active ? 'true' : 'false'}
                      onClick=${() => {
                        selectScene(scene.id);
                        openScene();
                      }}
                    >
                      <${Icon} name=${active ? 'caret-down' : 'caret-right'} className="icon-caret" />
                      <${Icon} name="folder-simple" />
                      <span class="tree-text">
                        <span class="tree-line">
                          <span class="tree-num" aria-hidden="true">${pad2(index + 1)}</span>
                          <span class="visually-hidden">Scene ${index + 1}: </span>
                          <span class="tree-title">${title}</span>
                        </span>
                        <span class="meta numeric">${sceneSummary(scene)}</span>
                      </span>
                    </button>
                    ${active
                      ? html`
                          <ul class="tree-kids" aria-label=${`Panel dan klip scene ${title}`}>
                            ${scene.panels.map(
                              (panel) => html`
                                <li key=${panel.id}>
                                  <button
                                    type="button"
                                    class="tree-panel"
                                    aria-current=${!selectedClipId && panel.id === selectedPanelId ? 'true' : null}
                                    onClick=${() => {
                                      selectPanel(panel.id);
                                      openScene();
                                    }}
                                  >
                                    <${Icon} name="image" />
                                    <span class="tree-title">${panel.title || 'Tanpa judul'}</span>
                                  </button>
                                </li>
                              `,
                            )}
                            ${(scene.clips || []).map(
                              (clip) => html`
                                <li key=${clip.id}>
                                  <button
                                    type="button"
                                    class="tree-panel"
                                    aria-current=${clip.id === selectedClipId ? 'true' : null}
                                    onClick=${() => {
                                      selectClip(clip.id);
                                      openScene();
                                    }}
                                  >
                                    <${Icon} name="film-slate" />
                                    <span class="tree-title">${clip.title || 'Tanpa judul'}</span>
                                    <span class="tree-meta">${clipStateLabel(clip)}</span>
                                  </button>
                                </li>
                              `,
                            )}
                            ${scene.clips?.length ? null : html`<li class="meta tree-note">Belum ada klip video.</li>`}
                            <li>
                              <button
                                type="button"
                                class="tree-panel"
                                onClick=${async () => {
                                  await attempt(() => addClip(scene.id));
                                  openScene();
                                }}
                              >
                                <${Icon} name="plus" />
                                <span class="tree-title">Tambah klip</span>
                              </button>
                            </li>
                          </ul>
                        `
                      : null}
                  </li>
                `;
              })}
            </ol>
          `
        : html`<p class="meta tree-empty">Belum ada scene.</p>`}
      ${scenes.length ? html`<${ClaudeStart} className="tree-foot" />` : null}
    </nav>
  `;
}

// Di layar sempit daftar scene diganti satu pilihan, supaya panel tidak terdorong jauh ke bawah.
export function ScenePicker({ scenes, selectedId }) {
  return html`
    <div class="scene-picker">
      <label class="field">
        <span class="field-label">Scene</span>
        <select class="select" value=${selectedId} onChange=${(event) => selectScene(event.target.value)}>
          ${scenes.map(
            (scene, index) => html`
              <option key=${scene.id} value=${scene.id}>${pad2(index + 1)} · ${scene.title || 'Tanpa judul'}</option>
            `,
          )}
        </select>
      </label>
      <button type="button" class="button" onClick=${() => attempt(addScene)}><${Icon} name="plus" />Tambah scene</button>
      <div class="mobile-claude">
        <${ClaudeStatus} />
        <${ClaudeStart} className="mobile-claude-start" />
      </div>
    </div>
  `;
}

function jobText(job) {
  if (job.status === 'queued') return 'Antre, menunggu giliran dikirim.';
  if (job.status === 'submitting') return 'Mengirim ke Topview…';
  if (job.status === 'downloading') return 'Gambar jadi. Menyalin ke aplikasi…';
  return 'Sedang dibuat di Topview.';
}

const FAILED_STAGE = {
  submit: 'Gagal mengirim ke Topview.',
  generate: 'Topview gagal membuat gambar.',
  poll: 'Status gambar tidak bisa dipantau.',
  download: 'Gambar sudah jadi di Topview, tapi gagal disalin ke aplikasi.',
};

/**
 * Bingkai satu panel. `image` bawaan gambar aktif; `onOpen` membuat gambar bisa diklik (Scene membuka dialog
 * Gambar, Galeri tidak memberi onOpen karena aksinya ada di pulau gambar).
 */
export function Frame({ scene, panel, ratio, image = activeImage(panel), onOpen }) {
  // Disimpan per alamat berkas supaya ganti versi di panel yang sama tidak mewarisi tanda gagal.
  const [brokenSrc, setBrokenSrc] = useState(null);
  const job = panel.job && panel.job.status !== 'failed' ? panel.job : null;
  const src = image ? imageUrl(image) : null;
  const alt = `Gambar panel ${panel.title || 'tanpa judul'}, scene ${scene.title || 'tanpa judul'}`;
  const picture =
    src && brokenSrc === src
      ? html`<div class="frame-note"><span>Berkas gambar tidak bisa dimuat.</span></div>`
      : html`<img src=${src} alt=${onOpen ? `${alt}. Buka ukuran penuh.` : alt} onError=${() => setBrokenSrc(src)} />`;

  const status = job
    ? html`
        <div class="frame-note" role="status">
          <strong>${jobText(job)}</strong>
          ${job.startedAt && job.status !== 'queued'
            ? html`<span class="meta">Berjalan <${Elapsed} since=${job.startedAt} /></span>`
            : null}
          ${job.status === 'queued'
            ? html`<button type="button" class="button" onClick=${() => attempt(() => cancelQueued(panel.id))}>
                Batalkan antrean
              </button>`
            : null}
        </div>
      `
    : null;

  return html`
    <div class=${image ? 'frame' : 'frame frame-empty'} style=${{ aspectRatio: cssAspect(ratio) }}>
      ${image && onOpen ? html`<button type="button" class="frame-open" onClick=${onOpen}>${picture}</button>` : null}
      ${image && !onOpen ? picture : null}
      ${status ? html`<div class=${image ? 'frame-overlay' : ''}>${status}</div>` : null}
      ${!image && !status
        ? html`
            <div class="frame-note">
              <span class="slate">Bingkai kosong</span>
              <span>Belum ada gambar untuk panel ini.</span>
            </div>
          `
        : null}
      ${job && job.status !== 'queued' ? html`<div class="progress" aria-hidden="true"></div>` : null}
    </div>
  `;
}

// Kegagalan ditampilkan di bawah bingkai, bukan di dalamnya: pesan dari Topview
// bisa panjang dan bingkai 16:9 di layar HP terlalu pendek untuk memuatnya.
export function JobError({ panel }) {
  const job = panel.job;
  if (!job || job.status !== 'failed') return null;
  // Pesanan yang sudah diterima Topview bisa dilanjutkan tanpa membayar lagi.
  // Memesan gambar baru tetap lewat satu tombol Generate di samping, bukan dari sini.
  const resumable = job.nodeId && ['poll', 'download'].includes(job.stage);
  // Penolakan yang benar-benar terjadi pada akun tanpa paket (24 November 2026):
  // "Please subscribe to generate." Pesan asli tetap ditampilkan, ini hanya penjelasannya.
  const needsSubscription = /subscribe/i.test(job.error || '');
  return html`
    <div class="message message-error" role="alert">
      <p class="message-title">${FAILED_STAGE[job.stage] || 'Gagal membuat gambar.'}</p>
      <p>${job.error}</p>
      ${needsSubscription
        ? html`<p class="job-hint">
            Artinya akun Topview ini belum berlangganan paket, jadi pesanan ditolak sebelum gambar dibuat dan kredit
            tidak terpotong. Setelah berlangganan di topview.ai, tekan Generate gambar lagi.
          </p>`
        : null}
      ${resumable
        ? html`
            <div class="button-row job-actions">
              <button type="button" class="button" onClick=${() => attempt(() => resumeJob(panel.id))}>
                Cek lagi tanpa kredit baru
              </button>
            </div>
          `
        : null}
    </div>
  `;
}

/** Strip versi gambar satu panel; tombol menjadikan versi itu gambar aktif. */
export function Versions({ panel }) {
  if (panel.images.length < 2) return null;
  return html`
    <div class="versions" role="group" aria-label="Versi gambar panel ini">
      ${panel.images.map(
        (item, itemIndex) => html`
          <button
            key=${item.id}
            type="button"
            class="version"
            aria-pressed=${item.id === panel.activeImageId ? 'true' : 'false'}
            onClick=${() => attempt(() => setActiveImage(panel.id, item.id))}
          >
            <img src=${imageUrl(item)} alt=${`Versi ${itemIndex + 1}`} loading="lazy" />
          </button>
        `,
      )}
    </div>
  `;
}

/**
 * Rel ikon (SPEK 2.3, 2.4, 4.4): hanya tampil di Scene dan Galeri pada 1240px ke atas, diletakkan terakhir di DOM.
 * Di bawah 1240px aksi yang sama tersedia sebagai tombol teks di pulau, jadi rel cukup disembunyikan lewat CSS.
 */
export function Rail({ label, children }) {
  return html`<div class="zone-rail rail" role="group" aria-label=${label}>${children}</div>`;
}

/** `disabled` memakai aria-disabled, bukan disabled, supaya tombol tetap bisa difokus dan tooltip-nya terbaca. */
export function RailButton({ icon, label, onClick, accent = false, danger = false, end = false, disabled = false }) {
  const classes = ['rail-button', accent && 'rail-accent', danger && 'rail-danger', end && 'rail-end'];
  return html`
    <button
      type="button"
      class=${classes.filter(Boolean).join(' ')}
      aria-label=${label}
      aria-disabled=${disabled ? 'true' : null}
      onClick=${disabled ? null : onClick}
    >
      <span class="rail-tile"><${Icon} name=${icon} size="md" /></span>
      <span class="tip" aria-hidden="true">${label}</span>
    </button>
  `;
}
