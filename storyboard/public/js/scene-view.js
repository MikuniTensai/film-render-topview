import { html, useMemo, useState } from '/vendor/preact-htm.js';
import {
  addClip,
  addPanel,
  addScene,
  attempt,
  currentModel,
  deletePanel,
  deleteScene,
  editPanel,
  editScene,
  findScene,
  loadModels,
  modelName,
  moveScene,
  openDialog,
  selectClip,
  selectPanel,
  useStore,
} from './store.js';
import { cssAspect, formatTime, pad2, parametersLabel } from './ui.js';
import { Frame, JobError, LockedModel, ModelPicker, Rail, RailButton, ScenePicker, Versions, activeImage, isBusy } from './komponen.js';
import { Icon } from './icons.js';
import { Estimate } from './settings-view.js';
import { LogMini } from './log-view.js';
import { ReviewView, SceneClaude, lyricsLabel } from './claude-view.js';
import { PanelAssets, pickAssets } from './aset-view.js';
import { MentionPrompt } from './mention-view.js';
import { ClipFields, ClipViewer, DurationSummary, askDeleteClip } from './video-view.js';
import { CODEX_MODEL, panelModelExtras } from './model-groups.js';
import { FrameMarks, TandaiEntry, TandaiNote, TandaiView } from './tandai-view.js';
import { activeMarkJob, markCaption } from './tandai.js';
import { ArrangeNote, SceneSong } from './scene-lagu-view.js';

const PROMPT_LIMIT = 3500;
const FALLBACK_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4'];

export function askDeleteScene(scene) {
  const imageCount = scene.panels.reduce((sum, panel) => sum + panel.images.length, 0);
  const clips = scene.clips || [];
  const videoCount = clips.reduce((sum, clip) => sum + clip.videos.length, 0);
  // Yang dibuat dengan kredit ditulis paling akhir, tepat sebelum keterangan kreditnya; klip yang belum
  // punya video bukan hasil kredit, jadi ditulis sebelum gambar.
  const parts = [`${scene.panels.length} panel`];
  if (clips.length && !videoCount) parts.push(`${clips.length} klip video`);
  if (imageCount) parts.push(`${imageCount} gambar`);
  if (videoCount) parts.push(`${clips.length} klip video`);
  const what = parts.length > 1 ? `Scene, ${parts.slice(0, -1).join(', ')}, dan ${parts.at(-1)}nya` : `Scene dan ${parts[0]}nya`;
  const files = [imageCount && 'gambar', videoCount && 'video'].filter(Boolean).join(' dan ');
  openDialog({
    type: 'confirm',
    title: `Hapus scene "${scene.title || 'Tanpa judul'}"?`,
    body: files
      ? `${what} (dibuat dengan kredit) dikeluarkan dari proyek. Berkas ${files} dipindah ke folder trash proyek.`
      : `${what} dihapus dari proyek.`,
    confirmLabel: 'Hapus scene',
    onConfirm: () => deleteScene(scene.id),
  });
}

/**
 * Hapus scene di baris sendiri paling bawah, bukan di sebelah Naikkan dan Turunkan: Ay pernah menghapus
 * scene bergambar karena tombolnya bersebelahan (25 Nov 2026).
 */
export function SceneFormActions({ scene, index, total }) {
  return html`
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
    </div>
    <div class="button-row delete-row">
      <button type="button" class="button button-danger" disabled=${scene.panels.some(isBusy)} onClick=${() => askDeleteScene(scene)}>
        Hapus scene
      </button>
    </div>
  `;
}

