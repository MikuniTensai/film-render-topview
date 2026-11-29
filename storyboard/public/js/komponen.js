// Komponen yang dipakai lebih dari satu layar (kerangka, Scene, Galeri). Dipindah dari scene-view.js
// tanpa ubah perilaku supaya jalur scene dan galeri tidak menyunting berkas yang sama.
import { html, useEffect, useState } from '/vendor/preact-htm.js';
import {
  addClip,
  addScene,
  addSubClips,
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
import { filterGroups, groupModels, matchesText } from './model-groups.js';
import { isMarkJob, markFailure } from './tandai.js';
import { ArrangeNote, useSceneTimes } from './scene-lagu-view.js';
import { timeText } from './scene-lagu.js';
import { panelCode, panelTree, visibleRows } from './pohon.js';

/**
 * Pemilih model gambar atau video: kotak cari dengan daftar (pola ARIA combobox + listbox), bukan <select>,
 * karena popup <select> WebKitGTK di jendela Tauri terpotong untuk daftar 33+ model.
 * Daftar dikelompokkan per keluarga (groupModels), ketikan menyaring nama, id, dan keluarga (filterGroups).
 * `extras` ({ value, label }) tampil di atas daftar Topview, mis. "Ikut proyek". Label kolom ditulis pemanggil
 * dengan <label for=${id}>, jangan membungkus komponen ini dengan <label>: klik opsi akan diteruskan ke input.
 * Pemanggil membekukan `pinned` dengan useMemo supaya kelompok atas tidak pindah tempat sesudah memilih.
 */
export function ModelPicker({ id, label, value, onChange, list, pinned, isPreferred, note = () => '', extras = [], disabled = false, describedBy }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);

  const sections = [];
  const options = [];
  const add = (option) => {
    options.push(option);
    return option;
  };
  const shownExtras = extras.filter((extra) => matchesText(extra.label, query));
  if (shownExtras.length) sections.push({ label: null, options: shownExtras.map((extra) => add({ ...extra, note: '' })) });
  for (const group of filterGroups(groupModels(list, { pinned, isPreferred }), query)) {
    sections.push({
      label: group.label,
      options: group.items.map((item) => add({ value: item.model, label: item.displayName, note: note(item), model: item.model })),
    });
  }
  const optionId = (index) => `${id}-opsi-${index}`;
  const listId = `${id}-daftar`;

  const extra = extras.find((item) => item.value === value);
  const item = list.find((entry) => entry.model === value);
  const shown = extra ? extra.label : item ? `${item.displayName}${note(item) ? ` (${note(item)})` : ''}` : value || '';

  useEffect(() => {
    if (open && active >= 0) document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' });
  }, [open, active, query]);

  const show = () => {
    setOpen(true);
    setActive(options.findIndex((option) => option.value === value));
  };
  const close = () => {
    setOpen(false);
    setQuery('');
    setActive(-1);
  };
  const choose = (option) => {
    close();
    if (option.value !== value) onChange(option.value);
  };
  const onKeyDown = (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) show();
      else setActive(event.key === 'ArrowDown' ? Math.min(active + 1, options.length - 1) : Math.max(active - 1, 0));
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      if (options[active]) choose(options[active]);
    } else if (event.key === 'Escape' && open) {
      // Tanpa ini Escape juga menutup <dialog> di sekitarnya.
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Tab') close();
  };

  let index = 0;
  const renderOption = (option) => {
    const at = index++;
    return html`
      <div
        key=${option.value}
        id=${optionId(at)}
        role="option"
        aria-selected=${option.value === value ? 'true' : 'false'}
        class=${`model-picker-option${at === active ? ' is-active' : ''}`}
        onClick=${() => choose(option)}
      >
        <span class="model-picker-name">${option.label}</span>
        ${option.note ? html`<span class="model-picker-note">${option.note}</span>` : null}
        ${option.model ? html`<span class="model-picker-id">${option.model}</span>` : null}
      </div>
    `;
  };

  return html`
    <div class="model-picker">
      <input
        id=${id}
        class="input model-picker-input"
        type="text"
        role="combobox"
        autocomplete="off"
        spellcheck="false"
        aria-autocomplete="list"
        aria-expanded=${open ? 'true' : 'false'}
        aria-controls=${listId}
        aria-activedescendant=${open && active >= 0 ? optionId(active) : null}
        aria-describedby=${describedBy || null}
        placeholder="Cari nama, versi, atau keluarga"
        disabled=${disabled}
        value=${open ? query : shown}
        onFocus=${(event) => event.target.select()}
        onClick=${() => open || show()}
        onInput=${(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown=${onKeyDown}
        onBlur=${close}
      />
      <${Icon} name="caret-down" className="model-picker-caret" />
      <div class="model-picker-pop" hidden=${!open} onMouseDown=${(event) => event.preventDefault()}>
        <div id=${listId} role="listbox" aria-label=${label}>
          ${sections.map((section, at) =>
            section.label
              ? html`<div key=${section.label} role="group" aria-labelledby=${`${id}-kelompok-${at}`}>
                  <div id=${`${id}-kelompok-${at}`} class="model-picker-group label-caps" role="presentation">${section.label}</div>
                  ${section.options.map(renderOption)}
                </div>`
              : section.options.map(renderOption),
          )}
        </div>
        ${options.length ? null : html`<p class="model-picker-empty" aria-hidden="true">Tidak ada model yang cocok</p>`}
      </div>
      <span class="visually-hidden" role="status">
        ${open && query.trim() ? (options.length ? `${options.length} pilihan cocok` : 'Tidak ada model yang cocok') : ''}
      </span>
    </div>
  `;
}

