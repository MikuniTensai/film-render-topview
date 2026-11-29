import { html, useEffect, useMemo, useRef, useState } from '/vendor/preact-htm.js';
import {
  addClip,
  addSubClips,
  addPanel,
  addPanelsFromClaude,
  addScene,
  applySceneCommand,
  attempt,
  cancelJob,
  composeSubSheet,
  currentModel,
  deletePanel,
  deleteScene,
  editPanel,
  editScene,
  findPanel,
  findScene,
  loadModels,
  markJobSeen,
  modelName,
  moveScene,
  notify,
  openDialog,
  panelPolishJob,
  projectAssets,
  sceneCommandJob,
  scenePanelsJob,
  selectClip,
  selectPanel,
  startPanelPolishJob,
  startSceneCommandJob,
  startScenePanelsJob,
  useStore,
} from './store.js';
import { syncAssetIds, toDisplay } from './mention.js';
import { cssAspect, formatTime, pad2, parametersLabel } from './ui.js';
import { Frame, JobError, LockedModel, ModelPicker, Rail, RailButton, ScenePicker, Versions, activeImage, isBusy, sheetCaption } from './komponen.js';
import { Icon } from './icons.js';
import { askDeleteImage } from './dialogs.js';
import { barsCaption, barsProblem } from './versi.js';
import { Similarity } from './kemiripan-view.js';
import { VariantPicker } from './varian-view.js';
import { Estimate } from './settings-view.js';
import { LogMini } from './log-view.js';
import { ClaudeError, DiffBoxes, ReviewView, RunBox, SceneClaude, lyricsLabel } from './claude-view.js';
import { PanelAssets, pickAssets } from './aset-view.js';
import { MentionPrompt } from './mention-view.js';
import { ClipFields, ClipViewer, DurationSummary, askDeleteClip } from './video-view.js';
import { CODEX_MODEL, panelModelExtras } from './model-groups.js';
import { FrameMarks, TandaiEntry, TandaiNote, TandaiView } from './tandai-view.js';
import { activeMarkJob, markCaption } from './tandai.js';
import { ArrangeNote, SceneSong } from './scene-lagu-view.js';
import { SHEET_FRAMES_MAX, SUB_DEPTH_MAX, SUB_PANELS_MIN, childrenOf, depthOf, descendantIds, panelCode, sheetSource, subSheetNotice, subSheetSource } from './pohon.js';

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
            (panel) => html`
              <button
                key=${panel.id}
                type="button"
                class="button"
                aria-pressed=${!clipId && panel.id === panelId ? 'true' : 'false'}
                title=${panel.title || 'Tanpa judul'}
                onClick=${() => selectPanel(panel.id)}
              >
                Panel ${panelCode(scene.panels, panel.id)}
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
      ${scene.panels
        .filter((panel) => panel.images.find((image) => image.id === panel.activeImageId)?.storyboard)
        .map(
          (panel) => html`<button key=${`sub-${panel.id}`} type="button" class="button" onClick=${() => attempt(() => addSubClips(scene.id, panel.id))}>
            <${Icon} name="stack" />Buat klip per sub: Panel ${panelCode(scene.panels, panel.id)}
          </button>`,
        )}
    </div>
  `;
}

// Fungsi aksi dipakai tombol teks (di bawah 1240px) dan rel (1240px ke atas), supaya keduanya tidak menyimpang.
// Pulau Tambah adegan ada di bawah isian panel; tombol di dekat Tambah panel membawa fokus ke sana.
const goToAdegan = (sceneId) => {
  const section = document.getElementById(`adegan-claude-${sceneId}-judul`)?.closest('section');
  section?.scrollIntoView({ block: 'start' });
  section?.querySelector('select, button')?.focus();
};
const goToSub = (panelId) => {
  const section = document.getElementById(`sub-claude-${panelId}-pulau`);
  section?.scrollIntoView({ block: 'start' });
  section?.querySelector('select, button')?.focus();
};
// Sub adegan tidak ikut: gambarnya datang dari potongan lembar induk (kontrak-sub-adegan.md bagian 4), bukan pesanan sendiri.
const waitingPanels = (scene) => scene.panels.filter((item) => !item.parentId && !item.images.length && !isBusy(item) && item.prompt.trim());
const generateWaiting = (waiting) => openDialog({ type: 'generate', panelIds: waiting.map((item) => item.id) });

/** Jumlah sub adegan dan gambar yang ikut terhapus bersama panel ini. */
export function deleteCounts(scene, panel) {
  const subs = descendantIds(scene.panels, panel.id).map((id) => scene.panels.find((item) => item.id === id));
  return { subs: subs.length, images: [panel, ...subs].reduce((sum, item) => sum + item.images.length, 0) };
}

export const askDeletePanel = (panel) => {
  const scene = findPanel(panel.id)?.scene;
  const { subs, images } = scene ? deleteCounts(scene, panel) : { subs: 0, images: panel.images.length };
  const what = subs ? `Panel, ${subs} sub adegannya,` : 'Panel';
  openDialog({
    type: 'confirm',
    title: `Hapus panel "${panel.title || 'Tanpa judul'}"${subs ? ` dan ${subs} sub adegannya` : ''}?`,
    body: images
      ? `${what} dan ${images} gambarnya (dibuat dengan kredit) dikeluarkan dari proyek. Berkas gambar dipindah ke folder trash proyek.`
      : `${subs ? `Panel dan ${subs} sub adegannya` : 'Panel ini'} dihapus dari proyek.`,
    confirmLabel: subs ? 'Hapus panel dan sub adegannya' : 'Hapus panel',
    onConfirm: () => deletePanel(panel.id),
  });
};

