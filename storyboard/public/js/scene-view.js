import { html, useEffect, useState } from '/vendor/preact-htm.js';
import { api } from './api.js';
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
  selectPanel,
  useStore,
} from './store.js';
import { cssAspect, formatCredit, formatTime, pad2, parametersLabel } from './ui.js';
import { Frame, JobError, ScenePicker, Versions, activeImage, isBusy } from './komponen.js';
import { Icon } from './icons.js';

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
  // Di bawah itu ia dilipat dulu supaya panel gambar (pekerjaan utama di halaman ini)
  // terlihat tanpa menggulir jauh.
  const [open, setOpen] = useState(() => window.matchMedia('(min-width: 1240px)').matches);
  const heading = `Scene ${pad2(index + 1)} dari ${pad2(total)}`;

  return html`
    <details class="island scene-form" open=${open} onToggle=${(event) => setOpen(event.target.open)}>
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

// Panel baru langsung dipilih supaya prompt-nya bisa diisi tanpa mencarinya di daftar.
const addAndSelect = (sceneId) =>
  attempt(async () => {
    const result = await addPanel(sceneId);
    if (result?.panelId) selectPanel(result.panelId);
  });

/** Di bawah 860px DAFTAR SCENE tidak tampil, jadi panel dipilih dari deretan tombol ini. */
function PanelSwitch({ scene, panelId }) {
  if (scene.panels.length < 2) return null;
  return html`
    <div class="panel-switch" role="group" aria-label="Pilih panel">
      ${scene.panels.map(
        (panel, index) => html`
          <button
            key=${panel.id}
            type="button"
            class="button"
            aria-pressed=${panel.id === panelId ? 'true' : 'false'}
            title=${panel.title || 'Tanpa judul'}
            onClick=${() => selectPanel(panel.id)}
          >
            Panel ${pad2(index + 1)}
          </button>
        `,
      )}
    </div>
  `;
}

/** Aksi scene dan panel sebagai tombol teks; di gelombang 4 aksi ini pindah ke rel di 1240px ke atas. */
function PanelActions({ scene, panel }) {
  const waiting = scene.panels.filter((item) => !item.images.length && !isBusy(item) && item.prompt.trim());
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
    <div class="button-row scene-actions">
      ${waiting.length > 1
        ? html`
            <button
              type="button"
              class="button"
              onClick=${() => openDialog({ type: 'generate', panelIds: waiting.map((item) => item.id) })}
            >
              <${Icon} name="stack" />Generate ${waiting.length} panel kosong
            </button>
          `
        : null}
      <button type="button" class="button" onClick=${() => addAndSelect(scene.id)}>
        <${Icon} name="plus-square" />Tambah panel
      </button>
      <button type="button" class="button button-danger" disabled=${isBusy(panel)} onClick=${askDelete}>
        <${Icon} name="trash" />Hapus panel
      </button>
    </div>
  `;
}

function PanelViewer({ scene, panel, index, ratio }) {
  const image = activeImage(panel);
  const titleId = `panel-title-${panel.id}`;
  return html`
    <section class="island scene-viewer" aria-labelledby=${titleId}>
      <div class="scene-viewer-head">
        <span class="slate">Panel ${pad2(index + 1)}</span>
        <h2 id=${titleId} class="scene-viewer-title">${panel.title || 'Tanpa judul'}</h2>
      </div>
      <${PanelActions} scene=${scene} panel=${panel} />
      <div class="scene-viewer-frame" style=${{ width: `min(100%, calc(40dvh * ${cssAspect(ratio)}))` }}>
        <${Frame} scene=${scene} panel=${panel} ratio=${ratio} />
      </div>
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
    </section>
  `;
}

