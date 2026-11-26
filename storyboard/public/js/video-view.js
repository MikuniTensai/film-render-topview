// Klip video per scene (RENCANA-VIDEO V7, mockup/2026-11-25-model-video layar 3 sampai 7). Semua pilihan model,
// durasi, resolusi, rasio, dan suara diisi dari jawaban server (capabilities hidup); tidak ada daftar tetap di sini.
import { html, useEffect, useMemo, useState } from '/vendor/preact-htm.js';
import {
  attempt,
  cancelQueuedClip,
  closeDialog,
  deleteClip,
  editClip,
  editSettings,
  getAudioNodes,
  imageUrl,
  loadVideoModels,
  moveClip,
  openDialog,
  previewClips,
  projectHref,
  resumeClip,
  setActiveVideo,
  startClips,
  useStore,
  videoUrl,
  modelName,
} from './store.js';
import { Dialog, Elapsed, formatCredit, formatTime, pad2 } from './ui.js';
import { CostFact, CreditNotice } from './biaya-view.js';
import { Icon } from './icons.js';
import { LockedModel, ModelPicker } from './komponen.js';
import { clipModel, durationOptions, formatSeconds, parseSongLength, summarizeDurations } from './video-summary.js';
import { songSeconds } from './musik.js';
import { useSceneTimes } from './scene-lagu-view.js';
import { formatSpan } from './scene-lagu.js';

const PROMPT_LIMIT = 3500;
// Label tampilan untuk tiga taskType yang dipakai aplikasi; nilai model dan parameternya tetap dari Topview.
export const MODE_TEXT = {
  image_to_video: { label: 'Dari gambar panel', hint: 'Gambar panel jadi frame awal, boleh ditambah frame akhir.' },
  text_to_video: { label: 'Dari teks', hint: 'Tanpa gambar. Wajah member tidak dijamin sama dengan panel.' },
  video_edit: { label: 'Edit dengan acuan', hint: 'Gambar dan audio sebagai acuan. Jalur untuk uji lip sync ke lagu.' },
};
const MODES = Object.keys(MODE_TEXT);

const resolutionLabel = (value) => (/^\d+$/.test(String(value)) ? `${value}p` : String(value));
const isBusy = (clip) => Boolean(clip.job && clip.job.status !== 'failed');
const activeVideo = (clip) => clip.videos.find((video) => video.id === clip.activeVideoId) || null;
const frameImage = (scene, frame) => {
  const panel = frame && scene.panels.find((item) => item.id === frame.panelId);
  const image = panel?.images.find((item) => item.id === frame.imageId);
  return image ? { panel, image } : null;
};
const sameValue = (a, b) => String(a) === String(b);

/** Pilihan klip yang tidak sah lagi untuk model atau mode baru dibuang, supaya yang tampil sama dengan yang dikirim. */
function cleanParams(task, params) {
  if (!task) return {};
  const out = {};
  for (const [key, value] of Object.entries(params)) {
    if (key === 'duration') {
      if (durationOptions(task).includes(value)) out.duration = value;
    } else if (key === 'nativeAudio' || key === 'draftMode') {
      if (key in task.enums || key in task.defaults) out[key] = value;
    } else if (Array.isArray(task.enums[key]) && task.enums[key].some((option) => sameValue(option, value))) out[key] = value;
  }
  return out;
}

// ---------- Penampil klip ----------

const JOB_TEXT = {
  queued: 'Antre, menunggu giliran dikirim.',
  submitting: 'Mengirim ke Topview…',
  running: 'Sedang dibuat di Topview',
  downloading: 'Video jadi. Menyalin ke aplikasi…',
};
const FAILED_STAGE = {
  submit: 'Gagal mengirim ke Topview.',
  generate: 'Topview gagal membuat klip ini.',
  poll: 'Status klip tidak bisa dipantau.',
  download: 'Klip sudah jadi di Topview, tapi gagal disalin ke aplikasi.',
};

function ClipJobError({ clip }) {
  const job = clip.job;
  if (!job || job.status !== 'failed') return null;
  const resumable = job.nodeId && ['poll', 'download'].includes(job.stage);
  const needsSubscription = /subscribe/i.test(job.error || '');
  return html`
    <div class="message message-error" role="alert">
      <p class="message-title">${FAILED_STAGE[job.stage] || 'Gagal membuat klip.'}</p>
      <p>${job.error}</p>
      ${needsSubscription
        ? html`<p class="job-hint">
            Artinya akun Topview ini belum berlangganan paket, jadi pesanan ditolak sebelum klip dibuat dan kredit tidak
            terpotong. Setelah berlangganan di topview.ai, tekan Generate klip lagi.
          </p>`
        : null}
      ${resumable
        ? html`<div class="button-row job-actions">
            <button type="button" class="button" onClick=${() => attempt(() => resumeClip(clip.id))}>Cek lagi tanpa kredit baru</button>
          </div>`
        : null}
    </div>
  `;
}