/** Aksi scene dan panel sebagai tombol teks; di 1240px ke atas disembunyikan CSS karena rel mengambil alih. */
export function PanelActions({ scene, panel = null }) {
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
      <button type="button" class="button" onClick=${() => goToAdegan(scene.id)}>
        <${Icon} name="file-text" />Tambah adegan dengan Claude
      </button>
      ${panel
        ? html`<button type="button" class="button" onClick=${() => goToSub(panel.id)}>
            <${Icon} name="stack" />Buat sub adegan
          </button>`
        : null}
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
      ${panel ? html`<${RailButton} icon="file-text" label="Tambah adegan dengan Claude" onClick=${() => goToAdegan(scene.id)} />` : null}
      ${panel ? html`<${RailButton} icon="stack" label="Buat sub adegan panel ini" onClick=${() => goToSub(panel.id)} />` : null}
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

/**
 * Hapus versi yang sedang ditampilkan (gambar aktif), di sebelah tombol Tandai: untuk membuang hasil generate yang tidak
 * dipakai. Selalu lewat dialog konfirmasi; mati selama panel membuat gambar.
 */
export function DeleteVersion({ panel }) {
  const image = activeImage(panel);
  if (!image) return null;
  return html`
    <button type="button" class="button button-danger" disabled=${isBusy(panel)} onClick=${() => askDeleteImage(panel.id, image.id)}>
      <${Icon} name="trash" />Hapus versi ini
    </button>
  `;
}

function PanelViewer({ scene, panel, ratio }) {
  const image = activeImage(panel);
  const latest = panel.images.at(-1);
  // Varian lembar punya pemilihnya sendiri di bawah (VariantPicker), jadi catatan "lembar terbaru" tidak dipakai untuknya.
  const latestSheet = latest?.storyboard && !latest.variantOf ? latest : null;
  const titleId = `panel-title-${panel.id}`;
  return html`
    <section class="island scene-viewer" aria-labelledby=${titleId}>
      <div class="island-head">
        <span class="slate">Panel ${panelCode(scene.panels, panel.id)}</span>
        <h2 id=${titleId} class="viewer-title">${panel.title || 'Tanpa judul'}</h2>
      </div>
      <${PanelActions} scene=${scene} panel=${panel} />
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
              <span>${image.modelName} · ${parametersLabel(image.parameters)}${markCaption(panel, image)}${sheetCaption(image)}${barsCaption(image)}</span>
              <span>${formatTime(image.createdAt)}</span>
            </p>
            ${barsProblem(image) ? html`<p class="meta" data-testid="bar-note">${barsProblem(image)}</p>` : null}
            <${Similarity} panel=${panel} image=${image} />
          `
        : null}
      ${latestSheet && latestSheet !== image
        ? html`<p class="meta" data-testid="sheet-note">
            Lembar storyboard terbaru ada di versi ${panel.images.indexOf(latestSheet) + 1}, bertanda "Lembar" di deretan versi.
            Gambar aktif panel ini tidak diganti.
          </p>`
        : null}
      <${Versions} panel=${panel} />
      <${TandaiEntry} panel=${panel} extra=${html`<${DeleteVersion} panel=${panel} />`} />
      <${VariantPicker} scene=${scene} panel=${panel} />
    </section>
  `;
}

/**
 * Sempurnakan Judul panel dan Prompt visual dengan Claude (kontrak-mention-wajah bagian 10), pola StyleClaude di Musik:
 * draf hanya di job, Ay melihat sebelum dan sesudah, lalu "Pakai" menyimpan lewat PATCH panels/<pid>.
 */
function PanelClaude({ scene, panel }) {
  const { claudeSeen } = useStore();
  const job = panelPolishJob(panel.id);
  const [commanding, setCommanding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const act = async (work) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (err) {
      setProblem(err);
    }
    setBusy(false);
  };
  const empty = !panel.title.trim() && !panel.prompt.trim();
  const hintId = `panel-claude-${panel.id}-hint`;
  const start = () =>
    act(async () => {
      if (job) markJobSeen(job.id);
      await startPanelPolishJob(panel.id);
    });
  const startId = `panel-claude-${panel.id}-mulai`;
  // Tombol yang ditekan hilang bersama bagian tinjau. Tombol Sempurnakan dan isian Prompt visual tetap elemen yang sama
  // sesudah digambar ulang, jadi fokus dipindah sebelum bagian tinjau ditutup.
  const focusOn = (id) => (document.getElementById(id) || document.getElementById(`panel-prompt-${panel.id}`))?.focus();
  const close = () => {
    focusOn(startId);
    markJobSeen(job.id);
  };
  const shown = (stored) => toDisplay(stored, projectAssets()).text;
  const use = () => {
    const { title, prompt } = job.result;
    // Sama dengan isian Prompt visual: aset yang baru disebut langsung tampil di daftar aset panel.
    focusOn(`panel-prompt-${panel.id}`);
    panel.assetIds = syncAssetIds(panel.assetIds, panel.prompt, prompt);
    editPanel(panel.id, { title, prompt });
    markJobSeen(job.id);
    notify('info', 'Judul panel dan Prompt visual diganti tulisan Claude.');
  };

  const problemBlock = !problem
    ? null
    : problem.code === 'busy'
      ? html`
          <div class="message" role="alert">
            <p>Claude masih mengerjakan permintaan lain. Tunggu sampai selesai, atau batalkan permintaan itu.</p>
            <div class="button-row job-actions">
              <button type="button" class="button" onClick=${() => act(() => cancelJob(problem.data?.jobId))}>Batalkan permintaan itu</button>
            </div>
          </div>
        `
      : html`<p class="message message-error" role="alert">${problem.message}</p>`;

  const commandJob = sceneCommandJob(scene.id);
  const commandOpen = commanding || Boolean(commandJob && (commandJob.status === 'running' || !claudeSeen[commandJob.id]));
  const openerId = `perintah-${scene.id}-buka`;
  const closeCommand = () => {
    setCommanding(false);
    // Tombol pembuka baru aktif lagi sesudah layar digambar ulang.
    setTimeout(() => document.getElementById(openerId)?.focus());
  };
  const command = html`<${SceneCommand} scene=${scene} panel=${panel} open=${commanding} onClose=${closeCommand} />`;

  if (job?.status === 'running') {
    return html`
      <div class="lirik-claude">
        <${RunBox} title="Claude sedang menyempurnakan judul dan prompt" since=${job.startedAt}>
          <p class="meta">Claude membaca isian saat tombol ditekan. Bila kamu mengetik selama menunggu, draf tidak bisa dipakai tanpa menulis ulang. Batas waktu ${Math.round(job.timeoutMs / 60000)} menit.</p>
        <//>
        <div class="button-row">
          <button type="button" class="button" disabled=${busy} onClick=${() => act(() => cancelJob(job.id))}>
            ${busy ? 'Membatalkan…' : 'Batalkan penulisan'}
          </button>
        </div>
        ${problemBlock}
        ${command}
      </div>
    `;
  }

  const fresh = job && !claudeSeen[job.id] ? job : null;
  const drafted = fresh?.status === 'done' ? fresh.result : null;
  // Ketikan selama Claude menulis tidak ditimpa diam-diam; pola sama dengan ClipClaude di video-view.js.
  const stale = Boolean(drafted) && drafted.basePrompt !== undefined && (drafted.basePrompt !== panel.prompt || drafted.baseTitle !== panel.title);
  const tagged = drafted ? drafted.added.map((id) => projectAssets().find((asset) => asset.id === id)?.name).filter(Boolean) : [];
  const review = drafted
    ? html`
        <section class="lirik-claude" aria-labelledby=${`panel-claude-${panel.id}-judul`}>
          <h3 id=${`panel-claude-${panel.id}-judul`} class="field-label">Tulisan Claude, periksa dulu</h3>
          <${DiffBoxes} current=${panel.title} proposed=${drafted.title} labels=${['Judul, sekarang', 'Judul, tulisan Claude']} />
          <${DiffBoxes}
            current=${shown(panel.prompt)}
            proposed=${shown(drafted.prompt)}
            labels=${['Prompt visual, sekarang', 'Prompt visual, tulisan Claude']}
          />
          ${tagged.length
            ? html`<p class="meta">Claude menandai ${tagged.map((name) => `@${name}`).join(', ')}. Asetnya ikut dipilih di panel ini saat draf dipakai.</p>`
            : null}
          ${drafted.notes.map((note) => html`<p class="ref-state" key=${note}><${Icon} name="warning" /><span>${note}</span></p>`)}
          ${stale
            ? html`<p class="message" role="status">Judul panel atau Prompt visual sudah berubah sejak Claude mulai menulis, jadi draf ini tidak bisa dipakai tanpa menimpa ketikanmu. Tulis ulang dengan Claude, atau buang draf.</p>`
            : html`<p class="meta">Memakai draf mengganti kedua isian sekaligus. Aplikasi tidak menyimpan teks lamanya.</p>`}
          <div class="button-row">
            <button type="button" class="button" disabled=${busy} onClick=${close}>Buang draf</button>
            <button type="button" class="button" disabled=${busy || stale} onClick=${use}>Pakai tulisan Claude</button>
          </div>
        </section>
      `
    : null;

  const finished =
    fresh && (fresh.status === 'failed' || fresh.status === 'cancelled')
      ? fresh.status === 'cancelled'
        ? html`<p class="message" role="status">Penulisan dibatalkan. Judul panel dan Prompt visual tidak berubah.</p>`
        : html`<${ClaudeError} error=${fresh.error} context="panel" timeoutMs=${fresh.timeoutMs} onRetry=${empty ? null : start}>
            <button type="button" class="button" onClick=${close}>Tutup</button>
          <//>`
      : null;

  return html`
    <div class="lirik-claude">
      ${review}
      ${finished}
      <div class="button-row">
        <button id=${startId} type="button" class="button" disabled=${busy || empty} aria-describedby=${hintId} onClick=${start}>
          ${busy ? 'Memulai…' : drafted ? 'Tulis ulang dengan Claude' : 'Sempurnakan dengan Claude'}
        </button>
        <button
          id=${openerId}
          type="button"
          class="button"
          aria-expanded=${commandOpen}
          aria-controls=${`perintah-${scene.id}`}
          disabled=${commandOpen}
          onClick=${() => setCommanding(true)}
        >
          Perintah ke Claude
        </button>
      </div>
      <p id=${hintId} class="meta">
        ${empty
          ? 'Isi Judul panel atau Prompt visual dulu supaya Claude punya bahan.'
          : 'Claude membaca Judul panel dan Prompt visual di atas beserta konteks scene, lalu menandai karakter yang muncul dengan @. Hasilnya draf yang kamu tinjau dulu, dan tidak memotong kredit Topview.'}
      </p>
      ${problemBlock}
      ${command}
    </div>
  `;
}

