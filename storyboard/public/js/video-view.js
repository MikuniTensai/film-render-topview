// Klip video per scene (RENCANA-VIDEO V7, mockup/2026-11-25-model-video layar 3 sampai 7). Semua pilihan model,
// durasi, resolusi, rasio, dan suara diisi dari jawaban server (capabilities hidup); tidak ada daftar tetap di sini.
import { html, useEffect, useMemo, useRef, useState } from '/vendor/preact-htm.js';
import {
  addSubClips,
  attempt,
  cancelJob,
  cancelQueuedClip,
  clipPolishJob,
  markJobSeen,
  notify,
  projectAssets,
  startClipPolishJob,
  closeDialog,
  deleteClip,
  editClip,
  flushSaves,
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
import { clipModel, durationOptions, editTakesFaces, formatSeconds, parseSongLength, summarizeDurations } from './video-summary.js';
import { songSeconds } from './musik.js';
import { useSceneTimes } from './scene-lagu-view.js';
import { formatSpan } from './scene-lagu.js';
import { ClaudeError, DiffBoxes, RunBox } from './claude-view.js';
import { mentionHistory, toDisplay, toStored } from './mention.js';
import { DURATION_WARNING_TEXT, durationWarning, recommendDuration } from './durasi-klip.js';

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

function DurationPick({ clip, task, name, disabled, advice }) {
  const options = durationOptions(task);
  if (!options.length) return html`<div class="field"><span class="field-label">Durasi klip</span><p class="fixed-value">Topview tidak memberi pilihan durasi untuk model ini.</p></div>`;
  // Klip yang belum memilih memakai rekomendasi (sama dengan resolveVideoParams di server), bukan bawaan Topview.
  const fallback = options.includes(advice?.seconds) ? advice.seconds : options.find((item) => item >= 5) ?? options[options.length - 1];
  const value = options.includes(clip.params.duration) ? clip.params.duration : fallback;
  const warning = clip.params.duration === undefined ? null : durationWarning(clip.params.duration, advice?.seconds);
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
      <span class="field-hint">${name}: ${range}.${clip.params.duration === undefined ? ' Klip ini belum memilih durasi, jadi memakai rekomendasi.' : ''}</span>
      ${advice
        ? html`<p class="meta" data-testid="rekomendasi-durasi">
              Rekomendasi: ${advice.seconds} detik (${advice.reason}).${warning ? ` Durasi ${value} detik ${DURATION_WARNING_TEXT[warning]}.` : ''}
            </p>
            ${clip.params.duration !== advice.seconds
              ? html`<div class="button-row">
                  <button type="button" class="button" disabled=${disabled} onClick=${() => set(advice.seconds)}>Pakai rekomendasi</button>
                </div>`
              : null}`
        : null}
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

/**
 * Prompt gerak dengan sebutan tampil sebagai @Nama dan tersimpan sebagai token, supaya tag wajah dari Claude terbaca.
 * Menyunting di dalam sebutan mengubahnya jadi teks biasa, sama dengan Prompt visual panel.
 */
function MotionPrompt({ clip, id, disabled, field = 'prompt' }) {
  const assets = projectAssets();
  const names = assets.map((asset) => `${asset.id}:${asset.name}`).join('|');
  const value = clip[field] || '';
  const shown = useRef(null);
  const history = useRef(null);
  if (!history.current) history.current = mentionHistory();
  if (!shown.current || shown.current.stored !== value || shown.current.names !== names) {
    shown.current = { stored: value, names, ...toDisplay(value, assets) };
    history.current.remember(shown.current);
  }
  const onInput = (event) => {
    const el = event.currentTarget;
    const before = shown.current;
    const mentions = history.current.next(before, el.value, event.inputType);
    const stored = toStored(el.value, mentions);
    if (stored.length > PROMPT_LIMIT) {
      // Batas server berlaku untuk teks tersimpan (token 18 karakter), jadi maxlength textarea tidak bisa dipakai.
      const caret = Math.max(0, el.selectionStart - (el.value.length - before.text.length));
      el.value = before.text;
      el.setSelectionRange(caret, caret);
      return;
    }
    shown.current = { stored, names, text: el.value, mentions };
    history.current.remember(shown.current);
    editClip(clip.id, { [field]: stored });
  };
  return html`<textarea
    id=${id}
    class="textarea textarea-prompt"
    rows="5"
    value=${shown.current.text}
    disabled=${disabled}
    aria-describedby=${`${id}-hint`}
    onInput=${onInput}
  ></textarea>`;
}

/**
 * Sempurnakan Prompt gerak dengan Claude (kontrak-claude.md bagian 4.8), pola PanelClaude di scene-view.js: draf hanya
 * di job, Ay melihat sebelum dan sesudah, lalu "Pakai" menyimpan lewat PATCH clips/<cid>.
 */
function ClipClaude({ clip, locked, ready }) {
  const { claudeSeen } = useStore();
  const job = clipPolishJob(clip.id);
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
  const hintId = `clip-claude-${clip.id}-hint`;
  const start = () =>
    act(async () => {
      if (job) markJobSeen(job.id);
      await startClipPolishJob(clip.id);
    });
  const startId = `clip-claude-${clip.id}-mulai`;
  // Tombol yang ditekan hilang bersama bagian tinjau (BUG-KSC-2). Tombol Sempurnakan dan kotak Prompt gerak tetap
  // elemen yang sama sesudah digambar ulang, jadi fokus dipindah sebelum bagian tinjau ditutup.
  const focusOn = (id) => (document.getElementById(id) || document.getElementById(`clip-prompt-${clip.id}`))?.focus();
  const close = () => {
    focusOn(startId);
    markJobSeen(job.id);
  };
  const shown = (stored) => toDisplay(stored, projectAssets()).text;
  const use = () => {
    const { prompt, scenePrompt } = job.result;
    focusOn(`clip-prompt-${clip.id}`);
    // Prompt adegan dan Prompt gerak disimpan dalam satu PATCH.
    editClip(clip.id, scenePrompt === undefined ? { prompt } : { prompt, scenePrompt });
    markJobSeen(job.id);
    notify('info', scenePrompt === undefined ? 'Prompt gerak diganti tulisan Claude.' : 'Prompt adegan dan Prompt gerak diganti tulisan Claude.');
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

  if (job?.status === 'running') {
    return html`
      <div class="lirik-claude">
        <${RunBox}
          title=${job.attempt >= 2 ? 'Claude menulis ulang lebih ringkas (percobaan kedua)' : 'Claude sedang menyempurnakan prompt gerak'}
          since=${job.startedAt}
        >
          ${job.attempt >= 2
            ? html`<p class="meta">Tulisan pertama membuat prompt akhir lebih panjang dari batas Topview, jadi Claude diminta menulis ulang sekali dengan angka kelebihannya.</p>`
            : null}
          <p class="meta">Claude membaca Prompt gerak saat tombol ditekan. Bila kamu mengetik selama menunggu, draf tidak bisa dipakai tanpa menulis ulang. Batas waktu ${Math.round(job.timeoutMs / 60000)} menit.</p>
        <//>
        <div class="button-row">
          <button type="button" class="button" disabled=${busy} onClick=${() => act(() => cancelJob(job.id))}>
            ${busy ? 'Membatalkan…' : 'Batalkan penulisan'}
          </button>
        </div>
        ${problemBlock}
      </div>
    `;
  }

  const fresh = job && !claudeSeen[job.id] ? job : null;
  const drafted = fresh?.status === 'done' ? fresh.result : null;
  // Ketikan selama Claude menulis tidak ditimpa diam-diam (BUG-KSC-4); pola sama dengan PanelClaude.
  const changed = !drafted
    ? null
    : drafted.basePrompt !== undefined && drafted.basePrompt !== clip.prompt
      ? 'Prompt gerak'
      : drafted.baseScenePrompt !== undefined && drafted.baseScenePrompt !== (clip.scenePrompt || '')
        ? 'Prompt adegan'
        : null;
  const stale = Boolean(changed);
  const blocked = locked
    ? 'Klip ini sedang dibuat. Prompt gerak bisa disempurnakan lagi setelah selesai.'
    : !ready
      ? 'Hubungkan Topview dan pilih canvas dulu di Pengaturan. Jatah karakter dan acuan wajah karakter dibaca dari canvas.'
      : null;
  const review = drafted
    ? html`
        <section class="lirik-claude" aria-labelledby=${`clip-claude-${clip.id}-judul`}>
          <h3 id=${`clip-claude-${clip.id}-judul`} class="field-label">Tulisan Claude, periksa dulu</h3>
          ${drafted.scenePrompt !== undefined
            ? html`<${DiffBoxes}
                current=${clip.scenePrompt ? shown(clip.scenePrompt) : '(kosong: prompt panel frame dan deskripsi karakter dipakai)'}
                proposed=${shown(drafted.scenePrompt)}
                labels=${['Prompt adegan, sekarang', 'Prompt adegan, tulisan Claude']}
              />`
            : null}
          <${DiffBoxes} current=${shown(clip.prompt)} proposed=${shown(drafted.prompt)} labels=${['Prompt gerak, sekarang', 'Prompt gerak, tulisan Claude']} />
          <p class="meta numeric">Prompt akhir ke Topview dengan tulisan ini: ${drafted.chars.toLocaleString('id-ID')} dari ${drafted.limit.toLocaleString('id-ID')} karakter.</p>
          ${drafted.notes.map((note) => html`<p class="ref-state" key=${note}><${Icon} name="warning" /><span>${note}</span></p>`)}
          ${stale
            ? html`<p class="message" role="status">${changed} sudah berubah sejak Claude mulai menulis, jadi draf ini tidak bisa dipakai tanpa menimpa ketikanmu. Tulis ulang dengan Claude, atau buang draf.</p>`
            : html`<p class="meta">
                ${drafted.scenePrompt !== undefined
                  ? 'Memakai draf mengganti Prompt adegan dan Prompt gerak sekaligus. Prompt adegan dikirim menggantikan prompt panel frame dan deskripsi karakter. Aplikasi tidak menyimpan teks lamanya.'
                  : 'Memakai draf mengganti Prompt gerak. Aplikasi tidak menyimpan teks lamanya.'}
              </p>`}
          <div class="button-row">
            <button type="button" class="button" disabled=${busy} onClick=${close}>Buang draf</button>
            <button type="button" class="button" disabled=${busy || locked || stale} onClick=${use}>Pakai tulisan Claude</button>
          </div>
        </section>
      `
    : null;

  const finished =
    fresh && (fresh.status === 'failed' || fresh.status === 'cancelled')
      ? fresh.status === 'cancelled'
        ? html`<p class="message" role="status">Penulisan dibatalkan. Prompt gerak tidak berubah.</p>`
        : html`<${ClaudeError} error=${fresh.error} context="klip" timeoutMs=${fresh.timeoutMs} onRetry=${blocked ? null : start}>
              <button type="button" class="button" onClick=${close}>Tutup</button>
            <//>
            ${fresh.overflow ? html`<${OverflowDraft} clip=${clip} overflow=${fresh.overflow} shown=${shown} />` : null}`
      : null;

  return html`
    <div class="lirik-claude">
      ${review}
      ${finished}
      <div class="button-row">
        <button id=${startId} type="button" class="button" disabled=${busy || Boolean(blocked)} aria-describedby=${hintId} onClick=${start}>
          ${busy ? 'Memulai…' : drafted ? 'Tulis ulang dengan Claude' : 'Sempurnakan dengan Claude'}
        </button>
      </div>
      <p id=${hintId} class="meta">
        ${blocked ||
        'Claude menyusun ulang klip dari struktur cerita scene: Prompt adegan (siapa, di mana, urutan beat, ciri karakter) yang menggantikan prompt panel frame, dan Prompt gerak sebagai arahan sutradara, dengan wajah karakter dijaga sesuai acuan di canvas Topview. Keduanya dibuat muat batas prompt Topview. Hasilnya draf yang kamu tinjau dulu, dan tidak memotong kredit Topview.'}
      </p>
      ${problemBlock}
    </div>
  `;
}

/**
 * Tulisan Claude yang tetap terlalu panjang sesudah ditulis ulang: ditampilkan supaya Ay bisa menyalin dan menyunting
 * sendiri. Pakai nonaktif karena prompt itu akan ditolak pratinjau.
 */
function OverflowDraft({ clip, overflow, shown }) {
  const reasonId = `clip-claude-${clip.id}-panjang-alasan`;
  const n = (value) => value.toLocaleString('id-ID');
  const reason = `Tidak bisa dipakai: prompt akhirnya ${n(overflow.chars)} karakter, lebih ${n(overflow.chars - overflow.limit)} dari batas Topview ${n(overflow.limit)}. Salin bagian yang kamu mau ke kotak di atas lalu pendekkan, atau tekan Coba lagi.`;
  return html`
    <section class="lirik-claude" aria-labelledby=${`clip-claude-${clip.id}-panjang`}>
      <h3 id=${`clip-claude-${clip.id}-panjang`} class="field-label">Tulisan Claude yang terlalu panjang</h3>
      <${DiffBoxes}
        current=${clip.scenePrompt ? shown(clip.scenePrompt) : '(kosong: prompt panel frame dan deskripsi karakter dipakai)'}
        proposed=${shown(overflow.scenePrompt)}
        labels=${['Prompt adegan, sekarang', 'Prompt adegan, tulisan Claude']}
      />
      <${DiffBoxes} current=${shown(clip.prompt)} proposed=${shown(overflow.prompt)} labels=${['Prompt gerak, sekarang', 'Prompt gerak, tulisan Claude']} />
      <p id=${reasonId} class="message" role="status">${reason}</p>
      <div class="button-row">
        <button type="button" class="button" disabled aria-describedby=${reasonId}>Pakai tulisan Claude</button>
      </div>
    </section>
  `;
}

/** Panel frame (beserta sub adegan bila framenya lembar storyboard, frameSourcePanelsOf di server) punya Karakter. */
function framesHaveCharacter(project, scene, frames) {
  const sources = frames.filter(Boolean).flatMap((frame) => {
    const panel = scene.panels.find((item) => item.id === frame.panelId);
    const sheet = panel?.images.find((image) => image.id === frame.imageId)?.storyboard;
    const subs = sheet ? (sheet.panelIds?.length ? sheet.panelIds : scene.panels.filter((item) => item.parentId === panel.id).map((item) => item.id)) : [];
    return [panel, ...subs.map((id) => scene.panels.find((item) => item.id === id))].filter(Boolean);
  });
  return sources.some((panel) => (panel.assetIds || []).some((id) => project.assets.find((asset) => asset.id === id)?.kind === 'character'));
}

/** Isian yang ikut berubah saat mode klip diganti: parameter yang tidak sah di mode baru dibuang, frame disesuaikan. */
function modePatch(list, project, scene, clip, mode) {
  const next = clipModel(list, { ...clip, mode }, project.settings).entry?.tasks[mode];
  const patch = { mode, params: cleanParams(next, clip.params) };
  if (mode === 'text_to_video') Object.assign(patch, { startFrame: null, endFrame: null });
  else if (!clip.startFrame) {
    // Sama dengan addClip di server: lembar storyboard tidak pernah dipilih otomatis sebagai frame.
    const panel = scene.panels.find((item) => item.activeImageId && !item.images.find((image) => image.id === item.activeImageId)?.storyboard);
    if (panel) patch.startFrame = { panelId: panel.id, imageId: panel.activeImageId };
  }
  return patch;
}

export const FRAME_MODE_NOTICE =
  'Mode klip pindah ke "Edit dengan acuan" karena frame yang dipilih punya Karakter, supaya wajah aset ikut dikirim. Frame ini jadi acuan aksi dan latar. Kalau tidak mau, pilih lagi "Dari gambar panel" di Mode klip.';

/**
 * Ganti frame awal atau gambar acuan klip (kontrak-video.md butir 14). Satu arah: klip "Dari gambar panel" yang frame-nya
 * pindah ke panel berkarakter ikut pindah ke "Edit dengan acuan", karena wajah aset hanya terkirim di mode itu.
 */
export function pickStartFrame({ project, scene, clip, list }, frame) {
  const toFaces = clip.mode === 'image_to_video' && framesHaveCharacter(project, scene, [frame]) && editTakesFaces(list, clip, project.settings);
  if (!toFaces) return editClip(clip.id, { startFrame: frame });
  editClip(clip.id, { ...modePatch(list, project, scene, clip, 'video_edit'), startFrame: frame });
  notify('info', FRAME_MODE_NOTICE);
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
  const sceneId = `clip-scene-prompt-${clip.id}`;
  const defaultEntry = clipModel(list, { ...clip, model: null }, project.settings).entry;
  // Sama dengan planClip: kunci wajah hanya masuk bila sakelarnya menyala dan panel frame punya Karakter.
  const frames = { image_to_video: [clip.startFrame, clip.endFrame], video_edit: [clip.startFrame] }[clip.mode] || [];
  const frameHasCharacter = framesHaveCharacter(project, scene, frames);
  const faceLockHint = (project.settings.faceLock ?? true) && frameHasCharacter;
  // Peringatan mode (kontrak-video.md butir 14): wajah aset hanya terkirim di "Edit dengan acuan".
  const startPanel = scene.panels.find((panel) => panel.id === clip.startFrame?.panelId);
  const startSheet = clip.mode !== 'text_to_video' ? startPanel?.images.find((image) => image.id === clip.startFrame?.imageId)?.storyboard || null : null;
  const facesOff = clip.mode === 'image_to_video' && frameHasCharacter && editTakesFaces(list, clip, project.settings);

  const chooseMode = (mode) => editClip(clip.id, modePatch(list, project, scene, clip, mode));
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
  // Rekomendasi durasi dari fungsi yang sama dengan pratinjau server (public/js/durasi-klip.js).
  const advice = task ? recommendDuration({ scene, clip, options: durationOptions(task), soundOn: Boolean(hasAudio && audioOn) }) : null;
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
              <input id=${`clip-mode-${clip.id}-${mode}`} type="radio" name=${`clip-mode-${clip.id}`} checked=${clip.mode === mode} onChange=${() => chooseMode(mode)} />
              <strong>${MODE_TEXT[mode].label}</strong>
              <span class="meta">${MODE_TEXT[mode].hint}</span>
            </label>`,
          )}
        </fieldset>
        ${facesOff || startSheet
          ? html`<div class="message" role="note" data-testid="peringatan-wajah-aset">
              ${facesOff
                ? html`<p class="message-title">Wajah aset karakter tidak dikirim di mode ini.</p>
                    <p>
                      Video mengikuti wajah yang tergambar di frame awal${startSheet ? ' (lembar storyboard)' : ''}, jadi wajahnya bisa kurang mirip.
                      "Pakai acuan wajah aset" mengganti mode ke Edit dengan acuan: gambar wajah dari aset Karakter jadi acuan wajah, dan frame
                      ini tetap ikut sebagai acuan aksi dan latar.
                    </p>
                    <div class="button-row">
                      <button
                        type="button"
                        class="button"
                        disabled=${locked}
                        onClick=${() => {
                          // Tombol ini hilang bersama peringatannya; fokus pindah ke pilihan mode yang baru (BUG-W3).
                          document.getElementById(`clip-mode-${clip.id}-video_edit`)?.focus();
                          chooseMode('video_edit');
                        }}
                      >
                        Pakai acuan wajah aset
                      </button>
                    </div>`
                : null}
              ${startSheet && clip.mode === 'image_to_video'
                ? html`<p class="message-title">Lembar storyboard tidak bisa jadi frame awal.</p>
                    <p>
                      Frame awal ini lembar storyboard ${startSheet.frames} frame, jadi video akan mulai dari gambar grid itu. Klip ini ditahan saat
                      generate. "Buat klip per sub" membuat satu klip per sub adegan, masing-masing dengan gambar sub sebagai frame.
                    </p>
                    <div class="button-row">
                      <button type="button" class="button" disabled=${locked} onClick=${() => attempt(() => addSubClips(scene.id, startPanel.id))}>Buat klip per sub</button>
                    </div>`
                : startSheet
                  ? html`<p>
                      Gambar acuan adalah lembar storyboard ${startSheet.frames} frame, jadi grid-nya bisa muncul di video. Untuk adegan per sub, pakai
                      "Buat klip per sub" di daftar klip scene.
                    </p>`
                  : null}
            </div>`
          : null}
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
        ${clip.mode === 'text_to_video'
          ? null
          : // Satu FramePick untuk dua mode: saat mode ikut pindah (pickStartFrame), radio yang sedang difokus tidak dipasang ulang.
            html`<${FramePick}
              scene=${scene}
              legend=${clip.mode === 'video_edit' ? 'Gambar acuan' : 'Frame awal (wajib)'}
              name=${`start-${clip.id}`}
              value=${clip.startFrame}
              disabled=${locked}
              onPick=${(frame) => pickStartFrame({ project, scene, clip, list }, frame)}
            />`}
        ${clip.mode === 'image_to_video'
          ? html`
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
              ${clip.endFrame
                ? html`<p class="meta" data-testid="frame-akhir-tidak-dipakai">
                    Frame akhir yang dipilih di mode "Dari gambar panel" tidak dipakai di mode ini; pilihannya tetap tersimpan bila kamu kembali ke mode itu.
                  </p>`
                : null}
              ${ready ? html`<${AudioPick} clip=${clip} disabled=${locked} />` : null}
            `
          : null}
        ${task
          ? html`
              <${DurationPick} clip=${clip} task=${task} name=${name} disabled=${locked} advice=${advice} />
              <fieldset class="mode-pick" disabled=${locked}>
                <legend class="field-label">Tempo</legend>
                ${[
                  ['normal', 'Normal', 'Kecepatan nyata: gerak dan bicara wajar, tanpa slow motion.'],
                  ['lambat', 'Lambat', 'Slow motion yang disengaja, untuk momen tertentu saja.'],
                ].map(
                  ([value, label, hint]) => html`<label class="mode-option" key=${value}>
                    <input type="radio" name=${`clip-tempo-${clip.id}`} checked=${(clip.tempo || 'normal') === value} onChange=${() => editClip(clip.id, { tempo: value })} />
                    <strong>${label}</strong>
                    <span class="meta">${hint}</span>
                  </label>`,
                )}
              </fieldset>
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
        ${clip.scenePrompt
          ? html`<div class="field">
              <div class="field-head">
                <label class="field-label" for=${sceneId}>Prompt adegan klip</label>
                <span class="field-hint numeric">${clip.scenePrompt.length} / ${PROMPT_LIMIT}</span>
              </div>
              <${MotionPrompt} clip=${clip} id=${sceneId} disabled=${locked} field="scenePrompt" />
              <span id=${`${sceneId}-hint`} class="field-hint">
                Ditulis Claude dari struktur cerita scene. Dikirim menggantikan prompt panel frame dan deskripsi karakter, supaya
                prompt akhir muat batas Topview.
              </span>
              <div class="button-row">
                <button type="button" class="button" disabled=${locked} onClick=${() => askBackToPanel(clip)}>Kembali ke prompt panel</button>
              </div>
            </div>`
          : null}
        <div class="field">
          <div class="field-head">
            <label class="field-label" for=${promptId}>Prompt gerak</label>
            <span class="field-hint numeric">${clip.prompt.length} / ${PROMPT_LIMIT}</span>
          </div>
          <${MotionPrompt} clip=${clip} id=${promptId} disabled=${locked} />
          <span id=${`${promptId}-hint`} class="field-hint">
            Ikut dikirim ke Topview, jadi ditulis dalam bahasa Inggris.${clip.scenePrompt
              ? ` Prompt adegan klip di atas dipakai menggantikan prompt panel frame dan deskripsi karakter; gaya visual${faceLockHint ? ' dan kunci wajah' : ''} di belakangnya.`
              : clip.mode === 'text_to_video'
                ? ' Gaya visual ditambahkan di belakangnya.'
                : ` Prompt panel frame beserta tag wajahnya ikut dikirim di depannya${task?.roles.some((role) => role.role === 'reference_image') ? ', kartu wajah karakter panel itu dilampirkan sebagai acuan' : ''}; gaya visual${faceLockHint ? ' dan kunci wajah' : ''} di belakangnya.`}
          </span>
        </div>
        <${ClipClaude} clip=${clip} locked=${locked} ready=${ready} />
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

/** Kosongkan Prompt adegan klip, supaya prompt panel frame dan deskripsi karakter dipakai lagi. */
const askBackToPanel = (clip) =>
  openDialog({
    type: 'confirm',
    title: 'Kembali ke prompt panel?',
    body: 'Prompt adegan klip ini dikosongkan. Prompt panel frame dan deskripsi karakter dipakai lagi; Prompt gerak tidak berubah. Bila prompt panel terlalu panjang, pratinjau akan menyebut porsinya.',
    confirmLabel: 'Kosongkan prompt adegan',
    onConfirm: () => {
      editClip(clip.id, { scenePrompt: '' });
      setTimeout(() => document.getElementById(`clip-prompt-${clip.id}`)?.focus());
    },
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

  // Klip yang durasinya berbeda dari rekomendasi (kontrak-video.md butir 15). Memakai rekomendasi mengubah durasi klip
  // lalu menghitung ulang pratinjau, jadi perkiraan kredit ikut berubah.
  const offAdvice = plan ? plan.items.filter((item) => item.durationAdvice && item.parameters?.duration !== item.durationAdvice.recommended) : [];
  const useAdvice = async () => {
    for (const item of offAdvice) {
      const clip = project.scenes.flatMap((scene) => scene.clips).find((entry) => entry.id === item.clipId);
      if (clip) editClip(clip.id, { params: { ...clip.params, duration: item.durationAdvice.recommended } });
    }
    await flushSaves();
    setPlan(null);
    setRound((n) => n + 1);
  };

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
                // Acuan utama per karakter: gambar wajah aset (`face`), atau kartu bila wajah aset tidak bermention.
                const primaryOf = (assetId) => (item.inputDetails || []).find((input) => input.assetId === assetId && input.face === 'face');
                const faces = (item.inputDetails || []).filter((input) => input.face === 'face' || (input.face === 'card' && !primaryOf(input.assetId)));
                const wardrobe = (assetId) => Boolean(primaryOf(assetId) && (item.inputDetails || []).some((input) => input.face === 'card' && input.assetId === assetId));
                // "Wajah aset Vinka (+1 detail wajah, kartu busana)": tambahan per karakter dalam satu kurung.
                const extras = (assetId) => {
                  const parts = [details(assetId) ? `+${details(assetId)} detail wajah` : null, wardrobe(assetId) ? 'kartu busana' : null].filter(Boolean);
                  return parts.length ? ` (${parts.join(', ')})` : '';
                };
                const details = (assetId) => (item.inputDetails || []).filter((input) => input.face === 'detail' && input.assetId === assetId).length;
                return html`
                  <li class="plan-item" key=${item.clipId}>
                    <div class="plan-row">
                      <strong>${item.sceneTitle} / ${item.clipTitle}</strong>
                      ${item.problems.length ? null : html`<span class="numeric">${formatCredit(item.estimate)} kredit</span>`}
                    </div>
                    ${item.problems.map((problem) => html`<p class="plan-problem">Dilewati: ${problem}</p>`)}
                    ${item.taskType ? html`<p class="meta">${planMeta(item)}</p>` : null}
                    ${item.durationAdvice
                      ? html`<p class="meta" data-testid="durasi-vs-rekomendasi">
                          Durasi ${item.parameters?.duration ?? '?'} detik${item.durationAdvice.chosen === null ? ' (belum dipilih, memakai rekomendasi)' : ''} · rekomendasi ${item.durationAdvice.recommended} detik (${item.durationAdvice.reason}).
                        </p>
                        ${item.durationAdvice.warning
                          ? html`<p class="ref-state"><${Icon} name="warning" /><span>Durasi ini ${DURATION_WARNING_TEXT[item.durationAdvice.warning]}.</span></p>`
                          : null}`
                      : null}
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
                    ${faces.length
                      ? html`<p>Acuan wajah otomatis: ${faces.map((input) => `${input.title}${extras(input.assetId)}`).join(', ')}.</p>`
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
            ${offAdvice.length
              ? html`<div class="button-row">
                  <button type="button" class="button" onClick=${() => attempt(useAdvice)}>Pakai rekomendasi untuk semua klip</button>
                  <span class="meta">${offAdvice.length} klip memakai durasi yang berbeda dari rekomendasi. Perkiraan biaya dihitung ulang.</span>
                </div>`
              : null}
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