export function ClipViewer({ scene, clip, index }) {
  const video = activeVideo(clip);
  const start = frameImage(scene, clip.startFrame);
  const job = isBusy(clip) ? clip.job : null;
  const [broken, setBroken] = useState(null);
  const titleId = `clip-title-${clip.id}`;
  const src = video ? videoUrl(video) : null;

  let picture;
  if (video && broken !== src) {
    picture = html`<video
      class="clip-player"
      src=${src}
      controls
      preload="metadata"
      poster=${start ? imageUrl(start.image) : undefined}
      aria-label=${`Klip ${clip.title || 'tanpa judul'}, scene ${scene.title || 'tanpa judul'}`}
      onError=${() => setBroken(src)}
    ></video>`;
  } else if (video) {
    picture = html`<div class="frame-note"><span>Berkas video tidak bisa diputar di sini. Buka berkas aslinya.</span></div>`;
  } else if (start) {
    picture = html`<img src=${imageUrl(start.image)} alt=${`Frame awal klip ${clip.title || 'tanpa judul'}: panel ${start.panel.title}`} />`;
  }

  return html`
    <section class="island scene-viewer" aria-labelledby=${titleId}>
      <div class="island-head">
        <span class="slate">Klip ${pad2(index + 1)}</span>
        <h2 id=${titleId} class="viewer-title">${clip.title || 'Tanpa judul'}</h2>
      </div>
      <div class="scene-viewer-frame" style=${{ width: 'min(100%, calc(40dvh * 16 / 9))' }}>
        <div class=${picture ? 'frame' : 'frame frame-empty'} style=${{ aspectRatio: '16 / 9' }}>
          ${picture}
          ${job
            ? html`<div class=${picture ? 'frame-overlay' : ''}>
                <div class="frame-note" role="status">
                  <strong>${JOB_TEXT[job.status] || JOB_TEXT.running}</strong>
                  ${job.startedAt && job.status !== 'queued' ? html`<span class="meta">Berjalan <${Elapsed} since=${job.startedAt} /></span>` : null}
                  ${job.status === 'queued'
                    ? html`<button type="button" class="button" onClick=${() => attempt(() => cancelQueuedClip(clip.id))}>Batalkan antrean</button>`
                    : null}
                </div>
              </div>`
            : null}
          ${!picture && !job
            ? html`<div class="frame-note"><span class="slate">Belum ada video</span><span>Klip dari teks tidak punya frame awal.</span></div>`
            : null}
          ${job && job.status !== 'queued' ? html`<div class="progress" aria-hidden="true"></div>` : null}
        </div>
      </div>
      ${job && job.status !== 'queued'
        ? html`<p class="meta">Halaman ini boleh ditutup. Status dicek lagi saat aplikasi dibuka.</p>`
        : null}
      <${ClipJobError} clip=${clip} />
      ${video
        ? html`
            <dl class="facts">
              <div class="fact"><dt>Mode</dt><dd>${MODE_TEXT[video.taskType]?.label || video.taskType}</dd></div>
              <div class="fact"><dt>Model</dt><dd>${video.modelName || video.model}</dd></div>
              <div class="fact"><dt>Durasi</dt><dd>${Number.isFinite(video.durationSec) ? `${video.durationSec} detik` : `${video.params?.duration ?? '?'} detik (rencana)`}</dd></div>
              ${video.params?.resolution !== undefined ? html`<div class="fact"><dt>Resolusi</dt><dd>${resolutionLabel(video.params.resolution)}</dd></div>` : null}
              ${typeof video.params?.nativeAudio === 'boolean'
                ? html`<div class="fact"><dt>Suara bawaan</dt><dd>${video.params.nativeAudio ? 'Nyala' : 'Mati'}</dd></div>`
                : null}
              <div class="fact"><dt>Dibuat</dt><dd>${formatTime(video.createdAt)}</dd></div>
              <${CostFact} cost=${video.cost} />
            </dl>
            <div class="button-row">
              <a class="button" href=${videoUrl(video)} target="_blank" rel="noopener"><${Icon} name="arrow-square-out" />Buka berkas asli</a>
            </div>
          `
        : !job && start
          ? html`<p class="meta">Klip ini belum dibuat. Yang tampil adalah frame awalnya.</p>`
          : null}
      ${clip.videos.length > 1
        ? html`
            <div class="button-row" role="group" aria-label="Versi klip ini">
              ${clip.videos.map(
                (item, itemIndex) => html`
                  <button
                    key=${item.id}
                    type="button"
                    class="button"
                    aria-pressed=${item.id === clip.activeVideoId ? 'true' : 'false'}
                    onClick=${() => attempt(() => setActiveVideo(clip.id, item.id))}
                  >
                    Versi ${itemIndex + 1}
                  </button>
                `,
              )}
            </div>
          `
        : null}
    </section>
  `;
}

// ---------- Isian klip ----------

function FramePick({ scene, legend, name, value, onPick, allowNone = false, disabled }) {
  const options = scene.panels.flatMap((panel) => {
    const image = panel.images.find((item) => item.id === panel.activeImageId);
    return image ? [{ panel, image }] : [];
  });
  if (!options.length) {
    return html`<div class="field"><span class="field-label">${legend}</span><p class="meta">Belum ada panel bergambar di scene ini. Generate gambar panel dulu.</p></div>`;
  }
  const picked = (panel, image) => value?.panelId === panel.id && value?.imageId === image.id;
  return html`
    <fieldset class="frame-group" disabled=${disabled}>
      <legend class="field-label">${legend}</legend>
      <div class="frame-pick">
        ${allowNone
          ? html`<label class="frame-option">
              <span class="frame-none" aria-hidden="true"></span>
              <input type="radio" name=${name} checked=${!value} onChange=${() => onPick(null)} />
              <span>Tanpa frame akhir</span>
            </label>`
          : null}
        ${options.map(
          ({ panel, image }) => html`
            <label class="frame-option" key=${panel.id}>
              <img src=${imageUrl(image)} alt="" loading="lazy" />
              <input type="radio" name=${name} checked=${picked(panel, image)} onChange=${() => onPick({ panelId: panel.id, imageId: image.id })} />
              <span>${panel.title || 'Tanpa judul'}</span>
            </label>
          `,
        )}
      </div>
    </fieldset>
  `;
}