const COMMAND_MAX = 1000; // sama dengan SCENE_COMMAND_MAX di server/claude-content.mjs

/**
 * Letak adegan baru dengan nomor pohonnya, aturan POST panel-plan: `under` = sub terakhir panel itu, sesudah sebuah sub =
 * sub sejajarnya, sesudah panel utama atau di akhir = panel utama. `before` = tambahan lebih awal di tempat yang sama.
 */
function placeOf(scene, op, before) {
  const code = (id) => panelCode(scene.panels, id);
  if (op.under) return `Sub baru ${code(op.under)}.${childrenOf(scene.panels, op.under).length + before + 1} di bawah Panel ${code(op.under)}`;
  if (!op.after) return 'Panel utama baru di akhir scene';
  const anchor = scene.panels.find((panel) => panel.id === op.after);
  const at = childrenOf(scene.panels, anchor.parentId ?? null).indexOf(anchor) + before + 2;
  if (anchor.parentId) return `Sub baru ${code(anchor.parentId)}.${at} di bawah Panel ${code(anchor.parentId)}, sesudah ${code(anchor.id)}`;
  return `Panel utama baru ${String(at).padStart(2, '0')}, sesudah Panel ${code(anchor.id)}`;
}

/**
 * Operasi rencana perintah yang bisa diterapkan sekarang; `blocked` berisi alasan bila tidak. `openId`: panel yang dibuka
 * saat perintah dikirim (`open` pada operasinya). Tambah membawa `where`, letaknya dengan nomor pohon.
 */
