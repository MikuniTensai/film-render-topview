import { html, useState } from '/vendor/preact-htm.js';
import {
  addPanel,
  addScene,
  attempt,
  currentModel,
  deletePanel,
  deleteScene,
  editPanel,
  editScene,
  findScene,
  moveScene,
  openDialog,
  useStore,
} from './store.js';
import { formatTime, pad2, parametersLabel } from './ui.js';
import { Frame, JobError, ScenePicker, Versions, activeImage, isBusy } from './komponen.js';

const PROMPT_LIMIT = 3500;
const FALLBACK_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4'];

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
          <${Versions} panel=${panel} />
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
      <div class="scene-body" key=${scene.id}>
        <${SceneForm} scene=${scene} index=${index} total=${scenes.length} />
        <${Panels} scene=${scene} defaultRatio=${project.settings.aspectRatio} ratios=${ratios} />
      </div>
    </div>
  `;
}
