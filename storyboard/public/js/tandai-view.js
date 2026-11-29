// Tandai bagian: buat ulang satu bagian gambar panel lewat Codex (TD5 dan tombol TD6). Mockup: mockup/2026-11-26-tandai/
// index.html v1, SETUJU (keputusan Ay no. 43). API: docs/kontrak-tandai.md. Satu tanda per kirim; beberapa tanda
// sekali kirim menyusul di TD8, jadi nomor tanda di layar selalu 1.
import { html, useEffect, useMemo, useRef, useState } from '/vendor/preact-htm.js';
import {
  assetImageUrl,
  cancelQueued,
  closeDialog,
  decideMark,
  editSettings,
  findPanel,
  getMarkOptions,
  getState,
  imageUrl,
  loadModels,
  markFileUrl,
  notify,
  openAsset,
  openDialog,
  previewMark,
  projectHref,
  setTandai,
  startMark,
  startMarkTextJob,
  useStore,
} from './store.js';
import { Dialog, Elapsed, cssAspect, parametersLabel } from './ui.js';
import { Icon } from './icons.js';
import { RunBox } from './claude-view.js';
import { ClaudeFill } from './busana-view.js';
import { MarkFailure, ModelPicker } from './komponen.js';
import {
  MARK_LIMITS,
  addStrokePoint,
  brushStart,
  brushText,
  draftMode,
  maskBoxFor,
  strokeLimitProblem,
  creditText,
  isTopviewChoice,
  markCostText,
  markModels,
  pickMarkModel,
  activeMarkJob,
  boxAfterKey,
  boxPlace,
  boxStyle,
  containStyle,
  cornerBox,
  defaultBox,
  draftForOpen,
  draftProblems,
  drawnBox,
  failedMarkJob,
  fitBox,
  markBody,
  markFromRecord,
  markScope,
  maxSideText,
  modeContent,
  pendingResult,
  placeDrawn,
  resizeBox,
  scopeText,
  sideRange,
  sizeText,
  thumbStyle,
  versionNumber,
} from './tandai.js';

const UNDO_MS = 8000;
const PREVIEW_DELAY = 300;
const NEW_MARK = { assetId: null, target: 'character', withOutfit: false, instruction: '', note: null };
// Kelompok aset objek di layar Tandai, urut `objects` dari server (kontrak bagian 12.1).
const OBJECT_GROUPS = [
  ['prop', 'Prop'],
  ['environment', 'Lokasi'],
  ['custom', 'Lainnya'],
];
const STOPPED = 'Codex dihentikan. Tidak ada versi baru dan gambar panel tidak berubah. Tanda dan isinya masih ada.';
const isTopviewJob = (job) => job?.engine === 'topview';
const UNQUEUED = 'Antrean dibatalkan. Tidak ada versi baru dan gambar panel tidak berubah. Tanda dan isinya masih ada.';

// Hapus tanda bisa diurungkan selama UNDO_MS. Pewaktu di tingkat modul supaya tetap berjalan saat mode ditutup.
let undoTimer = null;

const titleOf = (scene, panel) => `${scene.title || 'Tanpa judul'} / ${panel.title || 'Tanpa judul'}`;
const altOf = (scene, panel) => `Gambar panel ${panel.title || 'tanpa judul'}, scene ${scene.title || 'tanpa judul'}`;
const imageOf = (panel, imageId) => panel.images.find((image) => image.id === imageId) || null;

/** Fokus ke kontrol pertama yang ada di antara `keys` (nilai data-fokus), sesudah layar digambar ulang. */
function focusOn(...keys) {
  requestAnimationFrame(() => {
    for (const key of keys) {
      const target = document.querySelector(`[data-fokus="${key}"]`);
      if (target) return target.focus();
    }
    return undefined;
  });
}

/** Tampilan baru mengambil fokus hanya bila tombol yang tadi ditekan sudah tidak ada di layar. */
function useFocusIfLost(...keys) {
  useEffect(() => {
    if (!document.activeElement || document.activeElement === document.body) focusOn(...keys);
  }, []);
}

/** Ukuran piksel gambar yang sedang tampil, dibaca dari <img>-nya sendiri. */
function useNatural(src) {
  const [seen, setSeen] = useState(null);
  const onLoad = (event) => setSeen({ src, w: event.target.naturalWidth, h: event.target.naturalHeight });
  return [seen?.src === src ? seen : null, onLoad];
}

function putDraft(panelId, patch) {
  const { drafts } = getState().tandai;
  if (drafts[panelId]) setTandai({ drafts: { ...drafts, [panelId]: { ...drafts[panelId], ...patch } } });
}

const putMark = (panelId, patch) => putDraft(panelId, { mark: { ...getState().tandai.drafts[panelId].mark, ...patch } });

/** Membuka mode Tandai dari tombol di panel: melanjutkan tanda yang belum dikirim, atau mulai di gambar aktif. */
export function openTandai(panel) {
  const { drafts, notes } = getState().tandai;
  const draft = draftForOpen(drafts[panel.id], panel);
  const { [panel.id]: _, ...otherNotes } = notes;
  setTandai({ open: { panelId: panel.id, view: 'edit', imageId: draft.imageId }, drafts: { ...drafts, [panel.id]: draft }, notes: otherNotes });
}

/** Mulai menandai di versi `imageId`, dengan `mark` bila bagian yang sama mau diulang. */
function editOn(panelId, imageId, mark) {
  const { drafts } = getState().tandai;
  setTandai({
    open: { panelId, view: 'edit', imageId },
    drafts: { ...drafts, [panelId]: { imageId, mark, undo: null, notice: null, sentId: null } },
  });
}

/** `note`: pesan di panel sesudah memilih versi; hilang begitu gambar aktif berganti lagi. */
function closeTandai(panel, note = null) {
  const { notes } = getState().tandai;
  putDraft(panel.id, { notice: null });
  setTandai({ open: null, notes: note ? { ...notes, [panel.id]: { text: note, activeImageId: panel.activeImageId } } : notes });
  focusOn('tandai-masuk');
}

async function stopMark(panel, queued) {
  try {
    await cancelQueued(panel.id);
    putDraft(panel.id, { notice: queued ? UNQUEUED : STOPPED });
  } catch (err) {
    notify('error', err.message);
  }
}

// ---------- Bagian bersama ----------

let overlayCount = 0;

/** Satu goresan sebagai bentuk SVG. Titik adalah piksel, jadi pusatnya di tengah piksel (+0,5). */
function StrokeShape({ stroke }) {
  const color = stroke.erase ? 'black' : 'white';
  const [first] = stroke.points;
  if (stroke.points.length === 1) return html`<circle cx=${first[0] + 0.5} cy=${first[1] + 0.5} r=${stroke.radius} fill=${color} />`;
  return html`<polyline
    points=${stroke.points.map(([x, y]) => `${x + 0.5},${y + 0.5}`).join(' ')}
    fill="none"
    stroke=${color}
    stroke-width=${stroke.radius * 2}
    stroke-linecap="round"
    stroke-linejoin="round"
  />`;
}

/**
 * Coretan di atas gambar (bagian 14.4). Penghapus memakai mask SVG supaya urutannya sama dengan server. Tepi area
 * berupa dua garis, gelap menempel di luar coretan lalu terang di luarnya, supaya salah satunya selalu kontras dengan
 * gambar terang maupun gelap; isiannya arsir supaya isi gambar tetap terlihat. Tebal garis dan jarak arsir dihitung dalam
 * piksel layar dari lebar overlay yang tampil. `view`: bagian gambar yang tampil ({ x, y, w, h }), bawaannya seluruh gambar.
 */