export function commandItems(scene, result, openId = null) {
  const number = (id) => panelCode(scene.panels, id);
  const placed = new Map(); // tempat tambah -> jumlah tambahan sebelumnya di sana
  const items = result.operations.map((op, index) => {
    const panel = op.panelId ? scene.panels.find((item) => item.id === op.panelId) : null;
    let blocked = null;
    let where = null;
    if (op.type !== 'tambah' && !panel) blocked = 'Panel ini sudah tidak ada di scene.';
    else if (op.type === 'hapus' && isBusy(panel)) blocked = 'Panel ini sedang membuat gambar, jadi belum bisa dihapus.';
    else if (op.type === 'tambah' && op.after && !number(op.after)) blocked = 'Panel acuannya sudah tidak ada di scene.';
    else if (op.type === 'tambah' && op.under && !number(op.under)) blocked = 'Panel induknya sudah tidak ada di scene.';
    else if (op.type === 'tambah') {
      const spot = op.under ? `sub:${op.under}` : `after:${op.after}`;
      where = placeOf(scene, op, placed.get(spot) || 0);
      placed.set(spot, (placed.get(spot) || 0) + 1);
    }
    const open = Boolean(panel && panel.id === openId);
    return { ...op, key: String(index), panel, number: panel ? number(panel.id) : null, open, where, blocked };
  });
  if (result.order) {
    const lost = result.order.some((id) => !number(id));
    items.push({ type: 'urutan', key: 'urutan', order: result.order, blocked: lost ? 'Ada panel yang sudah tidak ada di scene.' : null });
  }
  return items;
}

/** Badan POST panel-plan dan daftar hapus dari operasi yang dicentang. */
export function commandPlan(items) {
  const edits = items
    .filter((item) => item.type === 'ubah')
    .map(({ panelId, title, prompt }) => ({ panelId, ...(title === null ? {} : { title }), ...(prompt === null ? {} : { prompt }) }));
  const adds = items
    .filter((item) => item.type === 'tambah')
    .map(({ title, prompt, after, under }) => ({ title, prompt, after: after ?? null, ...(under ? { parentId: under } : {}) }));
  const order = items.find((item) => item.type === 'urutan')?.order || null;
  const deletes = items.filter((item) => item.type === 'hapus').map((item) => item.panelId);
  return { edits, adds, order, deletes };
}

/**
 * Perintah ke Claude untuk semua adegan scene (kontrak-mention-wajah.md bagian 12): Ay menulis perintah bebas, Claude
 * mengirim rencana ubah, hapus, tambah, dan urutan, Ay mencentang, lalu yang dicentang diterapkan. Hapus bisa diurungkan.
 */
