// Komponen yang dipakai lebih dari satu layar (kerangka, Scene, Galeri). Dipindah dari scene-view.js
// tanpa ubah perilaku supaya jalur scene dan galeri tidak menyunting berkas yang sama.
import { html } from '/vendor/preact-htm.js';
import {
  addScene,
  attempt,
  cancelQueued,
  imageUrl,
  openDialog,
  projectHref,
  resumeJob,
  selectPanel,
  selectScene,
  setActiveImage,
  useStore,
} from './store.js';
import { Elapsed, cssAspect, pad2 } from './ui.js';
import { Icon } from './icons.js';

export const isBusy = (panel) => Boolean(panel.job && panel.job.status !== 'failed');
export const activeImage = (panel) => panel.images.find((image) => image.id === panel.activeImageId) || null;

export function sceneSummary(scene) {
  const withImage = scene.panels.filter((panel) => panel.images.length).length;
  const busy = scene.panels.filter(isBusy).length;
  const parts = [`${scene.panels.length} panel`, `${withImage} bergambar`];
  if (busy) parts.push(`${busy} sedang dibuat`);
  return parts.join(', ');
}

// Tab yang punya penampil scene sendiri. Dari tab lain, klik di DAFTAR SCENE membuka tab Scene.
const TREE_STAYS = ['scene', 'galeri'];

/** DAFTAR SCENE di kerangka (860px ke atas, semua tab proyek). */
export function SceneList() {
  const { project, route, selectedSceneId, selectedPanelId } = useStore();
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
                    ${active && scene.panels.length
                      ? html`
                          <ul class="tree-kids" aria-label=${`Panel scene ${title}`}>
                            ${scene.panels.map(
                              (panel) => html`
                                <li key=${panel.id}>
                                  <button
                                    type="button"
                                    class="tree-panel"
                                    aria-current=${panel.id === selectedPanelId ? 'true' : null}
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
                          </ul>
                        `
                      : null}
                  </li>
                `;
              })}
            </ol>
          `
        : html`<p class="meta tree-empty">Belum ada scene.</p>`}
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

export function Frame({ scene, panel, ratio }) {
  const image = activeImage(panel);
  const job = panel.job && panel.job.status !== 'failed' ? panel.job : null;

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
      ${image
        ? html`
            <button
              type="button"
              class="frame-open"
              onClick=${() => openDialog({ type: 'image', panelId: panel.id, imageId: image.id })}
            >
              <img
                src=${imageUrl(image)}
                alt=${`Gambar panel ${panel.title}, scene ${scene.title}. Buka ukuran penuh.`}
                loading="lazy"
              />
            </button>
          `
        : null}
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
