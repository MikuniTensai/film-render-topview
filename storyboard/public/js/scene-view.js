import { html, useState } from '/vendor/preact-htm.js';
import {
  addPanel,
  addScene,
  attempt,
  cancelQueued,
  currentModel,
  deletePanel,
  deleteScene,
  editPanel,
  editScene,
  findScene,
  imageUrl,
  moveScene,
  openDialog,
  resumeJob,
  selectScene,
  setActiveImage,
  useStore,
} from './store.js';
import { Elapsed, cssAspect, formatTime, pad2, parametersLabel } from './ui.js';

const PROMPT_LIMIT = 3500;
const FALLBACK_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4'];

const isBusy = (panel) => Boolean(panel.job && panel.job.status !== 'failed');
const activeImage = (panel) => panel.images.find((image) => image.id === panel.activeImageId) || null;

function sceneSummary(scene) {
  const withImage = scene.panels.filter((panel) => panel.images.length).length;
  const busy = scene.panels.filter(isBusy).length;
  const parts = [`${scene.panels.length} panel`, `${withImage} bergambar`];
  if (busy) parts.push(`${busy} sedang dibuat`);
  return parts.join(', ');
}

function SceneList({ scenes, selectedId }) {
  return html`
    <nav class="scene-list-wrap" aria-label="Daftar scene">
      <div class="list-head">
        <h2 class="slate">Daftar scene</h2>
        <button type="button" class="button" onClick=${() => attempt(addScene)}>Tambah scene</button>
      </div>
      <ol class="scene-list">
        ${scenes.map(
          (scene, index) => html`
            <li key=${scene.id}>
              <button
                type="button"
                class="scene-item"
                aria-current=${scene.id === selectedId ? 'true' : null}
                onClick=${() => selectScene(scene.id)}
              >
                <span class="scene-number" aria-hidden="true">${pad2(index + 1)}</span>
                <span>
                  <span class="visually-hidden">Scene ${index + 1}: </span>
                  <span class="scene-item-title">${scene.title || 'Tanpa judul'}</span>
                  <span class="meta numeric">${sceneSummary(scene)}</span>
                </span>
              </button>
            </li>
          `,
        )}
      </ol>
    </nav>
  `;
}