function SceneCommand({ scene, panel, open, onClose }) {
  const { claudeSeen } = useStore();
  const job = sceneCommandJob(scene.id);
  const [instruction, setInstruction] = useState('');
  const [skipped, setSkipped] = useState({}); // `${job.id}:${key}` -> true
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const input = useRef(null);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  const act = async (work) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (err) {
      setProblem(err);
    }
    setBusy(false);
  };
  const id = `perintah-${scene.id}`;
  const send = () =>
    act(async () => {
      if (job) markJobSeen(job.id);
      await startSceneCommandJob(scene.id, instruction, panel.id);
      onClose();
    });
  const close = () => markJobSeen(job.id);
  const shown = (stored) => toDisplay(stored, projectAssets()).text;
  const nameOf = (assetId) => projectAssets().find((asset) => asset.id === assetId)?.name;
  const titleOf = (panelId) => scene.panels.find((item) => item.id === panelId)?.title || 'Tanpa judul';

  const problemBlock = !problem
    ? null
    : problem.code === 'busy'
      ? html`
          <div class="message" role="alert">
            <p>Claude masih mengerjakan permintaan lain. Tunggu sampai selesai, atau batalkan permintaan itu.</p>
            <div class="button-row job-actions">
              <button type="button" class="button" onClick=${() => act(() => cancelJob(problem.data?.jobId))}>Batalkan permintaan itu</button>
            </div>
          </div>
        `
      : html`<p class="message message-error" role="alert">${problem.message}</p>`;

  const fresh = job && !claudeSeen[job.id] ? job : null;
  let body = null;
  if (job?.status === 'running') {
    body = html`
      <${RunBox} title="Claude sedang mengerjakan perintahmu" since=${job.startedAt}>
        <p class="meta">Panel scene ini tidak berubah selama Claude menulis. Batas waktu ${Math.round(job.timeoutMs / 60000)} menit.</p>
      <//>
      <div class="button-row">
        <button type="button" class="button" disabled=${busy} onClick=${() => act(() => cancelJob(job.id))}>
          ${busy ? 'Membatalkan…' : 'Batalkan perintah'}
        </button>
      </div>
    `;
  } else if (fresh?.status === 'done') {
    const items = commandItems(scene, fresh.result, fresh.panelId);
    const sentFrom = fresh.panelId && panelCode(scene.panels, fresh.panelId);
    const picked = items.filter((item) => !item.blocked && !skipped[`${fresh.id}:${item.key}`]);
    const apply = () =>
      act(async () => {
        const plan = commandPlan(picked);
        await applySceneCommand(scene.id, plan);
        markJobSeen(fresh.id);
        if (!plan.deletes.length) notify('info', `${picked.length} perubahan dari Claude diterapkan.`);
      });
    const toggle = (item) => (event) => setSkipped({ ...skipped, [`${fresh.id}:${item.key}`]: !event.target.checked });
    const heading = (item) => {
      const self = item.open ? ', adegan ini' : '';
      if (item.type === 'ubah') return html`<span class="slate">Ubah Panel ${item.number}${self}</span> ${titleOf(item.panelId)}`;
      if (item.type === 'hapus') return html`<span class="slate">Hapus Panel ${item.number}${self}</span> ${titleOf(item.panelId)}`;
      if (item.type === 'urutan') return html`<span class="slate">Susun ulang</span> urutan panel scene ini`;
      return html`<span class="slate">${item.where || 'Adegan baru'}</span> ${item.title}`;
    };
    const detail = (item) => {
      if (item.type === 'ubah') {
        const tagged = item.added.map(nameOf).filter(Boolean);
        return html`
          ${item.title !== null ? html`<${DiffBoxes} current=${item.panel.title} proposed=${item.title} labels=${['Judul, sekarang', 'Judul, tulisan Claude']} />` : null}
          ${item.prompt !== null
            ? html`<${DiffBoxes} current=${shown(item.panel.prompt)} proposed=${shown(item.prompt)} labels=${['Prompt visual, sekarang', 'Prompt visual, tulisan Claude']} />`
            : null}
          ${tagged.length ? html`<p class="meta">Ditandai: ${tagged.map((name) => `@${name}`).join(', ')}</p>` : null}
        `;
      }
      if (item.type === 'hapus') {
        const { subs, images } = deleteCounts(scene, item.panel);
        return html`
          ${item.reason ? html`<p class="prose adegan-prompt">Alasan Claude: ${item.reason}</p>` : null}
          <p class="meta">
            ${subs ? `${subs} sub adegannya ikut terhapus. ` : ''}
            ${images
              ? `${subs ? 'Panel dan sub adegannya' : 'Panel ini'} punya ${images} gambar (dibuat dengan kredit). Gambarnya ikut dipindah ke folder trash proyek.`
              : `${subs ? 'Panel dan sub adegannya' : 'Panel ini'} belum punya gambar.`}
            Hapus bisa diurungkan selama 10 detik sesudah diterapkan.
          </p>
        `;
      }
      if (item.type === 'urutan') {
        return html`<ol class="perintah-urutan">${item.order.map((panelId) => html`<li key=${panelId}>${titleOf(panelId)}</li>`)}</ol>`;
      }
      const tagged = item.added.map(nameOf).filter(Boolean);
      return html`
        <p class="prose adegan-prompt">${shown(item.prompt)}</p>
        ${tagged.length ? html`<p class="meta">Ditandai: ${tagged.map((name) => `@${name}`).join(', ')}</p>` : null}
      `;
    };
    body = html`
      <p class="prose">${fresh.result.summary}</p>
      <p class="meta">Perintah${sentFrom ? ` dari Panel ${sentFrom} (adegan ini)` : ''}: ${fresh.instruction}</p>
      ${items.length
        ? html`
            <p class="meta">Hapus centang operasi yang tidak dipakai. Ubah, tambah, dan urutan disimpan sekaligus; kalau satu ditolak, tidak ada yang berubah.</p>
            <ol class="adegan-list">
              ${items.map((item) => {
                const kept = !item.blocked && !skipped[`${fresh.id}:${item.key}`];
                return html`
                  <li key=${item.key} class=${kept ? 'adegan' : 'adegan adegan-dibuang'}>
                    <label class="checkbox">
                      <input type="checkbox" checked=${kept} disabled=${busy || Boolean(item.blocked)} onChange=${toggle(item)} />
                      <span>${heading(item)}</span>
                    </label>
                    ${item.blocked ? html`<p class="ref-state"><${Icon} name="warning" /><span>${item.blocked}</span></p>` : detail(item)}
                    ${(item.notes || []).map((note) => html`<p class="ref-state" key=${note}><${Icon} name="warning" /><span>${note}</span></p>`)}
                  </li>
                `;
              })}
            </ol>
          `
        : html`<p class="message" role="status">Claude tidak mengusulkan perubahan untuk perintah ini.</p>`}
      ${fresh.result.notes.map((note) => html`<p class="ref-state" key=${note}><${Icon} name="warning" /><span>${note}</span></p>`)}
      <div class="button-row">
        <button type="button" class="button" disabled=${busy} onClick=${close}>Buang</button>
        ${items.length
          ? html`<button type="button" class="button" disabled=${busy || !picked.length} onClick=${apply}>
              ${busy ? 'Menerapkan…' : picked.length ? `Terapkan ${picked.length} perubahan` : 'Pilih paling sedikit satu perubahan'}
            </button>`
          : null}
      </div>
    `;
  } else if (fresh?.status === 'cancelled') {
    body = html`
      <p class="message" role="status">Perintah dibatalkan. Panel scene ini tidak berubah.</p>
      <div class="button-row"><button type="button" class="button" onClick=${close}>Tutup</button></div>
    `;
  } else if (fresh?.status === 'failed') {
    const retry = () =>
      act(async () => {
        markJobSeen(fresh.id);
        await startSceneCommandJob(scene.id, fresh.instruction, fresh.panelId);
      });
    body = html`<${ClaudeError} error=${fresh.error} context="adegan" timeoutMs=${fresh.timeoutMs} onRetry=${retry}>
      <button type="button" class="button" onClick=${close}>Tutup</button>
    <//>`;
  } else if (open) {
    const ready = Boolean(instruction.trim());
    body = html`
      <div class="field">
        <div class="field-head">
          <label class="field-label" for=${`${id}-isi`}>Perintah untuk Panel ${panelCode(scene.panels, panel.id)} atau adegan lain di scene ini</label>
          <span class="field-hint numeric">${instruction.length} dari ${COMMAND_MAX}</span>
        </div>
        <textarea
          id=${`${id}-isi`}
          ref=${input}
          class="textarea"
          rows="4"
          maxlength=${COMMAND_MAX}
          placeholder="Misalnya: perjelas pencahayaan senja di semua adegan, hapus adegan yang dobel, tambahkan close-up di akhir."
          value=${instruction}
          aria-describedby=${`${id}-hint`}
          onInput=${(event) => setInstruction(event.target.value)}
          onKeyDown=${(event) => {
            if (event.key === 'Escape') onClose();
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && ready && !busy) send();
          }}
        ></textarea>
        <span id=${`${id}-hint`} class="field-hint">
          Claude membaca ${scene.panels.length} panel scene ini beserta isian scene, lalu mengusulkan perubahan: mengubah, menghapus,
          menambah, atau menyusun ulang panel. Perintah yang menyebut "ini" atau tidak menyebut panel berlaku untuk Panel
          ${panelCode(scene.panels, panel.id)}. Hasilnya rencana yang kamu tinjau dulu, dan tidak memotong kredit Topview.
          Ctrl+Enter untuk mengirim.
        </span>
      </div>
      <div class="button-row">
        <button type="button" class="button button-quiet" disabled=${busy} onClick=${onClose}>Batal</button>
        <button type="button" class="button" disabled=${busy || !ready} onClick=${send}>${busy ? 'Mengirim…' : 'Kirim ke Claude'}</button>
      </div>
    `;
  }
  if (!body && !problem) return null;
  return html`
    <section id=${id} class="lirik-claude perintah" aria-labelledby=${`${id}-judul`}>
      <h3 id=${`${id}-judul`} class="field-label">Perintah ke Claude</h3>
      ${body}
      ${problemBlock}
    </section>
  `;
}