function DurationPick({ clip, task, name, disabled }) {
  const options = durationOptions(task);
  if (!options.length) return html`<div class="field"><span class="field-label">Durasi klip</span><p class="fixed-value">Topview tidak memberi pilihan durasi untuk model ini.</p></div>`;
  const fallback = options.includes(task.defaults.duration) ? task.defaults.duration : options[0];
  const value = options.includes(clip.params.duration) ? clip.params.duration : fallback;
  const set = (duration) => editClip(clip.id, { params: { ...clip.params, duration } });
  const consecutive = options.length > 5 && options.every((item, index) => index === 0 || item === options[index - 1] + 1);
  const id = `clip-dur-${clip.id}`;
  const range = consecutive ? `${options[0]} sampai ${options[options.length - 1]} detik, per 1 detik` : `${options.join(', ')} detik`;
  return html`
    <div class="field">
      <div class="field-head">
        <label class="field-label" for=${consecutive ? id : undefined} id=${`${id}-l`}>Durasi klip</label>
        <output class="dur-out" for=${id}>${value} detik</output>
      </div>
      ${consecutive
        ? html`<input
            id=${id}
            class="range"
            type="range"
            min=${options[0]}
            max=${options[options.length - 1]}
            step="1"
            value=${value}
            disabled=${disabled}
            aria-valuetext=${`${value} detik`}
            onInput=${(event) => set(Number(event.target.value))}
          />`
        : html`<div class="choice-row" role="radiogroup" aria-labelledby=${`${id}-l`}>
            ${options.map(
              (option) => html`<label class="choice" key=${option}>
                <input type="radio" name=${`${name}-dur`} checked=${option === value} disabled=${disabled} onChange=${() => set(option)} />
                ${option} detik
              </label>`,
            )}
          </div>`}
      <span class="field-hint">${name}: ${range}.${value === fallback && clip.params.duration === undefined ? ' Bawaan Topview.' : ''}</span>
    </div>
  `;
}

function AudioPick({ clip, disabled }) {
  const [state, setState] = useState({ status: 'loading', nodes: [], error: null });
  const load = () => {
    setState({ status: 'loading', nodes: [], error: null });
    getAudioNodes()
      .then((data) => setState({ status: 'ready', nodes: data.nodes, error: null }))
      .catch((err) => setState({ status: 'error', nodes: [], error: err.message }));
  };
  useEffect(load, []);
  const others = clip.references.filter((item) => item.role !== 'reference_audio');
  const picked = clip.references.filter((item) => item.role === 'reference_audio').map((item) => item.nodeId);
  const toggle = (node, on) => {
    const audio = clip.references.filter((item) => item.role === 'reference_audio' && item.nodeId !== node.nodeId);
    if (on) audio.push({ role: 'reference_audio', nodeId: node.nodeId, title: node.title || null });
    editClip(clip.id, { references: [...others, ...audio] });
  };
  return html`
    <fieldset class="frame-group" disabled=${disabled}>
      <legend class="field-label">Audio acuan</legend>
      ${state.status === 'loading' ? html`<p class="meta" role="status">Membaca audio di canvas proyek…</p>` : null}
      ${state.status === 'error'
        ? html`<div class="message message-error" role="alert">
            <p>Audio di canvas tidak bisa dibaca: ${state.error}</p>
            <div class="button-row"><button type="button" class="button" onClick=${load}>Coba lagi</button></div>
          </div>`
        : null}
      ${state.status === 'ready' && !state.nodes.length
        ? html`<p class="prose">
            Belum ada potongan lagu di canvas proyek. Taruh potongan lagu di canvas lewat topview.ai, lalu
            <button type="button" class="button button-quiet" onClick=${load}>baca ulang</button>.
          </p>`
        : null}
      ${state.nodes.map(
        (node) => html`
          <label class="choice" key=${node.nodeId}>
            <input type="checkbox" checked=${picked.includes(node.nodeId)} onChange=${(event) => toggle(node, event.target.checked)} />
            <span>${node.title || node.nodeId}${node.durationMs !== null ? ` · ${Math.round(node.durationMs / 100) / 10} detik` : ' · durasi tidak terbaca'}</span>
          </label>
        `,
      )}
      <span class="field-hint">Batas panjang audio dicek dari daftar Topview saat dialog Generate dibuka.</span>
    </fieldset>
  `;
}

/** Perkiraan klip ini dari pratinjau server (gratis), dihitung ulang sebentar setelah isian berubah. */
function ClipEstimate({ clip, ready }) {
  const [result, setResult] = useState(null);
  const key = JSON.stringify([clip.mode, clip.model, clip.params, clip.startFrame, clip.endFrame, clip.references, clip.prompt.trim() ? 1 : 0, clip.purpose]);
  useEffect(() => {
    if (!ready) return undefined;
    let cancelled = false;
    setResult(null);
    const timer = setTimeout(() => {
      previewClips([clip.id])
        .then((data) => !cancelled && setResult({ item: data.items[0] }))
        .catch((err) => !cancelled && setResult({ error: err.message }));
    }, 700);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, ready]);
  if (!ready) return null;
  if (!result) return html`<p class="meta" role="status">Menghitung perkiraan biaya…</p>`;
  if (result.error) return html`<p class="meta">Perkiraan biaya tidak terbaca: ${result.error}</p>`;
  const { item } = result;
  if (item.problems.length) {
    return html`<div class="message" role="status">${item.problems.map((problem) => html`<p>${problem}</p>`)}</div>`;
  }
  return html`
    <p class="prose">
      Perkiraan <strong class="numeric">${formatCredit(item.estimate)} kredit</strong> untuk klip ini. Angka pastinya
      ditampilkan di dialog sebelum dikirim; kredit baru terpotong setelah kamu menekan Generate di dialog itu.
    </p>
  `;
}