function SceneForm({ scene, index, total, videoType }) {
  const edit = (key) => (event) => editScene(scene.id, { [key]: event.target.value });
  const lyricsOptional = lyricsLabel(videoType) !== lyricsLabel('mv');

  // Isian scene hanya terbuka sendiri saat punya kolom sendiri (1240px ke atas).
  // Di bawah itu ia dilipat dulu supaya panel gambar (pekerjaan utama di halaman ini)
  // terlihat tanpa menggulir jauh.
  const [open, setOpen] = useState(() => window.matchMedia('(min-width: 1240px)').matches);
  const heading = `Scene ${pad2(index + 1)} dari ${pad2(total)}`;

  return html`
    <details class="island scene-form" open=${open} onToggle=${(event) => setOpen(event.target.open)}>
      <summary class="scene-form-summary">
        <h2 class="slate">${heading}</h2>
        <span class="meta">Judul, konsep, lirik, dan catatan adegan</span>
      </summary>
      <div class="scene-form-body">
      <label class="field">
        <span class="field-label">Judul scene</span>
        <input class="input" type="text" maxlength="120" value=${scene.title} onInput=${edit('title')} />
      </label>
      <label class="field">
        <span class="field-label">Konsep</span>
        <textarea class="textarea" rows="3" maxlength="2000" value=${scene.concept ?? ''} onInput=${edit('concept')}></textarea>
      </label>
      <label class="field">
        <span class="field-label">${lyricsLabel(videoType)}</span>
        <textarea class="textarea" rows="5" maxlength="4000" value=${scene.lyrics} onInput=${edit('lyrics')}></textarea>
        ${lyricsOptional ? html`<span class="field-hint">Boleh kosong.</span>` : null}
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
      <${SceneClaude} scene=${scene} />
      <${SceneFormActions} scene=${scene} index=${index} total=${total} />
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

/** Di bawah 860px DAFTAR SCENE tidak tampil, jadi panel dan klip dipilih dari deretan tombol ini. */
function PanelSwitch({ scene, panelId, clipId }) {
  const clips = scene.clips || [];
  return html`
    <div class="panel-switch" role="group" aria-label="Pilih panel atau klip">
      ${scene.panels.length > 1 || clips.length
        ? scene.panels.map(
            (panel, index) => html`
              <button
                key=${panel.id}
                type="button"
                class="button"
                aria-pressed=${!clipId && panel.id === panelId ? 'true' : 'false'}
                title=${panel.title || 'Tanpa judul'}
                onClick=${() => selectPanel(panel.id)}
              >
                Panel ${pad2(index + 1)}
              </button>
            `,
          )
        : null}
      ${clips.map(
        (clip, index) => html`
          <button
            key=${clip.id}
            type="button"
            class="button"
            aria-pressed=${clip.id === clipId ? 'true' : 'false'}
            title=${clip.title || 'Tanpa judul'}
            onClick=${() => selectClip(clip.id)}
          >
            <${Icon} name="film-slate" />Klip ${pad2(index + 1)}
          </button>
        `,
      )}
      <button type="button" class="button" onClick=${() => attempt(() => addClip(scene.id))}><${Icon} name="plus" />Tambah klip</button>
    </div>
  `;
}

// Fungsi aksi dipakai tombol teks (di bawah 1240px) dan rel (1240px ke atas), supaya keduanya tidak menyimpang.
const waitingPanels = (scene) => scene.panels.filter((item) => !item.images.length && !isBusy(item) && item.prompt.trim());
const generateWaiting = (waiting) => openDialog({ type: 'generate', panelIds: waiting.map((item) => item.id) });
export const askDeletePanel = (panel) =>
  openDialog({
    type: 'confirm',
    title: `Hapus panel "${panel.title || 'Tanpa judul'}"?`,
    body: panel.images.length
      ? `Panel dan ${panel.images.length} gambarnya (dibuat dengan kredit) dikeluarkan dari proyek. Berkas gambar dipindah ke folder trash proyek.`
      : 'Panel ini dihapus dari proyek.',
    confirmLabel: 'Hapus panel',
    onConfirm: () => deletePanel(panel.id),
  });

/** Aksi scene dan panel sebagai tombol teks; di 1240px ke atas disembunyikan CSS karena rel mengambil alih. */
export function PanelActions({ scene }) {
  const waiting = waitingPanels(scene);
  return html`
    <div class="button-row scene-actions">
      ${waiting.length > 1
        ? html`
            <button type="button" class="button" onClick=${() => generateWaiting(waiting)}>
              <${Icon} name="stack" />Generate ${waiting.length} panel kosong
            </button>
          `
        : null}
      <button type="button" class="button" onClick=${() => addAndSelect(scene.id)}>
        <${Icon} name="plus-square" />Tambah panel
      </button>
    </div>
  `;
}

/** Hapus panel di baris sendiri di ujung isian panel, terpisah dari Tambah panel; di 1240px ke atas rel yang memuatnya. */
export function PanelDelete({ panel }) {
  return html`
    <div class="button-row scene-actions delete-row">
      <button type="button" class="button button-danger" disabled=${isBusy(panel)} onClick=${() => askDeletePanel(panel)}>
        <${Icon} name="trash" />Hapus panel
      </button>
    </div>
  `;
}

/** Rel Scene tanpa aksen (SPEK 2.3): aksen Generate ada di pulau isian, dekat prompt dan perkiraan biaya. */
function SceneRail({ scene, panel, clip }) {
  const waiting = waitingPanels(scene);
  const busy = panel && isBusy(panel);
  return html`
    <${Rail} label="Aksi scene, panel, dan klip">
      <${RailButton} icon="plus-square" label="Tambah panel" onClick=${() => addAndSelect(scene.id)} />
      <${RailButton} icon="film-slate" label="Tambah klip" onClick=${() => attempt(() => addClip(scene.id))} />
      ${clip
        ? html`<${RailButton}
            icon="trash"
            label=${isBusy(clip) ? 'Hapus klip: tunggu klipnya selesai dibuat' : 'Hapus klip'}
            danger
            end
            disabled=${isBusy(clip)}
            onClick=${() => askDeleteClip(clip)}
          />`
        : null}
      ${waiting.length > 1
        ? html`<${RailButton}
            icon="stack"
            label=${`Generate ${waiting.length} panel kosong`}
            onClick=${() => generateWaiting(waiting)}
          />`
        : null}
      ${panel ? html`<${RailButton} icon="stack" label="Pilih aset" onClick=${() => pickAssets(panel.id)} />` : null}
      ${panel
        ? html`<${RailButton}
            icon="trash"
            label=${busy ? 'Hapus panel: tunggu gambarnya selesai dibuat' : 'Hapus panel'}
            danger
            end
            disabled=${busy}
            onClick=${() => askDeletePanel(panel)}
          />`
        : null}
    <//>
  `;
}

function PanelViewer({ scene, panel, index, ratio }) {
  const image = activeImage(panel);
  const titleId = `panel-title-${panel.id}`;
  return html`
    <section class="island scene-viewer" aria-labelledby=${titleId}>
      <div class="island-head">
        <span class="slate">Panel ${pad2(index + 1)}</span>
        <h2 id=${titleId} class="viewer-title">${panel.title || 'Tanpa judul'}</h2>
      </div>
      <${PanelActions} scene=${scene} />
      <div class="scene-viewer-frame" style=${{ width: `min(100%, calc(40dvh * ${cssAspect(ratio)}))` }}>
        <${Frame}
          scene=${scene}
          panel=${panel}
          ratio=${ratio}
          onOpen=${() => openDialog({ type: 'image', panelId: panel.id, imageId: image.id })}
          cover=${activeMarkJob(panel) ? html`<${FrameMarks} panel=${panel} image=${image} ratio=${ratio} />` : null}
        />
      </div>
      <${JobError} panel=${panel} />
      <${TandaiNote} panel=${panel} />
      ${image
        ? html`
            <p class="frame-caption slate numeric">
              <span>${image.modelName} · ${parametersLabel(image.parameters)}${markCaption(panel, image)}</span>
              <span>${formatTime(image.createdAt)}</span>
            </p>
          `
        : null}
      <${Versions} panel=${panel} />
      <${TandaiEntry} panel=${panel} />
    </section>
  `;
}

function PanelFields({ project, scene, panel, ratio, defaultRatio, ratios, settings, connected, models }) {
  const projectModelName = modelName(settings.model) || 'belum dipilih';
  const pinnedModels = useMemo(() => [panel.model, settings.model], [panel.id, models.list]); // beku, lihat ModelPicker
  const edit = (key) => (event) => editPanel(panel.id, { [key]: event.target.value });
  const ratioOptions = panel.aspectRatio && !ratios.includes(panel.aspectRatio) ? [panel.aspectRatio, ...ratios] : ratios;
  const titleInputId = `panel-title-input-${panel.id}`;
  const promptId = `panel-prompt-${panel.id}`;
  const hasPrompt = Boolean(panel.prompt.trim());
  const isCodex = panel.model === CODEX_MODEL;
  const modelExtras = panelModelExtras(panel.model, models.list, `Ikut proyek (${projectModelName})`, modelName);
  const pickModel = (value) => editPanel(panel.id, { model: value || null });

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
      <${MentionPrompt} project=${project} panel=${panel} id=${promptId} limit=${PROMPT_LIMIT} />
      <${PanelAssets} project=${project} scene=${scene} panel=${panel} />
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
      ${models.list.length
        ? html`
            <div class="field">
              <label class="field-label" for=${`panel-model-${panel.id}`}>Model gambar</label>
              <${ModelPicker}
                id=${`panel-model-${panel.id}`}
                label="Model gambar"
                value=${panel.model || ''}
                onChange=${pickModel}
                list=${models.list}
                pinned=${pinnedModels}
                note=${(item) => (item.tasks?.image_edit ? '' : 'hanya teks')}
                extras=${modelExtras}
                describedBy=${isCodex ? null : `panel-model-${panel.id}-hint`}
              />
              ${isCodex
                ? null
                : html`<span id=${`panel-model-${panel.id}-hint`} class="field-hint">
                    Daftar dari Topview, ${models.list.length} model, dikelompokkan per keluarga. Ketik untuk mencari, mis.
                    "seedream" atau "5.5". Model bertanda "hanya teks" tidak menerima gambar aset sebagai acuan. Rasio, resolusi,
                    dan kualitas tetap dari Pengaturan proyek, disesuaikan ke pilihan model ini di dialog Generate.
                  </span>`}
            </div>
          `
        : html`<${LockedModel}
            id=${`panel-model-${panel.id}`}
            label="Model gambar"
            extras=${modelExtras}
            selected=${panel.model || ''}
            onChange=${pickModel}
            connected=${connected}
            hasCanvas=${Boolean(settings.canvasId)}
            status=${models.status}
            error=${models.error}
            onRetry=${() => loadModels({ refresh: true })}
          />`}
      ${isCodex
        ? html`<p class="prose">
            Gambar dibuat Codex di PC ini dengan prompt dan gambar aset panel ini. Tanpa kredit Topview: yang terpakai jatah
            Codex. Rasio diminta ke Codex, ukuran akhirnya mengikuti ukuran yang tersedia di Codex.
          </p>`
        : connected && settings.model
        ? html`<${Estimate} settings=${{ ...settings, model: panel.model || settings.model }} ratio=${ratio} />`
        : null}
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
      <${PanelDelete} panel=${panel} />
    </section>
  `;
}