// shortcut: salinan Estimate di settings-view.js (tidak diekspor, berkas jalur lain) dengan rasio panel,
// satukan jadi satu komponen bersama di gelombang 4 (jalur rel).
function PanelEstimate({ settings, ratio }) {
  const [result, setResult] = useState({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    setResult({ status: 'loading' });
    api
      .post('/api/topview/estimate', {
        model: settings.model,
        aspectRatio: ratio,
        resolution: settings.resolution,
        quality: settings.quality,
      })
      .then((data) => !cancelled && setResult({ status: 'ready', estimate: data.estimate }))
      .catch((err) => !cancelled && setResult({ status: 'error', error: err.message }));
    return () => {
      cancelled = true;
    };
  }, [settings.model, ratio, settings.resolution, settings.quality]);

  if (result.status === 'loading') return html`<p class="meta" role="status">Menghitung perkiraan biaya…</p>`;
  if (result.status === 'error') return html`<p class="meta">Perkiraan biaya tidak terbaca: ${result.error}</p>`;
  if (result.estimate === null) return html`<p class="meta">Topview tidak memberi perkiraan biaya untuk pilihan ini.</p>`;
  return html`
    <p class="prose">
      Perkiraan <strong class="numeric">${formatCredit(result.estimate)} kredit</strong> per gambar dengan pilihan ini.
      Angka pastinya ditampilkan lagi sebelum tiap pengiriman.
    </p>
  `;
}

function PanelFields({ panel, ratio, defaultRatio, ratios, settings, connected }) {
  const edit = (key) => (event) => editPanel(panel.id, { [key]: event.target.value });
  const ratioOptions = panel.aspectRatio && !ratios.includes(panel.aspectRatio) ? [panel.aspectRatio, ...ratios] : ratios;
  const titleInputId = `panel-title-input-${panel.id}`;
  const promptId = `panel-prompt-${panel.id}`;
  const hasPrompt = Boolean(panel.prompt.trim());

  return html`
    <section class="island scene-fields" aria-label=${`Isian panel ${panel.title || 'Tanpa judul'}`}>
      <div class="field">
        <label class="field-label" for=${titleInputId}>Judul panel</label>
        <input
          id=${titleInputId}
          class="input"
          type="text"
          maxlength="120"
          value=${panel.title}
          onInput=${edit('title')}
        />
      </div>
      <div class="field">
        <div class="field-head">
          <label class="field-label" for=${promptId}>Prompt visual</label>
          <span class="field-hint numeric">${panel.prompt.length} / ${PROMPT_LIMIT}</span>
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
      ${connected && settings.model ? html`<${PanelEstimate} settings=${settings} ratio=${ratio} />` : null}
      <div class="button-row">
        <button
          type="button"
          class="button button-generate scene-generate"
          disabled=${isBusy(panel) || !hasPrompt}
          onClick=${() => openDialog({ type: 'generate', panelIds: [panel.id] })}
        >
          <${Icon} name="paper-plane-tilt" />${panel.images.length ? 'Generate versi baru' : 'Generate gambar'}
        </button>
        ${!hasPrompt ? html`<span class="field-hint">Isi prompt dulu.</span>` : null}
      </div>
    </section>
  `;
}

export function SceneView() {
  const { project, selectedSceneId, selectedPanelId, topview } = useStore();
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
  // store sudah mengganti pilihan yang hilang; cadangan ini untuk render sebelum itu terjadi.
  const panelIndex = Math.max(0, scene.panels.findIndex((item) => item.id === selectedPanelId));
  const panel = scene.panels[panelIndex] || null;
  const { settings } = project;
  const ratios = currentModel()?.enums.aspectRatio || FALLBACK_RATIOS;
  const ratio = panel?.aspectRatio || settings.aspectRatio;

  return html`
    <div class="zones scene-zones">
      <div class="zone-main scene-main">
        <h1 class="visually-hidden">Scene</h1>
        <${ScenePicker} scenes=${scenes} selectedId=${scene.id} />
        ${panel
          ? html`
              <${PanelSwitch} scene=${scene} panelId=${panel.id} />
              <${PanelViewer} key=${`v-${panel.id}`} scene=${scene} panel=${panel} index=${panelIndex} ratio=${ratio} />
              <${PanelFields}
                key=${`f-${panel.id}`}
                panel=${panel}
                ratio=${ratio}
                defaultRatio=${settings.aspectRatio}
                ratios=${ratios}
                settings=${settings}
                connected=${topview.connected}
              />
            `
          : html`
              <div class="empty">
                <p class="prose">
                  Scene ini belum punya panel. Satu panel berisi satu prompt dan gambar hasilnya.
                </p>
                <button type="button" class="button" onClick=${() => addAndSelect(scene.id)}>
                  Tambah panel pertama
                </button>
              </div>
            `}
      </div>
      <div class="zone-side scene-side">
        <${SceneForm} key=${scene.id} scene=${scene} index=${index} total=${scenes.length} />
      </div>
    </div>
  `;
}