export function ClipFields({ project, scene, clip, videoModels, connected }) {
  const locked = isBusy(clip);
  const ready = connected && Boolean(project.settings.canvasId);
  const list = videoModels.list;
  const forMode = list.filter((item) => item.tasks[clip.mode]);
  // beku, lihat ModelPicker
  const pinned = useMemo(() => [clip.model, project.settings.videoModel], [clip.id, clip.mode, list]);
  const { entry, source } = clipModel(list, clip, project.settings);
  const task = entry?.tasks[clip.mode] || null;
  const name = entry?.displayName || clip.model || '';
  const titleId = `clip-title-input-${clip.id}`;
  const promptId = `clip-prompt-${clip.id}`;
  const defaultEntry = clipModel(list, { ...clip, model: null }, project.settings).entry;

  const chooseMode = (mode) => {
    const next = clipModel(list, { ...clip, mode }, project.settings).entry?.tasks[mode];
    const patch = { mode, params: cleanParams(next, clip.params) };
    if (mode === 'text_to_video') Object.assign(patch, { startFrame: null, endFrame: null });
    else if (!clip.startFrame) {
      const panel = scene.panels.find((item) => item.activeImageId);
      if (panel) patch.startFrame = { panelId: panel.id, imageId: panel.activeImageId };
    }
    editClip(clip.id, patch);
  };
  const chooseModel = (value) => {
    const model = value || null;
    const next = clipModel(list, { ...clip, model }, project.settings).entry?.tasks[clip.mode];
    editClip(clip.id, { model, params: cleanParams(next, clip.params) });
  };
  const setParam = (key, value) => editClip(clip.id, { params: { ...clip.params, [key]: value } });

  let modelField;
  if (!ready) {
    const { videoModel } = project.settings;
    modelField = html`<${LockedModel}
      id=${`clip-model-${clip.id}`}
      label="Model video"
      value=${clip.model
        ? modelName(clip.model)
        : videoModel
          ? `Ikuti default: ${modelName(videoModel)}`
          : 'Ikuti default (pilihan Topview)'}
      connected=${connected}
      hasCanvas=${Boolean(project.settings.canvasId)}
    />`;
  } else if (videoModels.status === 'error') {
    modelField = html`<div class="message message-error" role="alert">
      <p class="message-title">Daftar model video tidak bisa dibaca dari Topview.</p>
      <p>${videoModels.error}</p>
      <div class="button-row"><button type="button" class="button" onClick=${() => loadVideoModels({ refresh: true })}>Coba lagi</button></div>
      <p class="meta">Pilihan klip yang tersimpan tidak hilang.</p>
    </div>`;
  } else if (videoModels.status !== 'ready') {
    modelField = html`<div class="field">
      <label class="field-label" for=${`clip-model-${clip.id}`}>Model video</label>
      <${ModelPicker}
        id=${`clip-model-${clip.id}`}
        label="Model video"
        value=""
        extras=${[{ value: '', label: 'Memuat daftar model dari Topview…' }]}
        list=${[]}
        disabled
      />
      <span class="field-hint" role="status">Durasi dan resolusi muncul setelah daftar terbaca.</span>
    </div>`;
  } else {
    modelField = html`<div class="field">
      <label class="field-label" for=${`clip-model-${clip.id}`}>Model video</label>
      <${ModelPicker}
        id=${`clip-model-${clip.id}`}
        label="Model video"
        value=${clip.model || ''}
        onChange=${chooseModel}
        list=${forMode}
        pinned=${pinned}
        isPreferred=${(item) => Boolean(item.preferred?.[clip.mode])}
        note=${(item) => (item.preferred?.[clip.mode] ? 'bawaan Topview' : '')}
        extras=${[
          { value: '', label: defaultEntry ? `Ikuti default: ${defaultEntry.displayName}` : 'Ikuti default' },
          ...(clip.model && !entry ? [{ value: clip.model, label: `${clip.model} (tidak ada di daftar Topview untuk mode ini)` }] : []),
        ]}
        disabled=${locked}
        describedBy=${`clip-model-${clip.id}-hint`}
      />
      <span id=${`clip-model-${clip.id}-hint`} class="field-hint">${forMode.length} model dari Topview untuk mode ini. Ketik untuk mencari.</span>
    </div>`;
  }

  const roles = task?.roles || [];
  const acceptsEnd = roles.some((role) => role.role === 'end_frame' && role.max > 0);
  const resolutions = task && Array.isArray(task.enums.resolution) ? task.enums.resolution : null;
  const ratios = task && Array.isArray(task.enums.aspectRatio) ? task.enums.aspectRatio : null;
  const hasAudio = task && ('nativeAudio' in task.enums || 'nativeAudio' in task.defaults);
  const audioOn = typeof clip.params.nativeAudio === 'boolean' ? clip.params.nativeAudio : clip.purpose === 'uji-lipsync';
  const resolution = resolutions?.find((item) => sameValue(item, clip.params.resolution)) ?? resolutions?.find((item) => sameValue(item, task.defaults.resolution));
  const testSetup = task && durationOptions(task).length && resolutions?.length
    ? { duration: durationOptions(task)[0], resolution: resolutions.reduce((low, item) => (parseInt(item, 10) < parseInt(low, 10) ? item : low)) }
    : null;
  const canGenerate = ready && videoModels.status === 'ready' && !locked && Boolean(clip.prompt.trim());

  return html`
    <section class="island scene-fields" aria-label=${`Isian klip ${clip.title || 'Tanpa judul'}`}>
      <div class="clip-body">
        <div class="field">
          <label class="field-label" for=${titleId}>Judul klip</label>
          <input id=${titleId} class="input" type="text" maxlength="120" value=${clip.title} disabled=${locked} onInput=${(event) => editClip(clip.id, { title: event.target.value })} />
        </div>
        ${clip.purpose === 'uji-lipsync'
          ? html`<div class="message" role="note">
              <p>Lip sync ke lagu belum terbukti di Topview. Uji dulu satu klip pendek sebelum membuat klip lain dengan cara ini.</p>
              ${testSetup
                ? html`<div class="button-row"><button type="button" class="button" disabled=${locked} onClick=${() => editClip(clip.id, { params: { ...clip.params, ...testSetup } })}>
                    Pakai pengaturan uji: ${testSetup.duration} detik, ${resolutionLabel(testSetup.resolution)}
                  </button></div>`
                : null}
            </div>`
          : null}
        <fieldset class="mode-pick" disabled=${locked}>
          <legend class="field-label">Mode klip</legend>
          ${MODES.map(
            (mode) => html`<label class="mode-option" key=${mode}>
              <input type="radio" name=${`clip-mode-${clip.id}`} checked=${clip.mode === mode} onChange=${() => chooseMode(mode)} />
              <strong>${MODE_TEXT[mode].label}</strong>
              <span class="meta">${MODE_TEXT[mode].hint}</span>
            </label>`,
          )}
        </fieldset>
        <label class="choice">
          <input
            type="checkbox"
            checked=${clip.purpose === 'uji-lipsync'}
            disabled=${locked}
            onChange=${(event) => editClip(clip.id, { purpose: event.target.checked ? 'uji-lipsync' : 'produksi' })}
          />
          Klip uji lip sync (tidak dihitung di durasi klip proyek)
        </label>
        ${modelField}
        ${clip.mode === 'image_to_video'
          ? html`
              <${FramePick} scene=${scene} legend="Frame awal (wajib)" name=${`start-${clip.id}`} value=${clip.startFrame} disabled=${locked} onPick=${(frame) => editClip(clip.id, { startFrame: frame })} />
              ${task && !acceptsEnd
                ? html`<p class="meta">${name} hanya menerima frame awal.${clip.endFrame ? ' Frame akhir yang dipilih tidak bisa dikirim; pilih "Tanpa frame akhir" atau model lain.' : ''}</p>`
                : null}
              ${!task || acceptsEnd || clip.endFrame
                ? html`<${FramePick} scene=${scene} legend="Frame akhir (boleh kosong)" name=${`end-${clip.id}`} value=${clip.endFrame} allowNone disabled=${locked} onPick=${(frame) => editClip(clip.id, { endFrame: frame })} />`
                : null}
            `
          : null}
        ${clip.mode === 'video_edit'
          ? html`
              <${FramePick} scene=${scene} legend="Gambar acuan" name=${`ref-${clip.id}`} value=${clip.startFrame} disabled=${locked} onPick=${(frame) => editClip(clip.id, { startFrame: frame })} />
              ${ready ? html`<${AudioPick} clip=${clip} disabled=${locked} />` : null}
            `
          : null}
        ${task
          ? html`
              <${DurationPick} clip=${clip} task=${task} name=${name} disabled=${locked} />
              <div class="field">
                <span class="field-label" id=${`clip-res-${clip.id}`}>Resolusi</span>
                ${resolutions
                  ? html`<div class="choice-row" role="radiogroup" aria-labelledby=${`clip-res-${clip.id}`}>
                      ${resolutions.map(
                        (option) => html`<label class="choice" key=${option}>
                          <input type="radio" name=${`clip-res-${clip.id}`} checked=${sameValue(option, resolution)} disabled=${locked} onChange=${() => setParam('resolution', option)} />
                          ${resolutionLabel(option)}${sameValue(option, task.defaults.resolution) ? ' (bawaan)' : ''}
                        </label>`,
                      )}
                    </div>`
                  : html`<p class="fixed-value">Tidak ada pilihan resolusi dari Topview untuk model ini.</p>`}
              </div>
              <div class="field">
                ${ratios
                  ? html`<label class="field-label" for=${`clip-ratio-${clip.id}`}>Rasio video</label>
                      <select
                        id=${`clip-ratio-${clip.id}`}
                        class="select"
                        value=${clip.params.aspectRatio ?? ''}
                        disabled=${locked}
                        onChange=${(event) => {
                          const { aspectRatio, ...rest } = clip.params;
                          editClip(clip.id, { params: event.target.value ? { ...rest, aspectRatio: event.target.value } : rest });
                        }}
                      >
                        <option value="">Ikuti bawaan${task.defaults.aspectRatio ? ` (${task.defaults.aspectRatio})` : ''}</option>
                        ${ratios.map((option) => html`<option key=${option} value=${option}>${option}</option>`)}
                      </select>`
                  : html`<span class="field-label">Rasio video</span>
                      <p class="fixed-value">${clip.mode === 'text_to_video' ? 'Tidak ada pilihan rasio dari Topview untuk model ini.' : 'Mengikuti frame awal.'}</p>`}
              </div>
              <div class="field">
                <span class="field-label">Suara</span>
                ${hasAudio
                  ? html`<label class="choice">
                        <input type="checkbox" checked=${audioOn} disabled=${locked} onChange=${(event) => setParam('nativeAudio', event.target.checked)} />
                        Suara bawaan model
                      </label>
                      <span class="field-hint">
                        Model membuat suara sendiri di klip; Topview tidak menjamin bahasa atau lirik apa pun. Bawaannya mati
                        untuk klip produksi (lagu dipasang terpisah) dan nyala untuk klip uji lip sync.
                      </span>`
                  : html`<p class="fixed-value">Daftar Topview tidak menyebut suara bawaan untuk model ini.</p>`}
              </div>
            `
          : null}
        <div class="field">
          <div class="field-head">
            <label class="field-label" for=${promptId}>Prompt gerak</label>
            <span class="field-hint numeric">${clip.prompt.length} / ${PROMPT_LIMIT}</span>
          </div>
          <textarea
            id=${promptId}
            class="textarea textarea-prompt"
            rows="5"
            maxlength=${PROMPT_LIMIT}
            value=${clip.prompt}
            disabled=${locked}
            onInput=${(event) => editClip(clip.id, { prompt: event.target.value })}
          ></textarea>
          <span class="field-hint">Ikut dikirim ke Topview, jadi ditulis dalam bahasa Inggris. Gaya visual ditambahkan di belakangnya.</span>
        </div>
        ${!locked && ready && videoModels.status === 'ready' && source !== 'none' ? html`<${ClipEstimate} clip=${clip} ready=${Boolean(clip.prompt.trim())} />` : null}
        <div class="button-row">
          <button
            type="button"
            class="button button-generate scene-generate"
            disabled=${!canGenerate}
            onClick=${() => openDialog({ type: 'video-generate', clipIds: [clip.id] })}
          >
            <${Icon} name="paper-plane-tilt" />${clip.videos.length ? 'Generate versi baru' : clip.purpose === 'uji-lipsync' ? 'Generate klip uji' : 'Generate klip'}
          </button>
          ${!clip.prompt.trim() ? html`<span class="field-hint">Isi prompt gerak dulu.</span>` : null}
        </div>
        <${ClipActions} scene=${scene} clip=${clip} />
      </div>
    </section>
  `;
}