// Di layar sempit daftar scene diganti satu pilihan, supaya panel tidak terdorong jauh ke bawah.
function ScenePicker({ scenes, selectedId }) {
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
      <button type="button" class="button" onClick=${() => attempt(addScene)}>Tambah scene</button>
    </div>
  `;
}

function SceneForm({ scene, index, total }) {
  const edit = (key) => (event) => editScene(scene.id, { [key]: event.target.value });
  const busy = scene.panels.some(isBusy);
  const imageCount = scene.panels.reduce((sum, panel) => sum + panel.images.length, 0);

  const askDelete = () =>
    openDialog({
      type: 'confirm',
      title: `Hapus scene "${scene.title || 'Tanpa judul'}"?`,
      body: imageCount
        ? `Scene, ${scene.panels.length} panel, dan ${imageCount} gambarnya dikeluarkan dari proyek. Berkas gambar dipindah ke folder data/trash.`
        : `Scene dan ${scene.panels.length} panelnya dihapus dari proyek.`,
      confirmLabel: 'Hapus scene',
      onConfirm: () => deleteScene(scene.id),
    });

  // Isian scene hanya terbuka sendiri saat punya kolom sendiri (1240px ke atas).
  // Di bawah itu ia berada di atas panel, jadi dilipat dulu supaya panel gambar
  // (pekerjaan utama di halaman ini) terlihat tanpa menggulir jauh.
  const [open, setOpen] = useState(() => window.matchMedia('(min-width: 1240px)').matches);
  const heading = `Scene ${pad2(index + 1)} dari ${pad2(total)}`;

  return html`
    <details class="scene-form" open=${open} onToggle=${(event) => setOpen(event.target.open)}>
      <summary class="scene-form-summary">
        <h2 class="slate">${heading}</h2>
        <span class="meta">Judul, lirik, dan catatan adegan</span>
      </summary>
      <div class="scene-form-body">
      <label class="field">
        <span class="field-label">Judul scene</span>
        <input class="input" type="text" maxlength="120" value=${scene.title} onInput=${edit('title')} />
      </label>
      <label class="field">
        <span class="field-label">Lirik bagian ini</span>
        <textarea class="textarea" rows="5" maxlength="4000" value=${scene.lyrics} onInput=${edit('lyrics')}></textarea>
      </label>
      <label class="field">
        <span class="field-label">Catatan adegan</span>
        <textarea class="textarea" rows="4" maxlength="2000" value=${scene.note} onInput=${edit('note')}></textarea>
        <span class="field-hint">Arahan untuk manusia. Tidak ikut dikirim ke Topview.</span>
      </label>
      <label class="field">
        <span class="field-label">Gaya visual khusus scene ini</span>
        <textarea
          class="textarea textarea-prompt"
          rows="3"
          maxlength="2000"
          value=${scene.styleOverride}
          onInput=${edit('styleOverride')}
        ></textarea>
        <span class="field-hint">Kosongkan untuk memakai gaya default di Pengaturan.</span>
      </label>
      <div class="button-row">
        <button type="button" class="button" disabled=${index === 0} onClick=${() => attempt(() => moveScene(scene.id, -1))}>
          Naikkan
        </button>
        <button
          type="button"
          class="button"
          disabled=${index === total - 1}
          onClick=${() => attempt(() => moveScene(scene.id, 1))}
        >
          Turunkan
        </button>
        <button type="button" class="button button-danger" disabled=${busy} onClick=${askDelete}>Hapus scene</button>
      </div>
      </div>
    </details>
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

function Frame({ scene, panel, ratio }) {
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
    <div class="frame" style=${{ aspectRatio: cssAspect(ratio) }}>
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
function JobError({ panel }) {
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

function Panel({ scene, panel, index, defaultRatio, ratios }) {
  const ratio = panel.aspectRatio || defaultRatio;
  const image = activeImage(panel);
  const busy = isBusy(panel);
  const edit = (key) => (event) => editPanel(panel.id, { [key]: event.target.value });
  const promptLength = panel.prompt.length;
  const ratioOptions = panel.aspectRatio && !ratios.includes(panel.aspectRatio) ? [panel.aspectRatio, ...ratios] : ratios;
  const titleId = `panel-title-${panel.id}`;
  const promptId = `panel-prompt-${panel.id}`;

  const askDelete = () =>
    openDialog({
      type: 'confirm',
      title: `Hapus panel "${panel.title || 'Tanpa judul'}"?`,
      body: panel.images.length
        ? `Panel dan ${panel.images.length} gambarnya dikeluarkan dari proyek. Berkas gambar dipindah ke folder data/trash.`
        : 'Panel ini dihapus dari proyek.',
      confirmLabel: 'Hapus panel',
      onConfirm: () => deletePanel(panel.id),
    });

  return html`
    <article class="panel" aria-labelledby=${titleId}>
      <div class="panel-head">
        <label class="slate" id=${titleId} for=${`${titleId}-input`}>Panel ${pad2(index + 1)}</label>
        <input
          id=${`${titleId}-input`}
          class="input"
          type="text"
          maxlength="120"
          value=${panel.title}
          onInput=${edit('title')}
        />
        <button type="button" class="button button-danger" disabled=${busy} onClick=${askDelete}>Hapus panel</button>
      </div>

      <div class="panel-body">
        <div class="panel-visual">
          <${Frame} scene=${scene} panel=${panel} ratio=${ratio} />
          <${JobError} panel=${panel} />
          ${image
            ? html`
                <p class="frame-caption slate numeric">
                  <span>${image.modelName} · ${parametersLabel(image.parameters)}</span>
                  <span>${formatTime(image.createdAt)}</span>
                </p>
              `
            : null}
          ${panel.images.length > 1
            ? html`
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
              `
            : null}
        </div>

        <div class="panel-fields">
          <div class="field">
            <div class="field-head">
              <label class="field-label" for=${promptId}>Prompt visual</label>
              <span class="field-hint numeric">${promptLength} / ${PROMPT_LIMIT}</span>
            </div>
            <textarea
              id=${promptId}
              class="textarea textarea-prompt"
              rows="7"
              maxlength=${PROMPT_LIMIT}
              value=${panel.prompt}
              onInput=${edit('prompt')}
            ></textarea>
            <span class="field-hint">Gaya visual ditambahkan otomatis di belakang prompt ini.</span>
          </div>
          <label class="field">
            <span class="field-label">Rasio gambar</span>
            <select
              class="select"
              value=${panel.aspectRatio || ''}
              onChange=${(event) => editPanel(panel.id, { aspectRatio: event.target.value || null })}
            >
              <option value="">Ikuti default (${defaultRatio})</option>
              ${ratioOptions.map((option) => html`<option key=${option} value=${option}>${option}</option>`)}
            </select>
          </label>
          <div class="button-row">
            <button
              type="button"
              class="button button-generate"
              disabled=${busy || !panel.prompt.trim()}
              onClick=${() => openDialog({ type: 'generate', panelIds: [panel.id] })}
            >
              ${panel.images.length ? 'Generate versi baru' : 'Generate gambar'}
            </button>
            ${!panel.prompt.trim() ? html`<span class="field-hint">Isi prompt dulu.</span>` : null}
          </div>
        </div>
      </div>
    </article>
  `;
}

function Panels({ scene, defaultRatio, ratios }) {
  const waiting = scene.panels.filter((panel) => !panel.images.length && !isBusy(panel) && panel.prompt.trim());
  return html`
    <section class="panels" aria-labelledby="panels-title">
      <div class="panels-head">
        <h2 id="panels-title" class="section-title">Panel gambar</h2>
        <div class="button-row">
          ${waiting.length > 1
            ? html`
                <button
                  type="button"
                  class="button"
                  onClick=${() => openDialog({ type: 'generate', panelIds: waiting.map((panel) => panel.id) })}
                >
                  Generate ${waiting.length} panel kosong
                </button>
              `
            : null}
          <button type="button" class="button" onClick=${() => attempt(() => addPanel(scene.id))}>Tambah panel</button>
        </div>
      </div>
      ${scene.panels.length
        ? scene.panels.map(
            (panel, index) => html`
              <${Panel}
                key=${panel.id}
                scene=${scene}
                panel=${panel}
                index=${index}
                defaultRatio=${defaultRatio}
                ratios=${ratios}
              />
            `,
          )
        : html`
            <div class="empty">
              <p class="prose">
                Scene ini belum punya panel. Satu panel berisi satu prompt dan gambar hasilnya.
              </p>
              <button type="button" class="button" onClick=${() => attempt(() => addPanel(scene.id))}>
                Tambah panel pertama
              </button>
            </div>
          `}
    </section>
  `;
}

export function SceneView() {
  const { project, selectedSceneId } = useStore();
  const scenes = project.scenes;

  if (!scenes.length) {
    return html`
      <div class="view">
        <div class="empty">
          <h1 class="section-title">Belum ada scene</h1>
          <p class="prose">Scene mewakili satu bagian lagu. Tiap scene berisi panel gambar.</p>
          <button type="button" class="button" onClick=${() => attempt(addScene)}>Tambah scene pertama</button>
        </div>
      </div>
    `;
  }

  const scene = findScene(selectedSceneId) || scenes[0];
  const index = scenes.indexOf(scene);
  const ratios = currentModel()?.enums.aspectRatio || FALLBACK_RATIOS;

  return html`
    <div class="scene-layout">
      <h1 class="visually-hidden">Scene</h1>
      <${ScenePicker} scenes=${scenes} selectedId=${scene.id} />
      <${SceneList} scenes=${scenes} selectedId=${scene.id} />
      <div class="scene-body" key=${scene.id}>
        <${SceneForm} scene=${scene} index=${index} total=${scenes.length} />
        <${Panels} scene=${scene} defaultRatio=${project.settings.aspectRatio} ratios=${ratios} />
      </div>
    </div>
  `;
}