/**
 * Pemilih model yang terkunci selama daftar Topview belum ada: tetap menunjukkan model yang akan dipakai
 * dan apa yang harus dilakukan supaya semua model bisa dipilih. Dengan `extras` dan `onChange`, pilihan
 * yang tidak butuh daftar Topview (Codex) tetap bisa dipilih; `selected` adalah nilai yang terpilih.
 */
export function LockedModel({ id, label, value, connected, hasCanvas, status, error, onRetry, extras = null, selected = '', onChange }) {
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
      <${ModelPicker}
        id=${id}
        label=${label}
        value=${extras ? selected : ''}
        extras=${extras || [{ value: '', label: value }]}
        list=${[]}
        disabled=${!extras}
        onChange=${onChange}
        describedBy=${`${id}-hint`}
      />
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

/** Sambungan keterangan gambar untuk lembar storyboard (kontrak-aset.md bagian 10), mis. " · lembar storyboard 6 frame". */
export const sheetCaption = (image) =>
  image.storyboard
    ? ` · lembar storyboard ${image.storyboard.frames} frame${image.composedOf ? ', disusun dari gambar sub adegan' : ''}`
    : image.cropOf
      ? ` · potongan frame ${image.cropOf.frame} lembar induk${image.cropOf.approx ? ' (batas kira-kira)' : ''}`
      : '';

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
  const times = useSceneTimes();
  const [folded, setFolded] = useState({}); // id panel induk -> true bila sub adegannya dilipat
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
      <${ArrangeNote} />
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
                        ${times.has(scene.id) ? html`<span class="meta numeric scene-time">${timeText(times.get(scene.id))}</span>` : null}
                      </span>
                    </button>
                    ${active
                      ? html`
                          <ul class="tree-kids" aria-label=${`Panel dan klip scene ${title}`}>
                            ${visibleRows(panelTree(scene.panels), folded).map(
                              ({ panel, depth, code, kids }) => html`
                                <li key=${panel.id} class="tree-sub" style=${{ '--depth': depth - 1 }}>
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
                                    <span class="tree-num">${code}</span>
                                    <span class="tree-title">${panel.title || 'Tanpa judul'}</span>
                                  </button>
                                  ${kids
                                    ? html`<button
                                        type="button"
                                        class="icon-button tree-fold"
                                        aria-expanded=${folded[panel.id] ? 'false' : 'true'}
                                        aria-label=${`${folded[panel.id] ? 'Buka' : 'Lipat'} ${kids} sub adegan Panel ${code}`}
                                        title=${`${folded[panel.id] ? 'Buka' : 'Lipat'} ${kids} sub adegan`}
                                        onClick=${() => setFolded({ ...folded, [panel.id]: !folded[panel.id] })}
                                      >
                                        <${Icon} name=${folded[panel.id] ? 'caret-right' : 'caret-down'} />
                                      </button>`
                                    : null}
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
                            ${scene.panels
                              .filter((panel) => panel.images.find((image) => image.id === panel.activeImageId)?.storyboard)
                              .map(
                                (panel) => html`<li key=${`sub-${panel.id}`}>
                                  <button
                                    type="button"
                                    class="tree-panel"
                                    onClick=${async () => {
                                      await attempt(() => addSubClips(scene.id, panel.id));
                                      openScene();
                                    }}
                                  >
                                    <${Icon} name="stack" />
                                    <span class="tree-title">Buat klip per sub: Panel ${panelCode(scene.panels, panel.id)}</span>
                                  </button>
                                </li>`,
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
      ${scenes.length ? html`<${ClaudeStart} className="tree-foot" />` : null}
    </nav>
  `;
}

// Di layar sempit daftar scene diganti satu pilihan, supaya panel tidak terdorong jauh ke bawah.
export function ScenePicker({ scenes, selectedId }) {
  const times = useSceneTimes();
  return html`
    <div class="scene-picker">
      <label class="field">
        <span class="field-label">Scene</span>
        <select class="select" value=${selectedId} onChange=${(event) => selectScene(event.target.value)}>
          ${scenes.map(
            (scene, index) => html`
              <option key=${scene.id} value=${scene.id}>
                ${pad2(index + 1)} · ${scene.title || 'Tanpa judul'}${times.has(scene.id) ? ` · ${timeText(times.get(scene.id))}` : ''}
              </option>
            `,
          )}
        </select>
      </label>
      <${ArrangeNote} className="arrange-note-picker" />
      <button type="button" class="button" onClick=${() => attempt(addScene)}><${Icon} name="plus" />Tambah scene</button>
      <div class="mobile-claude">
        <${ClaudeStatus} />
        <${ClaudeStart} className="mobile-claude-start" />
      </div>
    </div>
  `;
}

function jobText(job) {
  // Varian lembar (kontrak-sub-adegan.md bagian 13): job yang sama dikerjakan beberapa kali, jadi urutannya disebut.
  if (job.variant) return `Varian ${job.variant.index} dari ${job.variant.total}. ${jobText({ ...job, variant: null })}`;
  if (job.engine === 'codex') return job.status === 'queued' ? 'Antre, menunggu giliran Codex.' : 'Sedang dibuat Codex di PC ini.';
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
  codex: 'Codex gagal membuat gambar.',
};

/**
 * Bingkai satu panel. `image` bawaan gambar aktif; `onOpen` membuat gambar bisa diklik (Scene membuka dialog
 * Gambar, Galeri tidak memberi onOpen karena aksinya ada di pulau gambar). `cover` menggantikan status job di atas
 * gambar: selama job tandai, tab Scene menaruh kotak tandanya di sini dan statusnya ada di bawah deretan versi.
 */
export function Frame({ scene, panel, ratio, image = activeImage(panel), onOpen, cover = null }) {
  // Disimpan per alamat berkas supaya ganti versi di panel yang sama tidak mewarisi tanda gagal.
  const [brokenSrc, setBrokenSrc] = useState(null);
  const job = !cover && panel.job && panel.job.status !== 'failed' ? panel.job : null;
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
          ${job.status === 'queued' || job.engine === 'codex'
            ? html`<button type="button" class="button" onClick=${() => attempt(() => cancelQueued(panel.id))}>
                ${job.status === 'queued' ? 'Batalkan antrean' : 'Hentikan Codex'}
              </button>`
            : null}
        </div>
      `
    : null;

  return html`
    <div class=${image ? 'frame' : 'frame frame-empty'} style=${{ aspectRatio: cssAspect(ratio) }}>
      ${image && onOpen ? html`<button type="button" class="frame-open" onClick=${onOpen}>${picture}</button>` : null}
      ${image && !onOpen ? picture : null}
      ${cover}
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

/** Job tandai yang gagal (kontrak-tandai.md bagian 5). `inCard`: di kartu tanda, tombol Buat ulang ada di bawahnya. */
export function MarkFailure({ job, panelId, inCard = false }) {
  const failure = markFailure(job);
  return html`
    <div class="message message-error" role="alert">
      <p class="message-title">${failure.title}</p>
      <p>${job.error}</p>
      <p class="job-hint">${failure.hint}${inCard && failure.retry ? ' Tekan Buat ulang di bawah untuk mencoba lagi.' : ''}</p>
      ${failure.resume
        ? html`
            <div class="button-row job-actions">
              <button type="button" class="button" onClick=${() => attempt(() => resumeJob(panelId))}>Cek lagi tanpa kredit baru</button>
            </div>
          `
        : null}
    </div>
  `;
}

// Kegagalan ditampilkan di bawah bingkai, bukan di dalamnya: pesan dari Topview
// bisa panjang dan bingkai 16:9 di layar HP terlalu pendek untuk memuatnya.
export function JobError({ panel }) {
  const job = panel.job;
  if (!job || job.status !== 'failed') return null;
  if (isMarkJob(job)) return html`<${MarkFailure} job=${job} panelId=${panel.id} />`;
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
            <img
              src=${imageUrl(item)}
              alt=${`Versi ${itemIndex + 1}${
                item.variantOf
                  ? `, varian ${item.variantOf.index} dari ${item.variantOf.total} lembar storyboard`
                  : item.storyboard
                    ? ', lembar storyboard'
                    : item.cropOf
                      ? ', potongan lembar induk'
                      : ''
              }`}
              loading="lazy"
            />
            ${item.storyboard ? html`<span class="version-tag" aria-hidden="true">${item.variantOf ? `Varian ${item.variantOf.index}` : 'Lembar'}</span>` : null}
            ${item.cropOf ? html`<span class="version-tag" aria-hidden="true">Potongan</span>` : null}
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