/** Hapus klip di baris sendiri di bawah Naikkan dan Turunkan, sama dengan Hapus scene (SceneFormActions di scene-view.js). */
export function ClipActions({ scene, clip }) {
  const index = scene.clips.indexOf(clip);
  return html`
    <div class="button-row">
      <button type="button" class="button" disabled=${index === 0} onClick=${() => attempt(() => moveClip(clip.id, -1))}>Naikkan</button>
      <button type="button" class="button" disabled=${index === scene.clips.length - 1} onClick=${() => attempt(() => moveClip(clip.id, 1))}>Turunkan</button>
    </div>
    <div class="button-row delete-row">
      <button type="button" class="button button-danger" disabled=${isBusy(clip)} onClick=${() => askDeleteClip(clip)}><${Icon} name="trash" />Hapus klip</button>
    </div>
  `;
}

export const askDeleteClip = (clip) =>
  openDialog({
    type: 'confirm',
    title: `Hapus klip "${clip.title || 'Tanpa judul'}"?`,
    body: clip.videos.length
      ? `Klip dan ${clip.videos.length} videonya (dibuat dengan kredit) dikeluarkan dari proyek. Berkas video dipindah ke folder trash proyek. Video di canvas Topview tidak dihapus.`
      : 'Klip ini dihapus dari proyek. Canvas Topview tidak berubah.',
    confirmLabel: 'Hapus klip',
    onConfirm: () => deleteClip(clip.id),
  });