const SCENE_PANELS_MAX = 8; // sama dengan MAX_NEW_PANELS di server/store.mjs

/**
 * Tambah adegan dengan Claude (kontrak-mention-wajah.md bagian 11): Claude mengusulkan panel baru yang melanjutkan scene,
 * Ay membuang yang tidak dipakai, lalu sisanya dibuat di akhir scene lewat POST scenes/<sid>/panels dengan `items`.
 * Dengan `parent` pulau ini menjadi "Sub adegan" panel itu (kontrak-sub-adegan.md bagian 5): Claude memecah panel induk
 * menjadi 2 sampai 9 shot, yang dicentang menjadi sub adegannya, dan Ay bisa menambah sub kosong sendiri.
 */
function SceneAdeganClaude({ scene, parent = null }) {
  const { claudeSeen } = useStore();
  const job = scenePanelsJob(scene.id, parent?.id ?? null);
  const [count, setCount] = useState(parent ? 4 : 3);
  const [dropped, setDropped] = useState({}); // `${job.id}:${urutan}` -> true
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const act = async (work) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (err) {
      setProblem(err);
    }
    setBusy(false);
  };
  // Tambah adegan satu tingkat: yang dilanjutkan dan yang dihitung untuk lembar adalah panel utama scene.
  const roots = childrenOf(scene.panels, null);
  const kids = parent ? childrenOf(scene.panels, parent.id) : [];
  const filled = (parent ? kids : roots).filter((item) => item.prompt.trim()).length;
  const room = parent ? SHEET_FRAMES_MAX - kids.length : SCENE_PANELS_MAX;
  const least = parent ? Math.min(SUB_PANELS_MIN, room) : 1;
  const tooDeep = Boolean(parent) && depthOf(scene.panels, parent.id) >= SUB_DEPTH_MAX;
  const full = Boolean(parent) && room < 1;
  const empty = parent
    ? !parent.title.trim() && !parent.prompt.trim()
    : !scene.panels.some((item) => item.prompt.trim()) && ![scene.concept, scene.lyrics, scene.note].some((value) => value?.trim());
  const pick = Math.min(Math.max(count, least), Math.max(room, least));
  const prefix = parent ? `sub-claude-${parent.id}` : `adegan-claude-${scene.id}`;
  const titleId = `${prefix}-judul`;
  const hintId = `${prefix}-hint`;
  const countId = `${prefix}-jumlah`;
  const code = parent ? panelCode(scene.panels, parent.id) : '';
  const start = () =>
    act(async () => {
      if (job) markJobSeen(job.id);
      await startScenePanelsJob(scene.id, pick, parent?.id ?? null);
    });
  const addManual = () =>
    act(async () => {
      const result = await addPanel(scene.id, parent.id);
      if (result?.panelId) selectPanel(result.panelId);
    });
  const close = () => markJobSeen(job.id);

  const problemBlock = !problem
    ? null
    : problem.code === 'busy'
      ? html`
          <div class="message" role="alert">
            <p>Claude masih mengerjakan permintaan lain. Tunggu sampai selesai, atau batalkan permintaan itu.</p>
            <div class="button-row job-actions">
              <button type="button" class="button" onClick=${() => act(() => cancelJob(problem.data?.jobId))}>Batalkan permintaan itu</button>
            </div>
          </div>
        `
      : html`<p class="message message-error" role="alert">${problem.message}</p>`;

  let body;
  const fresh = job && !claudeSeen[job.id] ? job : null;
  if (job?.status === 'running') {
    body = html`
      <${RunBox} title=${parent ? `Claude sedang memecah Panel ${code} menjadi ${job.count} sub adegan` : `Claude sedang menyusun ${job.count} adegan baru`} since=${job.startedAt}>
        <p class="meta">Panel scene ini tidak berubah selama Claude menulis. Batas waktu ${Math.round(job.timeoutMs / 60000)} menit.</p>
      <//>
      <div class="button-row">
        <button type="button" class="button" disabled=${busy} onClick=${() => act(() => cancelJob(job.id))}>
          ${busy ? 'Membatalkan…' : 'Batalkan penulisan'}
        </button>
      </div>
    `;
  } else if (fresh?.status === 'done') {
    const items = fresh.result.panels.map((item, order) => ({ ...item, order, key: `${fresh.id}:${order}` }));
    const chosen = items.filter((item) => !dropped[item.key]);
    const shown = (stored) => toDisplay(stored, projectAssets()).text;
    const nameOf = (id) => projectAssets().find((asset) => asset.id === id)?.name;
    const over = parent ? 0 : filled + chosen.length - SHEET_FRAMES_MAX;
    const tooMany = parent ? chosen.length > room : false;
    const add = () =>
      act(async () => {
        const result = await addPanelsFromClaude(scene.id, chosen.map(({ title, prompt }) => ({ title, prompt })), parent?.id ?? null);
        markJobSeen(fresh.id);
        if (parent) {
          notify('info', `${chosen.length} sub adegan dari Claude ditambahkan di bawah Panel ${code}. Generate panel ini untuk membuat lembar storyboard-nya.`);
          return;
        }
        if (result?.panelIds?.length) selectPanel(result.panelIds[0]);
        notify('info', `${chosen.length} adegan dari Claude ditambahkan sebagai panel baru di akhir scene.`);
      });
    body = html`
      <p class="meta">
        ${parent
          ? `Hapus centang shot yang tidak dipakai. Yang dicentang dibuat sebagai sub adegan Panel ${code}, mulai Panel ${code}.${kids.length + 1}, dan panel ini otomatis dicentang "lembar storyboard" bila belum punya sub adegan.`
          : `Hapus centang adegan yang tidak dipakai. Adegan yang dicentang dibuat sebagai panel baru di akhir scene, mulai Panel ${pad2(roots.length + 1)}, dengan model gambar ikut proyek.`}
      </p>
      <ol class="adegan-list">
        ${items.map((item) => {
          const tagged = item.added.map(nameOf).filter(Boolean);
          const kept = !dropped[item.key];
          return html`
            <li key=${item.key} class=${kept ? 'adegan' : 'adegan adegan-dibuang'}>
              <label class="checkbox">
                <input
                  type="checkbox"
                  checked=${kept}
                  disabled=${busy}
                  onChange=${(event) => setDropped({ ...dropped, [item.key]: !event.target.checked })}
                />
                <span><span class="slate">${parent ? 'Shot' : 'Adegan'} ${pad2(item.order + 1)}</span> ${item.title}</span>
              </label>
              <p class="prose adegan-prompt">${shown(item.prompt)}</p>
              ${tagged.length ? html`<p class="meta">Ditandai: ${tagged.map((name) => `@${name}`).join(', ')}</p>` : null}
              ${item.notes.map((note) => html`<p class="ref-state" key=${note}><${Icon} name="warning" /><span>${note}</span></p>`)}
            </li>
          `;
        })}
      </ol>
      ${fresh.result.notes.map((note) => html`<p class="ref-state" key=${note}><${Icon} name="warning" /><span>${note}</span></p>`)}
      ${over > 0
        ? html`<p class="meta">Lembar storyboard memuat paling banyak ${SHEET_FRAMES_MAX} frame, jadi ${over} panel terakhir tidak ikut lembar.</p>`
        : null}
      ${tooMany
        ? html`<p class="ref-state"><${Icon} name="warning" /><span>Panel ini masih muat ${room} sub adegan (satu lembar paling banyak ${SHEET_FRAMES_MAX} frame). Hapus centang ${chosen.length - room} shot.</span></p>`
        : null}
      <div class="button-row">
        <button type="button" class="button" disabled=${busy} onClick=${close}>Buang semua</button>
        <button type="button" class="button" disabled=${busy || !chosen.length || tooMany} onClick=${add}>
          ${busy
            ? 'Menambahkan…'
            : !chosen.length
              ? `Pilih paling sedikit satu ${parent ? 'shot' : 'adegan'}`
              : parent
                ? `Jadikan ${chosen.length} sub adegan`
                : `Tambahkan ${chosen.length} adegan`}
        </button>
      </div>
    `;
  } else {
    const finished =
      fresh?.status === 'cancelled'
        ? html`<p class="message" role="status">Penulisan dibatalkan. Panel scene ini tidak berubah.</p>`
        : fresh?.status === 'failed'
          ? html`<${ClaudeError} error=${fresh.error} context="adegan" timeoutMs=${fresh.timeoutMs} onRetry=${empty ? null : start}>
              <button type="button" class="button" onClick=${close}>Tutup</button>
            <//>`
          : null;
    const blocked = tooDeep
      ? `Panel ${code} sudah di tingkat ${SUB_DEPTH_MAX}, tingkat paling dalam, jadi tidak bisa punya sub adegan lagi.`
      : full
        ? `Panel ${code} sudah punya ${SHEET_FRAMES_MAX} sub adegan, batas satu lembar storyboard.`
        : null;
    const startLabel = parent ? 'Buat sub adegan dengan Claude' : 'Tambah adegan dengan Claude';
    let hint;
    if (blocked) hint = blocked;
    else if (empty && parent) hint = 'Isi Judul panel atau Prompt visual panel ini dulu supaya Claude punya bahan.';
    else if (empty) hint = 'Isi Konsep, Lirik, atau Catatan adegan scene ini, atau Prompt visual satu panel dulu supaya Claude punya bahan.';
    else if (parent) {
      hint = `Claude memecah Panel ${code} menjadi shot berurutan dengan sudut yang bervariasi dan menandai karakter dengan @. Hasilnya draf yang kamu tinjau dulu, dan tidak memotong kredit Topview. Generate panel ini lalu membuat satu lembar storyboard dari sub adegannya, dan tiap frame dipotong menjadi gambar sub adegan itu.${kids.length ? ` Sekarang ${kids.length} sub adegan, masih muat ${room}.` : ''}`;
    } else {
      hint = `Claude membaca isian scene dan ${roots.length} panel utama yang sudah ada, lalu mengusulkan adegan lanjutan dengan shot yang bervariasi dan menandai karakter dengan @. Hasilnya draf yang kamu tinjau dulu, dan tidak memotong kredit Topview. Lembar storyboard memuat paling banyak ${SHEET_FRAMES_MAX} frame; sekarang ${filled} panel utama berisi Prompt visual.`;
    }
    body = html`
      ${finished}
      ${blocked
        ? null
        : html`
            <div class="adegan-start">
              <div class="field">
                <label class="field-label" for=${countId}>${parent ? 'Jumlah sub adegan (frame lembar)' : 'Jumlah adegan baru'}</label>
                <select id=${countId} class="select" value=${pick} onChange=${(event) => setCount(Number(event.target.value))}>
                  ${Array.from({ length: room - least + 1 }, (_, i) => least + i).map((n) => html`<option key=${n} value=${n}>${n}</option>`)}
                </select>
              </div>
              <button type="button" class="button" disabled=${busy || empty} aria-describedby=${hintId} onClick=${start}>
                <${Icon} name="plus-square" />${busy ? 'Memulai…' : startLabel}
              </button>
            </div>
          `}
      <p id=${hintId} class="meta">${hint}</p>
      ${parent && !blocked
        ? html`<div class="button-row">
            <button type="button" class="button" disabled=${busy} onClick=${addManual}>
              <${Icon} name="plus" />Tambah sub adegan kosong
            </button>
          </div>`
        : null}
    `;
  }

  return html`
    <section id=${parent ? `${prefix}-pulau` : null} class="island lirik-claude" aria-labelledby=${titleId}>
      <h2 id=${titleId} class="field-label">${parent ? `Sub adegan Panel ${code}` : 'Adegan baru dari Claude'}</h2>
      ${body}
      ${problemBlock}
    </section>
  `;
}