export function SceneView() {
  const { project, selectedSceneId, selectedPanelId, selectedClipId, topview, review, models, videoModels, tandai } = useStore();
  const scenes = project.scenes;

  // Layar tinjau draf mengambil zona tengah sampai kolom kanan (mockup layar 9).
  if (review) return html`<${ReviewView} />`;

  if (!scenes.length) {
    return html`
      <div class="view">
        <div class="empty">
          <h1 class="section-title">Belum ada scene</h1>
          <p class="prose">Scene mewakili satu bagian lagu. Tiap scene berisi panel gambar.</p>
          <button type="button" class="button" onClick=${() => attempt(addScene)}>Tambah scene pertama</button>
          <${ArrangeNote} />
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
  const clipIndex = (scene.clips || []).findIndex((item) => item.id === selectedClipId);
  const clip = clipIndex >= 0 ? scene.clips[clipIndex] : null;

  // Mode Tandai mengambil zona tengah sampai kolom kanan, seperti layar tinjau draf (mockup Tandai v1, keputusan visual 1).
  if (panel && !clip && tandai.open?.panelId === panel.id) return html`<${TandaiView} key=${panel.id} scene=${scene} panel=${panel} />`;

  return html`
    <div class="zones scene-zones">
      <div class="zone-main scene-main">
        <h1 class="visually-hidden">Scene</h1>
        <${ScenePicker} scenes=${scenes} selectedId=${scene.id} />
        ${clip
          ? html`
              <${PanelSwitch} scene=${scene} panelId=${panel?.id} clipId=${clip.id} />
              <${ClipViewer} key=${`cv-${clip.id}`} scene=${scene} clip=${clip} index=${clipIndex} />
              <${ClipFields}
                key=${`cf-${clip.id}`}
                project=${project}
                scene=${scene}
                clip=${clip}
                videoModels=${videoModels}
                connected=${topview.connected}
              />
            `
          : panel
          ? html`
              <${PanelSwitch} scene=${scene} panelId=${panel.id} />
              <${PanelViewer} key=${`v-${panel.id}`} scene=${scene} panel=${panel} index=${panelIndex} ratio=${ratio} />
              <${PanelFields}
                key=${`f-${panel.id}`}
                project=${project}
                scene=${scene}
                models=${models}
                panel=${panel}
                ratio=${ratio}
                defaultRatio=${settings.aspectRatio}
                ratios=${ratios}
                settings=${settings}
                connected=${topview.connected}
              />
            `
          : html`
              <${PanelSwitch} scene=${scene} />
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
        <${SceneSong} key=${`song-${scene.id}`} scene=${scene} />
        <${SceneForm}
          key=${scene.id}
          scene=${scene}
          index=${index}
          total=${scenes.length}
          videoType=${project.brief?.videoType}
        />
        <${DurationSummary} />
        <${LogMini} />
      </div>
      <${SceneRail} scene=${scene} panel=${clip ? null : panel} clip=${clip} />
    </div>
  `;
}