// ---------- Ringkasan durasi (V5) ----------

export function DurationSummary() {
  const { project, videoModels, clipEstimates, music } = useStore();
  const summary = summarizeDurations(project, videoModels.list, clipEstimates, songSeconds(music, project.settings));
  const fromTrack = Boolean(music.data?.activeTrackId) && summary.song === music.songDurationSec;
  const { done, pending, credits } = summary.total;
  const amount = (bucket) => `${bucket.seconds} detik, ${bucket.count} klip${bucket.unknown ? ` (${bucket.unknown} tanpa durasi)` : ''}`;
  return html`
    <section class="island" aria-labelledby="dur-title">
      <h2 id="dur-title" class="label-caps">Durasi klip proyek</h2>
      <ul class="dur-list">
        <li><span class="meta">Klip selesai</span><span class="numeric">${amount(done)}</span></li>
        <li><span class="meta">Belum dibuat</span><span class="numeric">${amount(pending)}</span></li>
        <li><span class="meta">Panjang lagu</span><span class="numeric">${summary.song === null ? 'Belum diketahui' : `${formatSeconds(summary.song)} (${summary.song} detik, ${fromTrack ? 'lagu aktif' : 'isian Pengaturan'})`}</span></li>
        ${summary.gap !== null
          ? html`<li><span class="meta">Selisih</span><span class="numeric">${summary.gap === 0 ? 'Pas' : summary.gap > 0 ? `Kurang ${summary.gap} detik` : `Lebih ${-summary.gap} detik`}</span></li>`
          : null}
        ${pending.count
          ? html`<li>
              <span class="meta">Perkiraan klip belum dibuat</span>
              <span class="numeric">${credits.known ? `${formatCredit(credits.sum)} kredit` : 'Belum dihitung'}${credits.unknown ? `, ${credits.unknown} klip tanpa angka` : ''}</span>
            </li>`
          : null}
      </ul>
      <p class="meta">
        ${summary.song === null
          ? 'Belum ada lagu aktif, jadi total klip belum bisa dibandingkan dengan lagu. Pilih lagu aktif di tab Musik, atau isi panjangnya di Pengaturan.'
          : 'Klip uji lip sync tidak dihitung.'}
        ${' '}Perkiraan kredit diambil dari hitungan terakhir di isian klip atau dialog Generate.
      </p>
      <a class="link-target" href=${projectHref('pengaturan')}>Buka Pengaturan</a>
    </section>
  `;
}

// ---------- Dialog konfirmasi (layar 7) ----------

function planMeta(item) {
  const p = item.parameters;
  const parts = [item.modelName + (item.modelSource === 'clip' ? '' : item.modelSource === 'project' ? ' (default proyek)' : ' (bawaan Topview)')];
  parts.push((MODE_TEXT[item.taskType]?.label || item.taskType).toLowerCase());
  if (p.duration !== undefined) parts.push(`${p.duration} detik`);
  if (p.resolution !== undefined) parts.push(resolutionLabel(p.resolution));
  if (p.aspectRatio !== undefined) parts.push(p.aspectRatio);
  if (typeof p.nativeAudio === 'boolean') parts.push(`suara bawaan ${p.nativeAudio ? 'nyala' : 'mati'}`);
  if (p.draftMode) parts.push('draft');
  return parts.join(' · ');
}