/**
 * Centang lembar storyboard (kontrak-aset.md bagian 10): generate panel ini menjadi satu gambar grid dari panel-panel
 * scene. Hitungan frame di sini hanya keterangan; rencana yang dikirim dihitung server di dialog Generate.
 */
function SheetToggle({ scene, panel }) {
  const hintId = `panel-sheet-${panel.id}-hint`;
  // Aturan yang sama dengan sheetFrames di server/plan.mjs: sub adegan bila ada, selain itu panel sejajar.
  const { source, filled, frames, subs } = sheetSource(scene.panels, panel);
  const empty = source.length - filled.length;
  const over = filled.length - frames.length;
  const unit = subs ? 'sub adegan' : 'panel';
  return html`
    <div class="field">
      <label class="checkbox">
        <input
          type="checkbox"
          checked=${Boolean(panel.storyboardSheet)}
          aria-describedby=${hintId}
          onChange=${(event) => editPanel(panel.id, { storyboardSheet: event.target.checked })}
        />
        ${subs ? 'Buat lembar storyboard dari sub adegan panel ini' : 'Buat lembar storyboard scene ini'}
      </label>
      <span id=${hintId} class="field-hint">
        ${panel.storyboardSheet
          ? `Generate membuat satu gambar berisi ${frames.length} frame berurutan dari ${subs ? 'sub adegan panel ini' : panel.parentId ? 'sub adegan sejajar panel ini' : 'panel scene ini'}, tiap frame dari Judul dan Prompt visualnya (paling banyak ${SHEET_FRAMES_MAX}).${
              empty ? ` ${empty} ${unit} tanpa Prompt visual dilewati.` : ''
            }${over ? ` ${over} ${unit} terakhir tidak ikut.` : ''} ${
              subs
                ? 'Hasilnya versi baru di panel ini, dan jadi gambar aktif bila panel ini belum punya gambar aktif atau gambar aktifnya juga lembar. Sesudah jadi, tiap frame dipotong menjadi gambar sub adegannya; potongan itu jadi gambar aktif sub, kecuali sub yang sedang memakai hasil Tandai atau gambar yang dibuat di sub itu sendiri.'
                : 'Hasilnya versi baru di panel ini sebagai acuan; gambar aktif yang sudah ada tidak diganti.'
            }`
          : subs
            ? 'Bila dicentang, Generate membuat satu gambar grid dari sub adegan panel ini, bukan gambar panel ini saja.'
            : `Bila dicentang, Generate membuat satu gambar grid dari ${panel.parentId ? 'sub adegan sejajar panel ini' : 'semua panel scene ini'}, bukan gambar panel ini saja.`}
      </span>
    </div>
  `;
}