function MaskOverlay({ strokes, natural, view = null, quiet = false }) {
  const id = useMemo(() => `coretan-${(overlayCount += 1)}`, []);
  const { x, y, w, h } = view || { x: 0, y: 0, w: natural.w, h: natural.h };
  const ref = useRef(null);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setShown(element.getBoundingClientRect().width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // Satuan gambar per piksel layar; sebelum terukur dianggap overlay selebar 600 px.
  const unit = w / (shown || 600);
  const area = { x: 0, y: 0, width: natural.w, height: natural.h };
  return html`
    <svg
      ref=${ref}
      class=${quiet ? 'mask-overlay is-quiet' : 'mask-overlay'}
      viewBox=${`${x} ${y} ${w} ${h}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <mask id=${`${id}-m`} maskUnits="userSpaceOnUse" ...${area}>
          ${strokes.map((stroke, index) => html`<${StrokeShape} key=${index} stroke=${stroke} />`)}
        </mask>
        <pattern id=${`${id}-p`} patternUnits="userSpaceOnUse" width=${6 * unit} height=${6 * unit} patternTransform="rotate(45)">
          <rect class="mask-hatch" width=${2 * unit} height=${6 * unit} />
        </pattern>
        <filter id=${`${id}-e`} filterUnits="userSpaceOnUse" ...${area} color-interpolation-filters="sRGB">
          <feMorphology in="SourceAlpha" operator="dilate" radius=${1.5 * unit} result="near" />
          <feMorphology in="SourceAlpha" operator="dilate" radius=${3 * unit} result="far" />
          <feFlood class="mask-edge-dark" result="dark" />
          <feComposite in="dark" in2="near" operator="in" result="darkNear" />
          <feComposite in="darkNear" in2="SourceAlpha" operator="out" result="darkRing" />
          <feFlood class="mask-edge-light" result="light" />
          <feComposite in="light" in2="far" operator="in" result="lightFar" />
          <feComposite in="lightFar" in2="near" operator="out" result="lightRing" />
          <feMerge><feMergeNode in="lightRing" /><feMergeNode in="darkRing" /></feMerge>
        </filter>
      </defs>
      <rect class="mask-fill" width=${natural.w} height=${natural.h} fill=${`url(#${id}-p)`} mask=${`url(#${id}-m)`} />
      <g filter=${`url(#${id}-e)`}>
        <rect width=${natural.w} height=${natural.h} fill="#fff" mask=${`url(#${id}-m)`} />
      </g>
    </svg>
  `;
}

/**
 * Kotak tanda yang tidak bisa diubah: di bingkai panel, selama dibuat, dan di hasil. `state`: "dibuat" atau "antre".
 * `quiet`: coretan lebih samar, untuk layar hasil yang isinya sedang dinilai.
 */
function LockedMark({ mark, natural, state = null, quiet = false }) {
  const tone = state === 'dibuat' ? ' is-busy' : state === 'antre' ? ' is-queued' : '';
  return html`
    ${mark.mask ? html`<${MaskOverlay} strokes=${mark.mask.strokes} natural=${natural} quiet=${quiet} />` : null}
    <div class=${`mark is-locked${tone}${mark.mask ? ' is-brush' : ''}`} aria-hidden="true" style=${boxStyle(mark.box, natural)}>
      <span class="mark-tag"><span>1</span><span class="mark-tag-name">${state || mark.assetName}</span></span>
      ${state === 'dibuat' ? html`<span class="progress-line"></span>` : null}
    </div>
  `;
}

/** Kotak tanda di atas bingkai panel selama job tandai berjalan dan mode Tandai ditutup. */
export function FrameMarks({ panel, image, ratio }) {
  const job = activeMarkJob(panel);
  const shown = job && image && job.fromImageId === image.id;
  const [natural, setNatural] = useState(null);
  const src = shown ? imageUrl(image) : null;
  // Bingkai milik komponen lain, jadi ukuran gambar dibaca lewat <img> bayangan (berkasnya sudah ada di cache).
  useEffect(() => {
    if (!src) return undefined;
    const probe = new Image();
    probe.onload = () => setNatural({ src, w: probe.naturalWidth, h: probe.naturalHeight });
    probe.src = src;
    return () => {
      probe.onload = null;
    };
  }, [src]);
  if (!shown || natural?.src !== src) return null;
  const [across, down] = cssAspect(ratio).split('/').map(Number);
  return html`
    <div class="frame-marks" style=${containStyle(across / down, natural)}>
      ${job.marks.map((mark) => html`<${LockedMark} key=${mark.id} mark=${mark} natural=${natural} state=${job.status === 'queued' ? 'antre' : 'dibuat'} />`)}
    </div>
  `;
}

/** Isi kotak tanda sebagai gambar kecil; `mask` menampilkan coretannya di atasnya. */
function MarkThumb({ box, natural, src, label = null, mask = null }) {
  return html`
    <span
      class="mark-thumb"
      role=${label ? 'img' : null}
      aria-label=${label}
      aria-hidden=${label ? null : 'true'}
      style=${natural ? thumbStyle(box, natural, src) : null}
    >
      ${natural && mask ? html`<${MaskOverlay} strokes=${mask.strokes} natural=${natural} view=${{ x: box.x, y: box.y, w: box.side, h: box.side }} />` : null}
    </span>
  `;
}

function Zones({ heading, slate, title, onClose = null, side, children }) {
  return html`
    <div class="zones tandai-zones">
      <div class="zone-main tandai-main">
        <h1 class="visually-hidden">${heading}</h1>
        <section class="island" aria-labelledby="tandai-judul">
          <div class="island-head">
            <span class="slate">${slate}</span>
            <h2 id="tandai-judul" class="viewer-title">${title}</h2>
            ${onClose
              ? html`<button type="button" class="button button-quiet tandai-close" data-fokus="tandai-tutup" onClick=${onClose}>Tutup</button>`
              : null}
          </div>
          ${children}
        </section>
      </div>
      <div class="zone-side tandai-side">${side}</div>
    </div>
  `;
}

// Lebar panggung mengikuti rasio gambar supaya tingginya tidak melewati layar, juga untuk gambar tegak.
const stageWidth = (natural) => (natural ? { width: `min(100%, calc((100dvh - 15rem) * ${natural.w} / ${natural.h}))` } : null);

// ---------- Titik masuk di pulau penampil panel ----------

/** Pesan sesudah "Pakai versi N" atau "Tetap pakai versi lama". */
export function TandaiNote({ panel }) {
  const note = useStore().tandai.notes[panel.id];
  if (!note || note.activeImageId !== panel.activeImageId) return null;
  return html`<p class="message" role="status">${note.text}</p>`;
}

/** `extra`: tombol lain yang duduk di sebelah tombol Tandai (Hapus versi, dari scene-view.js). */
export function TandaiEntry({ panel, extra = null }) {
  const { tandai } = useStore();
  const [busy, setBusy] = useState(false);
  const image = imageOf(panel, panel.activeImageId);
  const job = activeMarkJob(panel);

  if (!image) {
    return html`
      <div class="tandai-entry">
        <button type="button" class="button" disabled aria-describedby="tandai-masuk-ket">Tandai bagian</button>
        <p class="meta" id="tandai-masuk-ket">
          Belum ada gambar untuk ditandai. Buat dulu gambarnya dengan Generate gambar di isian panel di bawah, lalu bagian yang
          meleset bisa ditandai di sini.
        </p>
      </div>
    `;
  }
  if (job) {
    const queued = job.status === 'queued';
    const viaTopview = isTopviewJob(job);
    const stop = async () => {
      setBusy(true);
      await stopMark(panel, queued);
      setBusy(false);
    };
    let title = queued ? 'Tandai: antre, menunggu giliran Codex' : 'Tandai: bagian bertanda sedang dibuat Codex di PC ini';
    if (viaTopview) title = queued ? 'Tandai: antre, menunggu giliran kirim ke Topview' : `Tandai: bagian bertanda sedang dibuat Topview (${job.modelName})`;
    // Pesanan Topview yang sudah terkirim tidak bisa dihentikan; yang masih antre bisa.
    const canStop = queued || !viaTopview;
    return html`
      <div class="tandai-entry">
        <div class="run">
          <p class="run-line">
            <span class="run-title" role="status">${title}</span>
            ${!queued && job.startedAt ? html`<span class="meta numeric">Berjalan <${Elapsed} since=${job.startedAt} /></span>` : null}
          </p>
          ${queued ? null : html`<div class="progress-line" aria-hidden="true"></div>`}
          <div class="button-row">
            <button type="button" class="button" data-fokus="tandai-masuk" onClick=${() => openTandai(panel)}>Lihat proses</button>
            ${canStop
              ? html`<button type="button" class="button" disabled=${busy} onClick=${stop}>${queued ? 'Batalkan antrean' : 'Hentikan Codex'}</button>`
              : null}
            ${extra}
          </div>
          ${canStop ? null : html`<p class="meta">Pesanan sudah diterima Topview dan tidak bisa dihentikan dari aplikasi.</p>`}
        </div>
      </div>
    `;
  }
  if (panel.job && panel.job.status !== 'failed') {
    return html`
      <div class="tandai-entry">
        <button type="button" class="button" disabled aria-describedby="tandai-masuk-ket">Tandai bagian</button>
        ${extra}
        <p class="meta" id="tandai-masuk-ket">
          Panel ini sedang membuat gambar. Tandai dan Hapus bisa dipakai lagi sesudah gambarnya jadi atau pembuatannya dihentikan.
        </p>
      </div>
    `;
  }
  const pending = pendingResult(panel);
  if (pending) {
    const from = versionNumber(panel, pending.mark.fromImageId);
    return html`
      <div class="tandai-entry">
        <div class="message" role="status">
          <p>
            <strong>Versi ${versionNumber(panel, pending.id)} jadi.</strong> ${pending.mark.marks.length} bagian dibuat
            ulang${from ? ` dari versi ${from}` : ''}. Belum dipakai: gambar aktif masih versi ${versionNumber(panel, image.id)}.
          </p>
          <div class="button-row job-actions">
            <button
              type="button"
              class="button"
              data-fokus="tandai-masuk"
              onClick=${() => setTandai({ open: { panelId: panel.id, view: 'hasil', imageId: pending.id } })}
            >
              Lihat hasil
            </button>
          </div>
        </div>
      </div>
    `;
  }
  const kept = draftForOpen(tandai.drafts[panel.id], panel).mark;
  return html`
    <div class="tandai-entry">
      <button type="button" class="button" data-fokus="tandai-masuk" onClick=${() => openTandai(panel)}>
        ${kept ? 'Lanjutkan menandai' : 'Tandai bagian'}
      </button>
      ${extra}
      <p class="meta">
        ${kept
          ? '1 tanda belum dikirim.'
          : 'Untuk wajah atau busana yang meleset: tandai bagiannya, Codex atau model gambar Topview membuat ulang bagian itu saja, dan hasilnya jadi versi baru. Versi ini tidak berubah.'}
      </p>
    </div>
  `;
}

// ---------- Mode Tandai ----------

export function TandaiView({ scene, panel }) {
  const { tandai } = useStore();
  const { open } = tandai;
  const raw = tandai.drafts[panel.id] || null;
  const { job, result, draft, lost } = modeContent(open, raw, panel);

  // Gambar yang ditandai atau versi hasilnya bisa hilang selagi mode terbuka (dihapus atau dipakai dari tempat lain).
  // Efek berjalan sesudah layar digambar; bila mode sudah dipindah atau ditutup sementara itu, tidak ada yang ditutup.
  // Preact juga menjalankan efek yang tertunda tepat sebelum render ulang komponen ini, jadi `open` bisa sudah null
  // di render itu walau SceneView baru saja memasang komponen ini; modeContent mengembalikan kosong untuk itu.
  useEffect(() => {
    if (!lost || getState().tandai.open !== open) return;
    if (raw && !imageOf(panel, raw.imageId)) notify('info', 'Gambar yang ditandai sudah dihapus, jadi mode Tandai ditutup.');
    closeTandai(panel);
  }, [lost]);

  if (job) return html`<${TandaiRun} scene=${scene} panel=${panel} job=${job} />`;
  if (result) return html`<${TandaiResult} key=${result.id} scene=${scene} panel=${panel} result=${result} />`;
  if (draft) return html`<${TandaiEdit} key=${draft.imageId} scene=${scene} panel=${panel} draft=${draft} />`;
  return null;
}

function TandaiEdit({ scene, panel, draft }) {
  const image = imageOf(panel, draft.imageId);
  const { mark } = draft;
  const src = imageUrl(image);
  const [seen, onLoad] = useNatural(src);
  const [options, setOptions] = useState({ status: 'loading', data: null, error: null });
  const [round, setRound] = useState(0);
  const [planned, setPlanned] = useState(null); // { key, plan }: pratinjau server beserta isian yang dihitungnya
  const [planError, setPlanError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);
  const [live, setLive] = useState(null); // kotak selama tanda diseret atau diubah ukurannya
  const [ghost, setGhost] = useState(null); // kotak sementara selama menggambar tanda
  const [said, setSaid] = useState('');
  // Coretan (kontrak bagian 14): alat, jari-jari kuas (null = bawaan dari ukuran gambar), goresan yang sedang
  // digambar, letak kursor kuas, pesan batas, dan riwayat coretan untuk Urungkan.
  const [tool, setTool] = useState('kuas');
  const [radius, setRadius] = useState(null);
  const [stroke, setStroke] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [paintNote, setPaintNote] = useState(null);
  const history = useRef([]);
  const stageRef = useRef(null);
  const drag = useRef(null);
  useFocusIfLost('tandai-kotak', 'tandai-tambah', 'tandai-tutup');

  useEffect(() => {
    let cancelled = false;
    setOptions({ status: 'loading', data: null, error: null });
    getMarkOptions(panel.id, image.id)
      .then((data) => !cancelled && setOptions({ status: 'ready', data, error: null }))
      .catch((err) => !cancelled && setOptions({ status: 'error', data: null, error: err.message }));
    return () => {
      cancelled = true;
    };
  }, [panel.id, image.id, round]);

  // Ukuran dan batas dari server; sebelum jawabannya tiba dipakai ukuran <img> dan batas cadangan.
  const { data } = options;
  const limits = data?.limits || MARK_LIMITS;
  const natural = data?.image.width ? { w: data.image.width, h: data.image.height } : seen ? { w: seen.w, h: seen.h } : null;
  const range = data?.image.side || (natural ? sideRange(natural, limits) : null);
  const blocked = data?.problems.length ? data.problems : null;
  const canEdit = Boolean(natural && range && range.max >= range.min && !blocked);
  const characters = data?.characters || [];
  const objects = data?.objects || [];
  const isObject = mark?.target === 'object';
  const chosen = mark && !isObject ? characters.find((item) => item.assetId === mark.assetId) || null : null;
  const chosenObject = isObject ? objects.find((item) => item.assetId === mark.assetId) || null : null;
  const picked = chosen || chosenObject;
  const mode = draftMode(draft);
  const painting = mode === 'coretan';
  const strokes = mark?.mask?.strokes || [];
  const brush = radius ?? (natural ? brushStart(natural, limits) : limits.brushRadiusMin);
  // Kotak pelingkup coretan dihitung ulang dari goresan, dengan rumus yang sama dengan server.
  const masked = painting && mark?.mask && natural && range ? maskBoxFor(strokes, natural, range, limits) : null;
  const maskIssue = masked?.problem || null;
  const box = mark ? (painting ? masked?.box || mark.box : live || mark.box) : null;
  const busyPanel = Boolean(panel.job && panel.job.status !== 'failed');
  const failed = failedMarkJob(panel);
  const nextVersion = panel.images.length + 1;
  const version = versionNumber(panel, image.id);

  // Mesin tanda (kontrak bagian 13.1): pilihan terakhir tersimpan di pengaturan proyek. Selama daftar model belum
  // terbaca, pilihan tersimpan dikirim apa adanya dan server yang menilai.
  const store = useStore();
  const { settings } = store.project;
  const usable = markModels(store.models.list);
  const topviewOn = isTopviewChoice(settings.markModel);
  const model = topviewOn ? (store.models.status === 'ready' ? pickMarkModel(settings.markModel, usable) : settings.markModel) : null;

  // Tanda yang digambar dengan batas cadangan disesuaikan begitu batas dari server tiba.
  useEffect(() => {
    if (!mark || !canEdit) return;
    const fitted = painting && mark.mask ? maskBoxFor(mark.mask.strokes, natural, range, limits).box : fitBox(mark.box, natural, range);
    if (fitted && (fitted.x !== mark.box.x || fitted.y !== mark.box.y || fitted.side !== mark.box.side)) putMark(panel.id, { box: fitted });
  }, [canEdit, range?.min, range?.max, natural?.w, natural?.h, painting]);

  // Pratinjau dihitung server tiap isian tanda berubah; ketikan dan geseran keyboard ditunggu sebentar. Mode Kotak
  // mengirim kotaknya walau coretan masih disimpan di draf (pindah mode tidak membuang coretan).
  const outgoing = painting ? (mark?.mask && !maskIssue ? mark : null) : mark && { ...mark, mask: null };
  const body = canEdit && outgoing?.assetId && (!topviewOn || model) ? markBody(image.id, outgoing, model) : null;
  const key = body ? `${JSON.stringify(body)} ${busyPanel} ${round}` : '';
  // Pratinjau untuk isian lama tidak pernah dipakai: tombol kirim baru hidup lagi sesudah server menghitung isian ini.
  const plan = planned?.key === key ? planned.plan : null;
  useEffect(() => {
    setPlanError(null);
    setSendError(null);
    if (!body) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      previewMark(panel.id, body)
        .then((next) => !cancelled && setPlanned({ key, plan: next }))
        .catch((err) => !cancelled && setPlanError(err.message))
        .finally(() => !cancelled && setLoading(false));
    }, PREVIEW_DELAY);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key]);

  const cancelDrag = () => {
    drag.current = null;
    setGhost(null);
    setLive(null);
    setStroke(null);
  };
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape' || !drag.current) return;
      event.preventDefault();
      cancelDrag();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const say = (text) => setSaid(text);
  const place = (placed) => {
    clearTimeout(undoTimer);
    putDraft(panel.id, { mark: { ...(mark || NEW_MARK), box: placed.box, note: placed.note }, undo: null, notice: null });
    focusOn('tandai-kotak');
    say(
      `Tanda 1 ${mark ? 'digambar ulang' : 'dibuat'}, ${sizeText(placed.box.side)}, ${boxPlace(placed.box, natural)}.${
        mark?.assetId ? '' : ' Pilih karakter atau asetnya di daftar tanda.'
      }`,
    );
  };
  const removeMark = () => {
    clearTimeout(undoTimer);
    putDraft(panel.id, { mark: null, undo: mark });
    undoTimer = setTimeout(() => {
      const onUndo = document.activeElement?.dataset?.fokus === 'tandai-urungkan';
      putDraft(panel.id, { undo: null });
      if (onUndo) focusOn('tandai-tambah', 'tandai-tutup');
    }, UNDO_MS);
    focusOn('tandai-urungkan');
    say('Tanda 1 dihapus. Tekan Urungkan untuk mengembalikannya.');
  };
  const undo = () => {
    clearTimeout(undoTimer);
    putDraft(panel.id, { mark: draft.undo, undo: null });
    focusOn('tandai-kotak');
    say('Tanda 1 dikembalikan.');
  };

  // ---------- Coretan ----------

  /** Coretan baru (null = tanpa coretan). `remember`: coretan sekarang masuk riwayat Urungkan. */
  const setMask = (next, remember = true) => {
    if (remember) history.current.push(mark?.mask ?? null);
    const placed = next ? maskBoxFor(next.strokes, natural, range, limits) : null;
    const base = mark || { ...NEW_MARK, box: null };
    putDraft(panel.id, {
      mark: { ...base, mask: next, box: placed?.box || base.box || defaultBox(natural, range), note: null },
      undo: null,
      notice: null,
    });
    setPaintNote(null);
  };
  const commitStroke = (done) => {
    if (done.erase && !strokes.length) return say('Belum ada coretan untuk dihapus.');
    const limit = strokeLimitProblem(strokes, done, limits);
    if (limit) {
      setPaintNote(limit);
      return say(limit);
    }
    setMask({ strokes: [...strokes, done] });
    return say(`${done.erase ? 'Sebagian coretan dihapus' : 'Goresan ditambahkan'}. Coretan berisi ${strokes.length + 1} goresan.`);
  };
  // Riwayat kosong (coretan dari "Tandai lagi") tetap bisa diurungkan per goresan.
  const undoStroke = () => {
    if (!strokes.length && !history.current.length) return;
    const previous = history.current.length ? history.current.pop() : { strokes: strokes.slice(0, -1) };
    setMask(previous?.strokes.length ? previous : null, false);
    say(previous?.strokes.length ? `Diurungkan. Coretan berisi ${previous.strokes.length} goresan.` : 'Diurungkan. Belum ada coretan.');
  };
  const clearStrokes = () => {
    setMask(null);
    say('Coretan dihapus. Tekan Urungkan untuk mengembalikannya.');
  };
  const switchMode = (next) => {
    cancelDrag();
    putDraft(panel.id, { mode: next });
    say(next === 'coretan' ? 'Mode Coretan: coret bagian yang mau diubah.' : 'Mode Kotak: tanda berupa kotak persegi.');
    if (next === 'kotak') focusOn('tandai-kotak', 'tandai-tambah');
  };

  // Seret di area kosong menggambar tanda, di badan tanda memindahnya, di pegangan sudut mengubah ukurannya. Di mode
  // Coretan, seretan menggores dengan kuas atau penghapus.
  const pointAt = (event) => {
    const rect = stageRef.current.getBoundingClientRect();
    const scale = natural.w / rect.width;
    return { x: (event.clientX - rect.left) * scale, y: (event.clientY - rect.top) * scale, scale };
  };
  const onPointerDown = (event) => {
    if (!canEdit || event.button !== 0) return;
    const from = pointAt(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    if (painting) {
      // Mencegah gulir halaman dan pilihan teks; touch-action di CSS mencegah gulir sentuh sebelum event ini.
      event.preventDefault();
      const started = addStrokePoint({ points: [], radius: brush, ...(tool === 'hapus' ? { erase: true } : {}) }, from, natural);
      drag.current = { type: 'paint', stroke: started };
      setStroke(started);
      return;
    }
    if (event.target.closest('.mark')) {
      drag.current = { type: event.target.closest('.mark-handle') ? 'resize' : 'move', from, start: mark.box, box: null };
    } else {
      event.preventDefault();
      drag.current = { type: 'draw', from, box: null };
    }
  };
  const onPointerMove = (event) => {
    const current = drag.current;
    if (painting && canEdit) setCursor(pointAt(event));
    if (!current) return;
    const point = pointAt(event);
    if (current.type === 'paint') {
      const next = addStrokePoint(current.stroke, point, natural);
      if (next !== current.stroke) {
        current.stroke = next;
        setStroke(next);
      }
      return;
    }
    if (current.type === 'draw') {
      current.box = drawnBox(current.from, point, natural);
      setGhost(current.box);
      return;
    }
    current.box =
      current.type === 'move'
        ? fitBox({ side: current.start.side, x: current.start.x + point.x - current.from.x, y: current.start.y + point.y - current.from.y }, natural, range)
        : cornerBox(current.start, point, natural, range);
    setLive(current.box);
  };
  const onPointerUp = () => {
    const current = drag.current;
    if (!current) return;
    cancelDrag();
    if (current.type === 'paint') return commitStroke(current.stroke);
    if (!current.box) return;
    if (current.type === 'draw') {
      // Seretan lebih pendek dari 24 px layar dianggap klik, bukan tanda.
      if (current.box.side / current.from.scale >= 24) place(placeDrawn(current.box, natural, range));
      return;
    }
    putMark(panel.id, current.type === 'resize' ? { box: current.box, note: null } : { box: current.box });
    say(`Tanda 1: ${sizeText(current.box.side)}, ${boxPlace(current.box, natural)}.`);
  };
  const onMarkKey = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      removeMark();
      return;
    }
    const next = boxAfterKey(mark.box, event.key, event.shiftKey, natural, range);
    if (!next) return;
    event.preventDefault();
    putMark(panel.id, next.side === mark.box.side ? { box: next } : { box: next, note: null });
    say(`Tanda 1: ${sizeText(next.side)}, ${boxPlace(next, natural)}.`);
  };

  const problems = [
    ...(options.status === 'error' ? [`Batas dan daftar karakter tidak bisa dibaca: ${options.error}`] : []),
    ...(canEdit ? draftProblems(mark, mode, maskIssue) : []),
    ...(topviewOn && !model ? ['Pilih model gambar Topview dulu, atau pilih Codex.'] : []),
    ...(plan?.problems || []),
    ...(planError ? [planError] : []),
  ];
  const ready = !blocked && !problems.length && Boolean(plan) && !loading && !sending;
  // Topview berbayar: kirim selalu lewat dialog konfirmasi dengan perkiraan biaya dari server (kontrak 13.3).
  const confirmSend = () =>
    openDialog({
      type: 'confirm',
      title: 'Kirim tanda ke Topview?',
      body: `${plan.modelName}, 1 bagian. ${markCostText(plan)} Potongan dan ${plan.marks[0].inputs.length - 1} acuan diunggah dulu ke canvas proyek tanpa kredit. Hasilnya masuk sebagai versi ${nextVersion}; gambar aktif tidak berubah. Pesanan yang sudah diterima Topview tidak bisa dihentikan.`,
      confirmLabel: Number.isFinite(plan.estimate) ? `Kirim, perkiraan ${creditText(plan.estimate)}` : 'Kirim ke Topview',
      onConfirm: send,
    });
  const send = async () => {
    setSending(true);
    setSendError(null);
    try {
      const job = await startMark(panel.id, { ...body, confirm: true, planSha: plan.planSha });
      putDraft(panel.id, { sentId: job.marks[0].id, notice: null });
    } catch (err) {
      if (err.code === 'plan-changed' && err.data?.plan) {
        setPlanned({ key, plan: err.data.plan });
        setSendError('Rencana berubah sejak pratinjau tampil (gambar atau acuannya diganti di tempat lain). Periksa lagi, lalu tekan Buat ulang 1 bagian.');
      } else setSendError(err.message);
    }
    setSending(false);
  };

  const missing = characters.filter((item) => !item.identity);
  const missingObjects = objects.filter((item) => !item.reference);
  const scope = mark ? markScope(mark) : 'face';
  const card = mark
    ? html`
        <li class="mark-card is-current">
          <div class="mark-card-head">
            <div class="mark-toggle">
              <${MarkThumb} box=${box} natural=${natural} src=${src} mask=${painting ? mark.mask : null} />
              <span class="mark-title">
                <span class="slate">${painting ? 'Tanda 1 · coretan' : 'Tanda 1'}</span>
                ${picked
                  ? html`<span class="mark-name">${picked.name} · ${scopeText(scope)}</span>`
                  : html`<span class="mark-name is-open-need"><${Icon} name="warning" /><span>Belum pilih karakter atau aset</span></span>`}
              </span>
            </div>
            <button type="button" class="icon-button" aria-label="Hapus tanda 1" title="Hapus tanda 1" onClick=${removeMark}>
              <${Icon} name="trash" />
            </button>
          </div>
          <div class="mark-card-body">
            ${failed && failed.fromImageId === image.id ? html`<${MarkFailure} job=${failed} panelId=${panel.id} inCard=${true} />` : null}
            ${mark.note && range && !painting
              ? html`<p class="message" role="status">
                  ${mark.note.kind === 'kecil'
                    ? `Tanda yang kamu seret ${sizeText(mark.note.drawn)}, di bawah ukuran terkecil. Tanda diperbesar ke ${sizeText(range.min)}. Geser bila letaknya kurang pas.`
                    : `Tanda yang kamu seret ${sizeText(mark.note.drawn)}, lebih dari ${maxSideText(natural, limits)}. Tanda diperkecil ke ${sizeText(range.max)}. Untuk bagian sebesar itu, Generate versi baru di tab Scene lebih pas.`}
                </p>`
              : null}
            ${canEdit && painting
              ? html`<p class="meta">
                  ${mark.mask && !maskIssue
                    ? `Kotak pelingkup dihitung dari coretan: ${sizeText(box.side)}. Yang dibuat ulang hanya area coretan, bagian lain di kotak tetap.`
                    : 'Kotak pelingkup dihitung otomatis dari coretan. Yang dibuat ulang hanya area coretan.'}
                </p>`
              : null}
            ${canEdit && !painting
              ? html`
                  <div class="field">
                    <div class="field-head">
                      <label class="field-label" for="tandai-ukuran">Ukuran tanda</label>
                      <span class="meta numeric">${sizeText(box.side)}</span>
                    </div>
                    <input
                      id="tandai-ukuran"
                      class="crop-size"
                      type="range"
                      min=${range.min}
                      max=${range.max}
                      step="1"
                      value=${box.side}
                      aria-describedby="tandai-ukuran-ket"
                      onInput=${(event) => putMark(panel.id, { box: resizeBox(mark.box, Number(event.target.value), natural, range), note: null })}
                    />
                    <span class="field-hint" id="tandai-ukuran-ket">
                      Tanda selalu persegi, paling kecil ${range.min} px dan paling besar ${range.max} px (${maxSideText(natural, limits)}).
                    </span>
                  </div>
                `
              : null}
            <fieldset class="choice-group">
              <legend class="field-label">Karakter yang seharusnya di tanda ini</legend>
              ${options.status === 'loading' ? html`<p class="meta" role="status">Memuat daftar karakter…</p>` : null}
              ${options.status === 'ready' && !characters.length
                ? html`
                    <p class="meta">Proyek ini belum punya aset Karakter. Tanda butuh satu karakter dengan foto acuan.</p>
                    <div class="char-reason">
                      <a class="text-link" href=${projectHref('aset')} onClick=${() => openDialog({ type: 'asset-add', kind: 'character' })}>Buat aset Karakter</a>
                    </div>
                  `
                : null}
              ${characters.length
                ? html`
                    <div class="char-grid">
                      ${characters.map(
                        (item) => html`
                          <label class="char-opt" key=${item.assetId}>
                            <input
                              type="radio"
                              name="tandai-karakter"
                              value=${item.assetId}
                              checked=${!isObject && mark.assetId === item.assetId}
                              disabled=${!item.identity}
                              onChange=${() => putMark(panel.id, { assetId: item.assetId, target: 'character', withOutfit: false })}
                            />
                            ${item.identity
                              ? html`<span class="char-face"><img src=${assetImageUrl(item.identity)} alt="" /></span>`
                              : html`<span class="char-face is-empty"><${Icon} name="file-text" /></span>`}
                            <span class="char-name">${item.name}</span>
                          </label>
                        `,
                      )}
                    </div>
                  `
                : null}
              ${missing.map(
                (item) => html`
                  <div class="char-reason" key=${item.assetId}>
                    <p class="ref-state is-error">
                      <${Icon} name="x-circle" />
                      <span>
                        ${item.name} belum punya detail wajah maupun gambar utama, jadi belum bisa dipilih: tidak ada foto yang bisa
                        dikirim sebagai acuan.
                      </span>
                    </p>
                    <a class="text-link" href=${projectHref('aset')} onClick=${() => openAsset(item.assetId)}>Buka aset ${item.name}</a>
                  </div>
                `,
              )}
            </fieldset>
            <fieldset class="choice-group">
              <legend class="field-label">Atau benda, lokasi, dan aset lain</legend>
              ${options.status === 'loading' ? html`<p class="meta" role="status">Memuat daftar aset…</p>` : null}
              ${options.status === 'ready' && !objects.length
                ? html`
                    <p class="meta">Proyek ini belum punya aset Prop, Lokasi, atau Lainnya.</p>
                    <div class="char-reason">
                      <a class="text-link" href=${projectHref('aset')} onClick=${() => openDialog({ type: 'asset-add', kind: 'prop' })}>Buat aset Prop</a>
                    </div>
                  `
                : null}
              ${OBJECT_GROUPS.map(([kind, label]) => {
                const group = objects.filter((item) => item.kind === kind);
                return group.length
                  ? html`
                      <div class="object-group" key=${kind}>
                        <p class="meta object-group-title">${label}</p>
                        <div class="char-grid">
                          ${group.map(
                            (item) => html`
                              <label class="char-opt" key=${item.assetId}>
                                <input
                                  type="radio"
                                  name="tandai-karakter"
                                  value=${item.assetId}
                                  checked=${isObject && mark.assetId === item.assetId}
                                  disabled=${!item.reference}
                                  onChange=${() => putMark(panel.id, { assetId: item.assetId, target: 'object', withOutfit: false })}
                                />
                                ${item.reference
                                  ? html`<span class="char-face"><img src=${assetImageUrl(item.reference)} alt="" /></span>`
                                  : html`<span class="char-face is-empty"><${Icon} name="file-text" /></span>`}
                                <span class="char-name">${item.name}</span>
                              </label>
                            `,
                          )}
                        </div>
                      </div>
                    `
                  : null;
              })}
              ${missingObjects.map(
                (item) => html`
                  <div class="char-reason" key=${item.assetId}>
                    <p class="ref-state is-error">
                      <${Icon} name="x-circle" />
                      <span>${item.name} belum punya gambar utama, jadi belum bisa dipilih: tanpa gambar, Codex harus mengarang bentuknya.</span>
                    </p>
                    <a class="text-link" href=${projectHref('aset')} onClick=${() => openAsset(item.assetId)}>Buka aset ${item.name}</a>
                  </div>
                `,
              )}
            </fieldset>
            ${chosenObject?.reference
              ? html`
                  <fieldset class="choice-group">
                    <legend class="field-label">Acuan yang dikirim bersama potongan tanda</legend>
                    <div class="acuan-list">
                      <div class="acuan-row is-locked">
                        <span class="acuan-lock"><${Icon} name="push-pin" /><span class="visually-hidden">Selalu dikirim:</span></span>
                        <img src=${assetImageUrl(chosenObject.reference)} alt="" />
                        <span class="acuan-text">
                          <span>Gambar utama ${chosenObject.name}</span>
                          <span class="meta">Isi tanda diganti mengikuti gambar ini dan deskripsi aset.</span>
                        </span>
                      </div>
                    </div>
                  </fieldset>
                `
              : null}
            ${chosen?.identity
              ? html`
                  <fieldset class="choice-group">
                    <legend class="field-label">Acuan yang dikirim bersama potongan tanda</legend>
                    <div class="acuan-list">
                      <div class="acuan-row is-locked">
                        <span class="acuan-lock"><${Icon} name="push-pin" /><span class="visually-hidden">Selalu dikirim:</span></span>
                        <img src=${assetImageUrl(chosen.identity)} alt="" />
                        ${chosen.identity.kind === 'face'
                          ? html`<span class="acuan-text">
                              <span>Detail wajah ${chosen.name}</span>
                              <span class="meta">Wajah di dalam tanda mengikuti foto ini.</span>
                            </span>`
                          : html`<span class="acuan-text">
                              <span>Gambar utama ${chosen.name}</span>
                              <span class="ref-state">
                                <${Icon} name="warning" />
                                <span>
                                  ${chosen.name} belum punya detail wajah, jadi gambar utama yang dikirim. Wajahnya lebih kecil di sini, hasil
                                  bisa kurang mirip.
                                </span>
                              </span>
                            </span>`}
                      </div>
                      ${chosen.wardrobe
                        ? html`
                            <label class="acuan-row">
                              <input type="checkbox" checked=${mark.withOutfit} onChange=${(event) => putMark(panel.id, { withOutfit: event.target.checked })} />
                              <img src=${assetImageUrl(chosen.wardrobe)} alt="" />
                              <span class="acuan-text">
                                <span>${chosen.wardrobe.outfitName ? `Setelan ${chosen.wardrobe.outfitName}` : `Gambar utama ${chosen.name} sebagai acuan busana`}</span>
                                <span class="meta">Centang bila busana di dalam tanda juga meleset.</span>
                              </span>
                            </label>
                          `
                        : null}
                    </div>
                    ${chosen.wardrobe ? null : html`<p class="meta">Busana belum bisa ikut dibuat ulang: ${chosen.name} belum punya gambar setelan.</p>`}
                    ${chosen.identity.kind === 'face'
                      ? null
                      : html`<div class="char-reason">
                          <a class="text-link" href=${projectHref('aset')} onClick=${() => openAsset(chosen.assetId)}>Tambah detail wajah ${chosen.name}</a>
                        </div>`}
                  </fieldset>
                `
              : null}
            <div class="field">
              <label class="field-label" for="tandai-instruksi">Instruksi tambahan (opsional)</label>
              <textarea
                id="tandai-instruksi"
                class="textarea"
                rows="3"
                maxlength=${limits.instructionMax}
                placeholder="Misalnya: bentuk hijab jangan diubah"
                value=${mark.instruction}
                aria-describedby="tandai-instruksi-ket"
                onInput=${(event) => putMark(panel.id, { instruction: event.target.value })}
              ></textarea>
              <span class="field-hint" id="tandai-instruksi-ket">
                ${scope === 'object'
                  ? 'Tanpa instruksi pun yang diganti hanya isi tanda, mengikuti gambar dan deskripsi aset. Orang dan bagian di luar tanda diminta tetap.'
                  : scope === 'region'
                  ? 'Tanpa instruksi pun yang diganti hanya wajah dan busana di dalam tanda. Posisi badan dan latar diminta tetap.'
                  : 'Tanpa instruksi pun yang diganti hanya wajah di dalam tanda. Posisi kepala, busana, dan latar diminta tetap.'}
              </span>
              <${ClaudeFill}
                what="instruksi"
                context="tandai"
                startJob=${startMarkTextJob}
                disabled=${!picked}
                request=${() => ({
                  panelId: panel.id,
                  imageId: image.id,
                  assetId: mark.assetId,
                  scope,
                  draft: mark.instruction,
                  ...(painting && mark.mask && !maskIssue ? { mask: mark.mask } : {}),
                })}
                onUse=${(text) => putMark(panel.id, { instruction: text.slice(0, limits.instructionMax) })}
                savedBy="Pakai mengganti isi instruksi di atas."
              />
              ${picked ? null : html`<span class="field-hint">Pilih karakter atau aset dulu, supaya Claude tahu apa yang ditulis.</span>`}
            </div>
            <details class="prompt-details">
              <summary><${Icon} name="file-text" />Lihat prompt yang dikirim</summary>
              ${plan?.marks[0]?.prompt
                ? html`<pre class="plan-prompt">${plan.marks[0].prompt}</pre>`
                : html`<p class="meta" role=${loading ? 'status' : null}>
                    ${loading
                      ? 'Menyusun prompt yang dikirim…'
                      : plan
                        ? 'Prompt belum disusun: selesaikan dulu yang menahan kirim di bawah.'
                        : 'Prompt disusun sesudah tanda punya karakter atau aset.'}
                  </p>`}
            </details>
          </div>
        </li>
      `
    : null;

  const side = html`
    <section class="island tandai-panel" aria-labelledby="tandai-daftar">
      <div class="list-head">
        <h2 id="tandai-daftar" class="label-caps">Tanda di gambar ini</h2>
        <span class="meta numeric">${mark ? '1 tanda' : ''}</span>
      </div>
      ${options.status === 'error'
        ? html`<div class="button-row"><button type="button" class="button" onClick=${() => setRound((n) => n + 1)}>Coba lagi</button></div>`
        : null}
      ${blocked
        ? html`
            <div class="message message-error" role="alert" id="tandai-tahan">
              <p class="message-title">Gambar ini belum bisa ditandai.</p>
              ${blocked.map((text) => html`<p>${text}</p>`)}
            </div>
          `
        : null}
      ${draft.notice ? html`<p class="message" role="status">${draft.notice}</p>` : null}
      ${draft.undo
        ? html`
            <div class="message tandai-undo" role="status">
              <span>Tanda dihapus.</span>
              <button type="button" class="button" data-fokus="tandai-urungkan" onClick=${undo}>Urungkan</button>
            </div>
          `
        : null}
      ${card
        ? html`<ol class="mark-list">${card}</ol>`
        : blocked
          ? null
          : html`
              <div class="empty">
                <p class="prose">
                  ${painting
                    ? 'Belum ada coretan. Coret di atas gambar, tepat di bagian yang mau diubah, misalnya mata atau sisi rambut.'
                    : 'Belum ada tanda. Seret di atas gambar, tepat di wajah atau bagian yang meleset. Dengan keyboard, tekan Tambah tanda di bawah gambar.'}
                </p>
              </div>
            `}
      <${MarkEngine} settings=${settings} usable=${usable} model=${model} topviewOn=${topviewOn} />
      <ul class="tandai-facts">
        <li>
          ${topviewOn
            ? 'Tanda dikirim ke Topview, satu tanda per kirim. Yang masih antre bisa dibatalkan; pesanan yang sudah diterima Topview tidak.'
            : 'Tanda dikerjakan Codex di PC ini, satu tanda per kirim, dan bisa dihentikan di tengah jalan.'}
        </li>
        <li>Hasilnya masuk sebagai versi ${nextVersion}. Versi ${version} tetap ada, dan di luar tanda gambarnya tidak berubah.</li>
      </ul>
      <div class="tandai-send-bar">
        ${problems.length ? html`<ul class="tandai-problems" id="tandai-tahan">${problems.map((text) => html`<li>${text}</li>`)}</ul>` : null}
        ${sendError ? html`<p class="message message-error" role="alert">${sendError}</p>` : null}
        <button
          type="button"
          class="button button-generate"
          data-fokus="tandai-kirim"
          disabled=${!ready}
          aria-describedby=${blocked || problems.length ? 'tandai-tahan' : null}
          onClick=${plan?.engine === 'topview' ? confirmSend : send}
        >
          <${Icon} name="paper-plane-tilt" />${sending ? 'Mengirim…' : mark ? 'Buat ulang 1 bagian' : 'Buat ulang bagian bertanda'}
        </button>
        ${topviewOn
          ? html`<p class="meta" aria-live="polite">
              Memakai <strong>kredit Topview</strong>${plan?.modelName ? ` (${plan.modelName})` : ''}. ${plan ? markCostText(plan) : 'Perkiraan biaya tampil sesudah tanda punya karakter atau aset.'}
              Konfirmasi diminta sebelum dikirim.
            </p>`
          : html`<p class="meta">Memakai <strong>jatah Codex akunmu</strong>, bukan kredit Topview. Sekitar 1 sampai 2 menit per tanda.</p>`}
      </div>
    </section>
  `;

  return html`
    <${Zones} heading="Tandai bagian" slate="Tandai bagian" title=${titleOf(scene, panel)} onClose=${() => closeTandai(panel)} side=${side}>
      <p class="meta">
        Versi ${version} · ${image.modelName} · ${parametersLabel(image.parameters)}. Gambar ini tidak diubah, hasilnya masuk sebagai versi
        ${' '}${nextVersion}.
      </p>
      <div class="mark-stage-wrap" style=${stageWidth(natural)}>
        <div class="mark-stage-clip">
          <div
            ref=${stageRef}
            class=${canEdit ? `mark-stage is-edit${painting ? ' is-paint' : ''}` : 'mark-stage'}
            data-testid="tandai-panggung"
            onPointerDown=${onPointerDown}
            onPointerMove=${onPointerMove}
            onPointerUp=${onPointerUp}
            onPointerCancel=${cancelDrag}
            onPointerLeave=${() => setCursor(null)}
          >
            <img src=${src} alt=${`${altOf(scene, panel)}, versi ${version}`} draggable=${false} onLoad=${onLoad} />
            ${painting && natural && (strokes.length || stroke)
              ? html`<${MaskOverlay} strokes=${stroke ? [...strokes, stroke] : strokes} natural=${natural} />`
              : null}
            ${painting && box && natural && mark?.mask
              ? html`<div class=${`mark is-locked is-brush${maskIssue ? ' is-problem' : ''}`} aria-hidden="true" style=${boxStyle(box, natural)}>
                  <span class="mark-tag"><span>1</span>${picked ? html`<span class="mark-tag-name">${picked.name}</span>` : null}</span>
                </div>`
              : null}
            ${painting && cursor && canEdit
              ? html`<div
                  class=${tool === 'hapus' ? 'brush-cursor is-erase' : 'brush-cursor'}
                  aria-hidden="true"
                  style=${{ left: `${(cursor.x / natural.w) * 100}%`, top: `${(cursor.y / natural.h) * 100}%`, width: `${((brush * 2) / natural.w) * 100}%` }}
                ></div>`
              : null}
            ${box && natural && !painting
              ? html`
                  <button
                    type="button"
                    class="mark"
                    data-fokus="tandai-kotak"
                    aria-current="true"
                    aria-label=${`Tanda 1, ${chosen?.name || 'belum pilih karakter'}, ${sizeText(box.side)}, ${boxPlace(box, natural)}. Panah menggeser, plus dan minus mengubah ukuran, Delete menghapus.`}
                    style=${boxStyle(box, natural)}
                    onKeyDown=${canEdit ? onMarkKey : null}
                  >
                    <span class="mark-tag"><span>1</span>${chosen ? html`<span class="mark-tag-name">${chosen.name}</span>` : null}</span>
                    <span class="mark-handle" aria-hidden="true"></span>
                  </button>
                `
              : null}
            ${ghost ? html`<div class="mark-draw" style=${boxStyle(ghost, natural)}></div>` : null}
          </div>
        </div>
      </div>
      <div class="tandai-tools">
        ${canEdit
          ? html`
              <div class="seg" role="group" aria-label="Cara menandai">
                <button type="button" class="button" data-fokus="tandai-mode-kotak" aria-pressed=${painting ? 'false' : 'true'} onClick=${() => switchMode('kotak')}>
                  Kotak
                </button>
                <button type="button" class="button" aria-pressed=${painting ? 'true' : 'false'} onClick=${() => switchMode('coretan')}>Coretan</button>
              </div>
            `
          : null}
        ${canEdit && !mark && !painting
          ? html`<button type="button" class="button" data-fokus="tandai-tambah" onClick=${() => place({ box: defaultBox(natural, range), note: null })}>
              <${Icon} name="plus" />Tambah tanda
            </button>`
          : null}
        ${blocked || painting
          ? null
          : html`<p class="meta">
              Seret di atas gambar untuk membuat tanda. Seret tanda untuk memindahnya, seret sudut kanan bawahnya untuk mengubah
              ukuran. Dengan keyboard: Tab ke tanda, panah menggeser (Shift lebih jauh), + dan - mengubah ukuran, Delete menghapus.
            </p>`}
      </div>
      ${canEdit && painting
        ? html`
            <div class="tandai-tools brush-tools">
              <div class="seg" role="group" aria-label="Alat coretan">
                <button type="button" class="button" aria-pressed=${tool === 'kuas' ? 'true' : 'false'} onClick=${() => setTool('kuas')}>Kuas</button>
                <button type="button" class="button" aria-pressed=${tool === 'hapus' ? 'true' : 'false'} onClick=${() => setTool('hapus')}>Penghapus</button>
              </div>
              <div class="field brush-size">
                <div class="field-head">
                  <label class="field-label" for="tandai-kuas">Ukuran kuas</label>
                  <span class="meta numeric">${brushText(brush)}</span>
                </div>
                <input
                  id="tandai-kuas"
                  class="crop-size"
                  type="range"
                  min=${limits.brushRadiusMin}
                  max=${limits.brushRadiusMax}
                  step="1"
                  value=${brush}
                  aria-valuetext=${`Garis tengah ${brushText(brush)}`}
                  onInput=${(event) => setRadius(Number(event.target.value))}
                />
              </div>
              <div class="button-row">
                <button type="button" class="button" disabled=${!strokes.length && !history.current.length} onClick=${undoStroke}>
                  Urungkan goresan
                </button>
                <button type="button" class="button" disabled=${!strokes.length} onClick=${clearStrokes}>
                  <${Icon} name="trash" />Hapus coretan
                </button>
              </div>
              ${paintNote ? html`<p class="message" role="status">${paintNote}</p>` : null}
              <p class="meta">
                Coret tepat di bagian yang mau diubah; yang dibuat ulang hanya area coretan. Penghapus mengurangi coretan. Coretan butuh
                mouse, pena, atau sentuhan.
              </p>
              <div class="message brush-keyboard">
                <span>Memakai keyboard? Mode Kotak bisa dipakai sepenuhnya tanpa mouse.</span>
                <button type="button" class="button" onClick=${() => switchMode('kotak')}>Pindah ke Kotak</button>
              </div>
            </div>
          `
        : null}
      <p class="visually-hidden" role="status">${said}</p>
    <//>
  `;
}

/** Alasan model Topview belum bisa dipilih, atau null bila daftar model sudah siap dan berisi. */
function topviewBlock({ topview: tv, models }, settings, usable) {
  if (!tv.connected) return { text: 'Hubungkan Topview di Pengaturan untuk memakai model gambar Topview.', settingsLink: true };
  if (!settings.canvasId) return { text: 'Pilih canvas Topview di Pengaturan dulu: daftar model dibaca per canvas.', settingsLink: true };
  if (models.status === 'error') return { text: `Daftar model tidak bisa dibaca dari Topview: ${models.error}`, retry: true };
  if (models.status !== 'ready') return { text: 'Memuat daftar model dari Topview…', loading: true };
  if (!usable.length) return { text: 'Tidak ada model gambar di canvas ini yang bisa mengedit gambar dengan acuan.', retry: true };
  return null;
}

/**
 * Pilihan mesin tanda (kontrak bagian 13.1): Codex di PC ini atau model gambar Topview yang menerima acuan. Pilihan
 * disimpan di pengaturan proyek (`markModel`), jadi tanda berikutnya memakai pilihan terakhir.
 */
function MarkEngine({ settings, usable, model, topviewOn }) {
  const store = useStore();
  const block = topviewBlock(store, settings, usable);
  const list = store.models.list.filter((item) => usable.some((entry) => entry.model === item.model));
  const pinned = useMemo(() => [settings.markModel], [store.models.list]); // beku, lihat ModelPicker
  const noteOf = (item) => {
    const max = usable.find((entry) => entry.model === item.model)?.referenceMax;
    return [item.preferred ? 'default Topview' : '', Number.isFinite(max) ? `acuan paling banyak ${max}` : ''].filter(Boolean).join(', ');
  };
  return html`
    <fieldset class="choice-group">
      <legend class="field-label">Dibuat ulang oleh</legend>
      <div class="engine-list">
        <label class="engine">
          <input type="radio" name="tandai-mesin" checked=${!topviewOn} onChange=${() => editSettings({ markModel: null })} />
          <span class="engine-body"><strong>Codex di PC ini</strong><span class="meta">Jatah Codex akunmu, tanpa kredit Topview.</span></span>
        </label>
        <label class=${block && !topviewOn ? 'engine is-off' : 'engine'}>
          <input
            type="radio"
            name="tandai-mesin"
            checked=${topviewOn}
            disabled=${Boolean(block) && !topviewOn}
            aria-describedby=${block ? 'tandai-topview-ket' : null}
            onChange=${() => editSettings({ markModel: pickMarkModel(settings.markModel, usable) })}
          />
          <span class="engine-body">
            <strong>Model gambar Topview</strong>
            <span class="meta">Kredit Topview. Potongan dan acuan diunggah ke canvas proyek.</span>
          </span>
        </label>
      </div>
      ${block
        ? html`
            <p class="field-hint" id="tandai-topview-ket" role=${block.loading ? 'status' : null}>${block.text}</p>
            ${block.settingsLink ? html`<a class="link-target" href=${projectHref('pengaturan')}>Buka Pengaturan</a>` : null}
            ${block.retry
              ? html`<div class="button-row"><button type="button" class="button" onClick=${() => loadModels({ refresh: true })}>Muat ulang daftar model</button></div>`
              : null}
          `
        : null}
      ${topviewOn && !block
        ? html`
            <div class="field">
              <label class="field-label" for="tandai-model">Model gambar Topview</label>
              <${ModelPicker}
                id="tandai-model"
                label="Model gambar Topview"
                value=${model}
                onChange=${(value) => editSettings({ markModel: value })}
                list=${list}
                pinned=${pinned}
                note=${noteOf}
              />
              <span class="field-hint">Hanya model yang bisa mengedit gambar dengan acuan. Batas acuan dari Topview.</span>
            </div>
          `
        : null}
    </fieldset>
  `;
}

function TandaiRun({ scene, panel, job }) {
  const base = imageOf(panel, job.fromImageId);
  const src = base ? imageUrl(base) : null;
  const [natural, onLoad] = useNatural(src);
  const [busy, setBusy] = useState(false);
  const queued = job.status === 'queued';
  const viaTopview = isTopviewJob(job);
  const canStop = queued || !viaTopview;
  const [mark] = job.marks;
  useFocusIfLost('tandai-hentikan', 'tandai-tutup');
  const stop = async () => {
    setBusy(true);
    await stopMark(panel, queued);
    setBusy(false);
  };
  const who = viaTopview ? 'Topview' : 'Codex';

  const side = html`
    <section class="island tandai-panel" aria-labelledby="tandai-daftar">
      <div class="list-head"><h2 id="tandai-daftar" class="label-caps">${queued ? 'Antre' : 'Sedang dibuat'}</h2></div>
      ${queued
        ? html`
            <div class="run">
              <p class="run-line"><span class="run-title" role="status">${viaTopview ? 'Antre, menunggu giliran kirim ke Topview' : 'Antre, menunggu giliran Codex'}</span></p>
              <p class="meta">
                ${viaTopview
                  ? 'Antrean Topview dipakai bersama generate gambar panel, urut masuk. Belum ada kredit terpakai.'
                  : 'Satu proses Codex berjalan sekaligus untuk gambar panel, setelan, dan tanda di semua proyek, urut masuk.'}
              </p>
            </div>
          `
        : viaTopview
          ? html`
              <${RunBox} title=${`Tanda 1 sedang dibuat Topview (${job.modelName})`} since=${job.startedAt}>
                <p class="meta">
                  Potongan dan acuan diunggah ke canvas proyek, lalu pesanan dikirim. Kredit Topview terpotong saat pesanan diterima.
                  ${job.costEstimate && Number.isFinite(job.costEstimate.credits) ? ` Perkiraan ${creditText(job.costEstimate.credits)}.` : ''}
                </p>
              <//>
            `
          : html`
              <${RunBox} title="Tanda 1 sedang dibuat Codex di PC ini" since=${job.startedAt}>
                <p class="meta">Sekitar 1 sampai 2 menit per tanda. Yang terpakai jatah Codex akunmu, bukan kredit Topview.</p>
              <//>
            `}
      <ol class="mark-list">
        <li class="mark-card">
          <div class="mark-toggle">
            <${MarkThumb} box=${mark.box} natural=${natural} src=${src} mask=${mark.mask} />
            <span class="mark-title">
              <span class="slate">Tanda 1</span>
              <span class="mark-name">${mark.assetName} · ${scopeText(mark.scope)}</span>
              <span class="mark-state">${queued ? `Antre, menunggu giliran ${who}` : `Sedang dibuat ${who}`}</span>
            </span>
          </div>
        </li>
      </ol>
      ${canStop
        ? html`
            <div class="button-row">
              <button type="button" class="button" data-fokus="tandai-hentikan" disabled=${busy} onClick=${stop}>
                ${queued ? 'Batalkan antrean' : 'Hentikan Codex'}
              </button>
            </div>
          `
        : html`<p class="meta">Pesanan sudah diterima Topview dan tidak bisa dihentikan dari aplikasi.</p>`}
      <p class="meta">
        Layar ini boleh ditutup: pembuatan tetap berjalan dan hasilnya muncul di panel ${panel.title || 'ini'}.
      </p>
    </section>
  `;

  return html`
    <${Zones} heading="Tandai bagian" slate="Tandai bagian" title=${titleOf(scene, panel)} onClose=${() => closeTandai(panel)} side=${side}>
      <p class="meta">
        ${base ? `Versi ${versionNumber(panel, base.id)} · ${base.modelName} · ${parametersLabel(base.parameters)}. ` : ''}Hanya bagian
        bertanda yang dibuat ulang, bagian lain gambar tidak disentuh.
      </p>
      ${base
        ? html`
            <div class="mark-stage-wrap" style=${stageWidth(natural)}>
              <div class="mark-stage">
                <img src=${src} alt=${`${altOf(scene, panel)}, versi ${versionNumber(panel, base.id)}`} draggable=${false} onLoad=${onLoad} />
                ${natural ? html`<${LockedMark} mark=${mark} natural=${natural} state=${queued ? 'antre' : 'dibuat'} />` : null}
              </div>
            </div>
          `
        : null}
    <//>
  `;
}

function TandaiResult({ scene, panel, result }) {
  const from = imageOf(panel, result.mark.fromImageId);
  const [mark] = result.mark.marks;
  const afterSrc = imageUrl(result);
  const beforeSrc = from ? imageUrl(from) : null;
  const [natural, onLoad] = useNatural(afterSrc);
  const [shown, setShown] = useState('sesudah');
  const [lines, setLines] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [noReference, setNoReference] = useState(false);
  useFocusIfLost('tandai-pakai');

  const number = versionNumber(panel, result.id);
  const fromNumber = from ? versionNumber(panel, from.id) : 0;
  const activeNumber = versionNumber(panel, panel.activeImageId);
  const identity = mark.references.find((item) => item.role === 'identity' || item.role === 'object') || null;
  const before = from && shown === 'sebelum';

  /** Keputusan dicatat dulu; `then` baru jalan bila server menerimanya. */
  const decide = async (decision, then) => {
    setBusy(true);
    setError(null);
    try {
      await decideMark(panel.id, result.id, decision);
      then();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  const use = () =>
    decide('used', () => closeTandai({ ...panel, activeImageId: result.id }, `Versi ${number} sekarang gambar aktif panel ini.${activeNumber ? ` Versi ${activeNumber} tetap ada di deretan versi.` : ''}`));
  const keep = () => decide('kept', () => closeTandai(panel, `Gambar aktif tetap versi ${activeNumber}. Versi ${number} tersimpan di deretan versi.`));
  // Menandai lagi di versi hasil berarti gambar aktif belum diganti, jadi versi ini dicatat "tetap pakai versi lama".
  const again = (next) => decide('kept', () => editOn(panel.id, result.id, next));

  const side = html`
    <section class="island tandai-panel" aria-labelledby="tandai-daftar">
      <div class="list-head"><h2 id="tandai-daftar" class="label-caps">Bandingkan bagian bertanda</h2></div>
      <ol class="mark-list">
        <li class="mark-card">
          <div class="mark-toggle">
            <${MarkThumb} box=${mark.box} natural=${natural} src=${afterSrc} mask=${mark.mask} />
            <span class="mark-title">
              <span class="slate">Tanda 1</span>
              <span class="mark-name">${mark.assetName} · ${scopeText(mark.scope)}</span>
            </span>
          </div>
          <div class="compare">
            ${identity && !noReference
              ? html`<figure>
                  <img src=${assetImageUrl(identity)} alt=${`Foto acuan ${mark.assetName}`} onError=${() => setNoReference(true)} />
                  <figcaption>Acuan</figcaption>
                </figure>`
              : null}
            ${from
              ? html`<figure>
                  <${MarkThumb} box=${mark.box} natural=${natural} src=${beforeSrc} label=${`Bagian bertanda di versi ${fromNumber}`} />
                  <figcaption>Sebelum</figcaption>
                </figure>`
              : null}
            <figure>
              <${MarkThumb} box=${mark.box} natural=${natural} src=${afterSrc} label=${`Bagian bertanda di versi ${number}`} />
              <figcaption>Sesudah</figcaption>
            </figure>
          </div>
          <div class="button-row">
            <button type="button" class="button" onClick=${() => openDialog({ type: 'mark-compare', panelId: panel.id, imageId: result.id })}>
              Perbesar
            </button>
            <button type="button" class="button" disabled=${busy} onClick=${() => again(markFromRecord(mark))}>Tandai lagi bagian ini</button>
          </div>
        </li>
      </ol>
      <div class="tandai-send-bar">
        <p class="meta">
          Belum dipakai. Gambar aktif panel ini masih versi ${activeNumber}. Kedua versi tetap tersimpan apa pun pilihanmu.
        </p>
        ${error ? html`<p class="message message-error" role="alert">${error}</p>` : null}
        <div class="button-row">
          <button type="button" class="button" data-fokus="tandai-pakai" disabled=${busy} onClick=${use}>
            <${Icon} name="push-pin" />Pakai versi ${number}
          </button>
          <button type="button" class="button button-quiet" disabled=${busy} onClick=${keep}>Tetap pakai versi ${activeNumber}</button>
        </div>
        <div class="button-row">
          <button type="button" class="button button-quiet" disabled=${busy} onClick=${() => again(null)}>
            Tandai bagian lain di versi ${number}
          </button>
        </div>
      </div>
    </section>
  `;

  return html`
    <${Zones} heading="Hasil tandai" slate="Hasil tandai" title=${titleOf(scene, panel)} side=${side}>
      <p class="message">
        <strong>Versi ${number} jadi.</strong> ${result.mark.marks.length} bagian dibuat
        ulang${mark.engine === 'topview' ? ` oleh Topview (${result.modelName})` : ' oleh Codex'}${from ? ` dari versi ${fromNumber}. Di luar tanda, gambarnya sama dengan versi ${fromNumber}.` : '. Versi asalnya sudah dihapus, jadi tidak ada bandingan sebelum.'}
      </p>
      <div class="mark-stage-wrap" style=${stageWidth(natural)}>
        <div class=${lines ? 'mark-stage' : 'mark-stage no-outline'}>
          ${from
            ? html`<img src=${beforeSrc} alt=${before ? `${altOf(scene, panel)}, versi ${fromNumber}, sebelum` : ''} draggable=${false} />`
            : null}
          <img
            class=${from ? 'mark-after' : null}
            src=${afterSrc}
            alt=${before ? '' : `${altOf(scene, panel)}, versi ${number}, sesudah`}
            hidden=${before}
            draggable=${false}
            onLoad=${onLoad}
          />
          ${natural ? html`<${LockedMark} mark=${mark} natural=${natural} quiet=${true} />` : null}
        </div>
      </div>
      <div class="tandai-tools">
        ${from
          ? html`
              <div class="seg" role="group" aria-label="Yang tampil di gambar">
                <button type="button" class="button" aria-pressed=${before ? 'true' : 'false'} onClick=${() => setShown('sebelum')}>
                  Sebelum (versi ${fromNumber})
                </button>
                <button type="button" class="button" aria-pressed=${before ? 'false' : 'true'} onClick=${() => setShown('sesudah')}>
                  Sesudah (versi ${number})
                </button>
              </div>
            `
          : null}
        <label class="checkbox">
          <input type="checkbox" checked=${lines} onChange=${(event) => setLines(event.target.checked)} />Tampilkan garis tanda
        </label>
      </div>
    <//>
  `;
}

/** Dialog Perbesar: potongan yang dikirim, hasil Codex sebelum ditempel, dan foto acuannya pada ukuran penuh. */
export function MarkCompareDialog({ panelId, imageId }) {
  const found = findPanel(panelId);
  const result = found?.panel.images.find((image) => image.id === imageId && image.mark) || null;
  useEffect(() => {
    if (!result) closeDialog();
  }, [result]);
  if (!result) return null;

  const [mark] = result.mark.marks;
  const fromNumber = versionNumber(found.panel, result.mark.fromImageId);
  const identity = mark.references.find((item) => item.role === 'identity' || item.role === 'object') || null;
  const who = mark.engine === 'topview' ? `Topview (${result.modelName})` : 'Codex';
  return html`
    <${Dialog} title=${`Tanda 1: ${mark.assetName}`} onClose=${closeDialog} wide=${true}>
      <div class="compare-big">
        <figure>
          <img src=${markFileUrl(mark.cropFile)} alt=${`Potongan gambar yang dikirim ke ${who}, diperbesar`} />
          <figcaption>Sebelum: ${fromNumber ? `versi ${fromNumber}` : 'versi asal'}</figcaption>
        </figure>
        <figure>
          <img src=${markFileUrl(mark.resultFile)} alt=${`Hasil ${who} untuk potongan itu, diperbesar`} />
          <figcaption>Sesudah: hasil ${who} sebelum ditempel</figcaption>
        </figure>
        ${identity
          ? html`<figure class="is-acuan">
              <img src=${assetImageUrl(identity)} alt=${`Foto acuan ${mark.assetName}`} />
              <figcaption>Acuan: ${identity.kind === 'face' ? 'detail wajah' : 'gambar utama'} ${mark.assetName}</figcaption>
            </figure>`
          : null}
      </div>
      <p class="meta">
        ${mark.scope === 'object' ? 'Kecocokan dengan acuan' : 'Kemiripan wajah'} kamu yang menilai. Potongan memuat sedikit ruang di sekeliling tanda; yang ditempel ke gambar hanya
        ${mark.mask ? 'area coretan' : 'bagian di dalam tanda'}.
      </p>
    <//>
  `;
}