export function VideoGenerateDialog({ clipIds }) {
  const { project } = useStore();
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setPlan(null);
    previewClips(clipIds)
      .then((data) => !cancelled && setPlan(data))
      .catch((err) => !cancelled && setError(err));
    return () => {
      cancelled = true;
    };
  }, [round]);

  const ready = plan ? plan.items.filter((item) => !item.problems.length) : [];
  const enough = plan ? plan.balance >= plan.total : false;
  const allTest = plan && plan.items.every((item) => item.purpose === 'uji-lipsync');
  const sceneOf = (sceneId) => project.scenes.find((scene) => scene.id === sceneId);
  const times = useSceneTimes();

  const send = async () => {
    setSending(true);
    try {
      await startClips(ready.map((item) => item.clipId), plan.previewId);
      closeDialog();
    } catch (err) {
      setError(err);
      setSending(false);
    }
  };

  const needsSetup = error && (error.code === 'NOT_CONNECTED' || /canvas/i.test(error.message));
  const stale = error?.code === 'preview-stale';
  const count = ready.length || '';
  const footer = html`
    <button type="button" class="button" onClick=${closeDialog}>${plan && ready.length && !enough ? 'Ubah klip' : 'Batal'}</button>
    ${needsSetup
      ? html`<a class="button" href=${projectHref('pengaturan')} onClick=${closeDialog}>Buka Pengaturan</a>`
      : stale
        ? html`<button type="button" class="button" onClick=${() => setRound((n) => n + 1)}>Hitung ulang</button>`
        : html`<button type="button" class="button button-generate" disabled=${!plan || !ready.length || !enough || sending} onClick=${send}>
            ${sending ? 'Mengirim…' : `Generate ${count} klip${allTest ? ' uji' : ''}`}
          </button>`}
  `;

  return html`
    <${Dialog} title=${allTest ? 'Generate klip uji lip sync' : 'Generate klip'} onClose=${closeDialog} footer=${footer}>
      ${error ? html`<p class="message message-error" role="alert">${error.message}</p>` : null}
      ${!plan && !error ? html`<p class="meta" role="status">Menghitung biaya di Topview…</p>` : null}
      ${plan
        ? html`
            <p class="prose">
              Klip dibuat di canvas <strong>${plan.canvasName || 'terpilih'}</strong> lalu disalin ke aplikasi ini. Kredit
              terpotong begitu dikirim dan tidak bisa dibatalkan.
            </p>
            <ul class="plan-list">
              ${plan.items.map((item) => {
                const scene = sceneOf(item.sceneId);
                const frames = (item.inputDetails || []).filter((input) => input.panelId);
                const audio = (item.inputDetails || []).filter((input) => input.role === 'reference_audio');
                return html`
                  <li class="plan-item" key=${item.clipId}>
                    <div class="plan-row">
                      <strong>${item.sceneTitle} / ${item.clipTitle}</strong>
                      ${item.problems.length ? null : html`<span class="numeric">${formatCredit(item.estimate)} kredit</span>`}
                    </div>
                    ${item.problems.map((problem) => html`<p class="plan-problem">Dilewati: ${problem}</p>`)}
                    ${item.taskType ? html`<p class="meta">${planMeta(item)}</p>` : null}
                    ${times.get(item.sceneId)?.kind === 'perkiraan'
                      ? html`<p class="ref-state waktu-perkiraan">
                          <${Icon} name="info" />
                          <span>
                            Waktu scene ini masih perkiraan (${formatSpan(times.get(item.sceneId))}). Klip tetap bisa dibuat;
                            tandai waktunya di Musik, langkah Waktu, bila klip harus pas dengan lagu.
                          </span>
                        </p>`
                      : null}
                    ${frames.length && scene
                      ? html`<div class="clip-frames">
                          ${frames.map((input) => {
                            const found = frameImage(scene, input);
                            const label = input.role === 'end_frame' ? 'Akhir' : input.role === 'start_frame' ? 'Awal' : 'Acuan';
                            return found
                              ? html`<figure key=${input.role}><img src=${imageUrl(found.image)} alt="" /><figcaption>${label}: ${found.panel.title}</figcaption></figure>`
                              : null;
                          })}
                        </div>`
                      : null}
                    ${audio.length
                      ? html`<p>Audio acuan: ${audio.map((input) => `${input.title || 'tanpa judul'}${input.durationMs !== null ? ` (${Math.round(input.durationMs / 100) / 10} detik)` : ''}`).join(', ')}.</p>`
                      : null}
                    ${item.purpose === 'uji-lipsync'
                      ? html`<p class="meta">Uji ini menjawab satu pertanyaan: apakah bibir mengikuti audio acuan. Hasilnya dinilai sendiri setelah jadi.</p>`
                      : null}
                    ${item.postpaid ? html`<p class="meta">Biaya akhir bisa mengikuti durasi asli hasil (Topview menyebut perkiraan ini postpaid).</p>` : null}
                    ${item.notes.map((note) => html`<p class="meta">${note}</p>`)}
                    ${item.prompt
                      ? html`<details><summary>Lihat prompt yang dikirim</summary><pre class="plan-prompt">${item.prompt}</pre></details>`
                      : null}
                  </li>
                `;
              })}
            </ul>
            <${CreditNotice} items=${ready} total=${plan.total} balance=${plan.balance} />
            <div class="totals">
              <div class="totals-row"><span>Perkiraan biaya ${ready.length} klip</span><strong>${formatCredit(plan.total)} kredit</strong></div>
              <div class="totals-row"><span>Saldo sekarang</span><strong>${formatCredit(plan.balance)} kredit</strong></div>
              <div class="totals-row"><span>Perkiraan sisa</span><strong>${formatCredit(plan.balance - plan.total)} kredit</strong></div>
            </div>
            ${ready.length && !enough
              ? html`<div class="message message-error" role="alert">
                  <p class="message-title">Saldo tidak cukup untuk klip ini.</p>
                  <p>Pendekkan durasi, turunkan resolusi, atau isi saldo di topview.ai.</p>
                </div>`
              : null}
            ${!ready.length
              ? html`<p class="message message-error" role="alert">Tidak ada klip yang siap dikirim. Perbaiki catatan di atas dulu.</p>`
              : null}
          `
        : null}
    <//>
  `;
}