/**
 * Lembar panel induk disusun ulang dari gambar aktif sub adegannya, tanpa generate (kontrak-sub-adegan.md bagian 10).
 * Hanya tampil di panel yang punya sub; hitungan sel di sini keterangan, sumbernya ditentukan server.
 */
function SheetRefresh({ scene, panel }) {
  const [busy, setBusy] = useState(false);
  const { frames, filled } = subSheetSource(scene.panels, panel);
  if (!frames) return null;
  const hintId = `panel-sheet-refresh-${panel.id}-hint`;
  const empty = frames - filled;
  const run = async () => {
    setBusy(true);
    try {
      notify('info', subSheetNotice(panelCode(scene.panels, panel.id), await composeSubSheet(panel.id)));
    } catch (err) {
      notify('error', err.message);
    }
    setBusy(false);
  };
  return html`
    <div class="field">
      <div class="button-row">
        <button type="button" class="button" disabled=${busy || !filled} aria-describedby=${hintId} onClick=${run}>
          <${Icon} name="image" />${busy ? 'Menyusun lembar…' : 'Perbarui lembar dari gambar sub'}
        </button>
      </div>
      <span id=${hintId} class="field-hint">
        ${filled
          ? `Menyusun gambar tiap sub adegan ke satu lembar baru, tanpa generate. Sub yang masih memakai potongan lama dipindah ke potongan lembar terbaru; hasil Tandai atau gambar yang dibuat di sub itu sendiri tetap dipakai. Tiap gambar mengisi satu frame penuh, jadi tepi gambar yang rasionya berbeda ikut terpotong.${
              empty ? ` ${empty} dari ${frames} sub adegan belum punya gambar, selnya dibiarkan kosong.` : ''
            } Tidak memakai kredit Topview atau jatah Codex. Hasilnya jadi gambar aktif panel ini.`
          : 'Belum bisa dipakai: belum ada sub adegan yang punya gambar. Generate lembar storyboard atau gambar sub adegannya dulu, lalu lembar bisa disusun dari gambar itu tanpa generate.'}
      </span>
    </div>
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
      <${PanelClaude} scene=${scene} panel=${panel} />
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
      <${SheetToggle} scene=${scene} panel=${panel} />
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
          disabled=${isBusy(panel) || (!hasPrompt && !panel.storyboardSheet)}
          onClick=${() => openDialog({ type: 'generate', panelIds: [panel.id] })}
        >
          <${Icon} name="paper-plane-tilt" />${panel.storyboardSheet
            ? 'Generate lembar storyboard'
            : panel.images.length
            ? 'Generate versi baru'
            : 'Generate gambar'}
        </button>
        ${!hasPrompt && !panel.storyboardSheet ? html`<span class="field-hint">Isi prompt dulu.</span>` : null}
      </div>
      <${SheetRefresh} scene=${scene} panel=${panel} />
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
              <${PanelViewer} key=${`v-${panel.id}`} scene=${scene} panel=${panel} ratio=${ratio} />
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
              <${SceneAdeganClaude} key=${`sub-${panel.id}`} scene=${scene} parent=${panel} />
              <${SceneAdeganClaude} key=${`ac-${scene.id}`} scene=${scene} />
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
              <${SceneAdeganClaude} key=${`ac-${scene.id}`} scene=${scene} />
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