// ---------- Pengaturan (layar 3) ----------

export function VideoSettingsSection({ settings, ready }) {
  const { videoModels } = useStore();
  const pinned = useMemo(() => [settings.videoModel], [videoModels.list]); // beku, lihat ModelPicker
  const withI2v = videoModels.list.filter((item) => item.tasks.image_to_video);
  const preferred = withI2v.find((item) => item.preferred?.image_to_video);
  const saved = settings.videoModel && videoModels.list.find((item) => item.model === settings.videoModel);
  const count = (task) => videoModels.list.filter((item) => item.tasks[task]).length;

  let body;
  if (!ready) body = html`<p class="prose meta">Daftar model video dibaca dari Topview. Hubungkan akun dan pilih canvas dulu.</p>`;
  else if (videoModels.status === 'error') {
    body = html`<div class="message message-error" role="alert">
      <p>Daftar model video tidak bisa dimuat: ${videoModels.error}</p>
      <button type="button" class="button" onClick=${() => loadVideoModels({ refresh: true })}>Muat ulang</button>
    </div>`;
  } else if (videoModels.status !== 'ready') body = html`<p class="meta" role="status">Memuat daftar model video dari Topview…</p>`;
  else {
    body = html`
      <div class="field">
        <label class="field-label" for="set-model-video">Model video bawaan proyek</label>
        <${ModelPicker}
          id="set-model-video"
          label="Model video bawaan proyek"
          value=${settings.videoModel || ''}
          onChange=${(value) => editSettings({ videoModel: value || null })}
          list=${videoModels.list}
          pinned=${pinned}
          isPreferred=${(item) => Boolean(item.preferred?.image_to_video)}
          extras=${[
            { value: '', label: `Ikuti bawaan Topview${preferred ? ` (${preferred.displayName})` : ''}` },
            ...(settings.videoModel && !saved ? [{ value: settings.videoModel, label: `${settings.videoModel} (tidak tersedia)` }] : []),
          ]}
          describedBy="set-model-video-hint"
        />
        <span id="set-model-video-hint" class="field-hint">Dipakai klip yang memilih "Ikuti default", bila model ini mendukung mode klipnya. Durasi, resolusi, dan suara dipilih per klip.</span>
      </div>
      <p class="meta">
        ${count('image_to_video')} model video dari gambar, ${count('text_to_video')} dari teks, ${count('video_edit')} untuk edit dengan acuan.
        Terakhir dibaca ${formatTime(videoModels.readAt)}, versi daftar ${String(videoModels.capabilityVersion || '').replace('sha256:', '').slice(0, 7)}.
      </p>
      <div class="button-row"><button type="button" class="button" onClick=${() => loadVideoModels({ refresh: true })}>Muat ulang daftar</button></div>
    `;
  }
  return html`
    <section class="settings-section" aria-labelledby="set-video">
      <h2 id="set-video" class="label-caps">Model video bawaan proyek</h2>
      ${body}
    </section>
  `;
}

export function SongSection({ settings }) {
  const { music } = useStore();
  const active = music.data?.tracks.find((track) => track.id === music.data.activeTrackId) || null;
  const [text, setText] = useState(settings.songDurationSec === null ? '' : formatSeconds(settings.songDurationSec));
  const parsed = parseSongLength(text);
  const invalid = Number.isNaN(parsed) || (parsed !== null && (parsed < 1 || parsed > 3600));
  const onInput = (event) => {
    setText(event.target.value);
    const value = parseSongLength(event.target.value);
    if (value === null || (Number.isFinite(value) && value >= 1 && value <= 3600)) editSettings({ songDurationSec: value });
  };
  return html`
    <section class="settings-section" aria-labelledby="set-song">
      <h2 id="set-song" class="label-caps">Lagu</h2>
      ${settings.songDurationSec === null
        ? html`<p class="prose">Panjang lagu belum diisi, jadi total klip belum bisa dibandingkan dengan lagu.</p>`
        : null}
      <div class="field">
        <label class="field-label" for="song-length">Panjang lagu (menit:detik)</label>
        <input
          id="song-length"
          class="input"
          type="text"
          inputmode="numeric"
          placeholder="m:dd"
          value=${text}
          aria-invalid=${invalid ? 'true' : null}
          aria-describedby="song-hint"
          onInput=${onInput}
        />
        <span id="song-hint" class=${invalid ? 'field-hint status-error' : 'field-hint'}>
          ${invalid ? 'Tulis seperti 3:05, atau jumlah detik (1 sampai 3600).' : 'Hanya untuk membandingkan durasi klip, tidak dikirim ke Topview.'}
        </span>
      </div>
      ${active
        ? html`<p class="meta">Ringkasan klip memakai panjang lagu aktif "${active.title}" (${formatSeconds(active.durationSec)}). Isian ini dipakai bila belum ada lagu aktif.</p>`
        : null}
    </section>
  `;
}
