import { html, useEffect, useRef, useState } from '/vendor/preact-htm.js';
import {
  allImages,
  attempt,
  copySheetImage,
  cropSheetImage,
  findPanel,
  imageUrl,
  measureMissingSimilarity,
  openAsset,
  openDialog,
  projectAssets,
  projectHref,
  selectPanel,
  setActiveImage,
  useStore,
} from './store.js';
import { cssAspect, formatTime, pad2, parametersLabel } from './ui.js';
import { Icon } from './icons.js';
import { Frame, JobError, Rail, RailButton, activeImage, isBusy, sheetCaption } from './komponen.js';
import { askDeleteImage } from './dialogs.js';
import { barsCaption, barsProblem } from './versi.js';
import { Similarity } from './kemiripan-view.js';
import { makeAsset, makeFace } from './aset-view.js';
import { LogMini } from './log-view.js';
import { defaultPanelId, stepPanel, stripSlots } from './strip.js';

// Di 1240px ke atas kisi dan penampil bergulir sendiri-sendiri (kerangka B1); di bawahnya halaman yang bergulir.
const WIDE = '(min-width: 1240px)';

const nameOf = (scene, panel) => `${scene.title || 'Tanpa judul'} / ${panel.title || 'Tanpa judul'}`;
const altOf = (scene, panel) => `Gambar panel ${panel.title || 'tanpa judul'}, scene ${scene.title || 'tanpa judul'}`;

/**
 * Aksi gambar terpilih (C3 butir 2): satu sumber untuk tombol teks di pulau gambar dan rel (C5), supaya
 * syarat tampil dan fungsi yang dipanggil tidak menyimpang (risiko R9 di rencana).
 */
function imageActions(panel, image) {
  const isActive = Boolean(image) && panel.activeImageId === image.id;
  const noPrompt = !panel.prompt.trim();
  const generateLabel = panel.images.length ? 'Generate versi baru' : 'Generate gambar';
  let generateWhy = null;
  if (isBusy(panel)) generateWhy = 'panel ini sedang dibuat';
  else if (noPrompt) generateWhy = 'isi prompt dulu';
  return {
    isActive,
    noPrompt,
    generateLabel,
    generateWhy,
    generate: () => openDialog({ type: 'generate', panelIds: [panel.id] }),
    openScene: () => selectPanel(panel.id),
    makeActive: image && !isActive ? () => attempt(() => setActiveImage(panel.id, image.id)) : null,
    makeAsset: image ? () => makeAsset(panel.id, image.id) : null,
    makeFace: image ? () => makeFace(panel.id, image.id) : null,
    remove: image ? () => askDeleteImage(panel.id, image.id) : null,
    copySheet: sheetTargets(panel, image).length ? () => attempt(() => copySheetImage(panel.id, image.id)) : null,
    cropSheet: cropTargets(image).length ? () => attempt(() => cropSheetImage(panel.id, image.id)) : null,
  };
}

/**
 * Panel frame lain yang belum punya salinan lembar ini (kontrak-aset.md 10.8). Lembar baru disalin otomatis; ini untuk
 * lembar yang dibuat sebelum aturan itu ada.
 */
export function sheetTargets(panel, image, find = findPanel) {
  if (!image?.storyboard || image.copyOf || image.storyboard.subs) return [];
  return image.storyboard.panelIds
    .filter((id) => id !== panel.id)
    .map((id) => find(id)?.panel)
    .filter((target) => target && !target.images.some((item) => item.copyOf?.imageId === image.id));
}

/**
 * Sub adegan yang belum punya potongan lembar induk ini (kontrak-sub-adegan.md bagian 4). Lembar baru dipotong otomatis;
 * ini untuk lembar yang gagal dipotong (misalnya sub dibuat ulang) atau sub yang potongannya dihapus.
 */
export function cropTargets(image, find = findPanel) {
  // Lembar susunan (composedOf) dibuat dari gambar sub, jadi tidak dipotong balik (kontrak-sub-adegan.md bagian 10).
  if (!image?.storyboard?.subs || image.copyOf || image.composedOf) return [];
  return image.storyboard.panelIds
    .map((id) => find(id)?.panel)
    .filter((target) => target && !target.images.some((item) => item.cropOf?.imageId === image.id));
}

/** Aset yang gambarnya disalin dari gambar panel ini (kontrak-aset.md: `images[].from.imageId`). */
const assetsFromImage = (image) =>
  image ? projectAssets().filter((asset) => asset.images.some((item) => item.from?.imageId === image.id)) : [];

/** Rel Galeri (SPEK 2.4): Generate beraksen di atas, Hapus gambar di bawah. */
function GalleryRail({ panel, image }) {
  const act = imageActions(panel, image);
  return html`
    <${Rail} label="Aksi gambar terpilih">
      <${RailButton}
        icon="paper-plane-tilt"
        label=${act.generateWhy ? `${act.generateLabel}: ${act.generateWhy}` : act.generateLabel}
        accent
        disabled=${Boolean(act.generateWhy)}
        onClick=${act.generate}
      />
      <${RailButton}
        icon="film-slate"
        label="Buka scene"
        onClick=${() => {
          act.openScene();
          window.location.hash = projectHref('scene');
        }}
      />
      ${act.makeActive ? html`<${RailButton} icon="push-pin" label="Jadikan gambar aktif" onClick=${act.makeActive} />` : null}
      ${act.makeAsset ? html`<${RailButton} icon="stack" label="Jadikan aset" onClick=${act.makeAsset} />` : null}
      ${act.makeFace ? html`<${RailButton} icon="image" label="Jadikan detail wajah" onClick=${act.makeFace} />` : null}
      ${act.remove ? html`<${RailButton} icon="trash" label="Hapus gambar" danger end onClick=${act.remove} />` : null}
    <//>
  `;
}

function Slot({ slot, current, onPick }) {
  const { scene, panel, num } = slot;
  const thumb = activeImage(panel);
  const status = panel.job?.status;
  const failed = status === 'failed';
  const queued = status === 'queued';
  const working = isBusy(panel) && !queued;
  const suffix = failed ? ', gagal' : queued ? ', antre' : working ? ', sedang dibuat' : thumb ? '' : ', kosong';
  return html`
    <li>
      <button
        type="button"
        class="slot"
        data-panel=${panel.id}
        aria-current=${current ? 'true' : null}
        aria-label=${`${nameOf(scene, panel)}${suffix}`}
        onClick=${() => onPick(panel.id)}
      >
        <span class=${thumb ? 'slot-thumb' : 'slot-thumb slot-empty'}>
          ${thumb ? html`<img src=${imageUrl(thumb)} alt="" loading="lazy" />` : null}
          ${failed ? html`<span class="slot-state"><${Icon} name="x-circle" className="slot-fail" /></span>` : null}
          ${queued ? html`<span class="slot-state slot-text">antre</span>` : null}
          ${working ? html`<span class="slot-progress" aria-hidden="true"></span>` : null}
        </span>
        <span class="slot-num" aria-hidden="true">${num}</span>
      </button>
    </li>
  `;
}

/** Pulau "Gambar aktif panel ini": fakta baca saja dan aksi yang dulu ada di dialog Gambar. */
function ImageIsland({ panel, image }) {
  const act = imageActions(panel, image);
  const params = image?.parameters || {};
  const usedBy = assetsFromImage(image);

  return html`
    <section class="island image-island" aria-labelledby="galeri-gambar-judul">
      <div class="island-head">
        <${Icon} name="image" />
        <h2 id="galeri-gambar-judul" class="viewer-title">
          ${image ? (act.isActive ? 'Gambar aktif panel ini' : 'Versi lama, bukan gambar aktif') : panel.title || 'Tanpa judul'}
        </h2>
      </div>
      ${image
        ? html`
            <dl class="galeri-facts">
              <div><dt>Model</dt><dd>${image.modelName || 'Tidak tercatat'}</dd></div>
              <div><dt>Rasio gambar</dt><dd>${params.aspectRatio || 'Tidak tercatat'}</dd></div>
              <div><dt>Resolusi</dt><dd>${params.resolution || 'Tidak tercatat'}</dd></div>
              <div><dt>Dibuat</dt><dd class="numeric">${formatTime(image.createdAt)}</dd></div>
              ${image.storyboard
                ? html`<div><dt>Jenis</dt><dd>Lembar storyboard, ${image.storyboard.frames} frame (${image.storyboard.columns} x ${image.storyboard.rows})${image.composedOf ? ', disusun dari gambar sub adegan tanpa generate' : image.storyboard.subs ? ', dari sub adegan' : ''}${image.copyOf ? ', salinan dari panel lain' : ''}</dd></div>`
                : image.cropOf
                  ? html`<div><dt>Jenis</dt><dd>Potongan frame ${image.cropOf.frame} dari lembar panel induk, ${image.cropOf.box.width} x ${image.cropOf.box.height} px${image.cropOf.approx ? ', batas frame kira-kira karena gutter putih tidak ditemukan' : ''}</dd></div>`
                  : null}
              ${image.cinemaBars
                ? html`<div data-testid="fact-bar">
                    <dt>Bar sinema</dt>
                    <dd>
                      ${image.cinemaBars.skipped
                        ? barsProblem(image)
                        : `${image.cinemaBars.ratio}, menempel di berkas (atas ${image.cinemaBars.top} px, bawah ${image.cinemaBars.bottom} px).`}
                      ${image.unboxedFile
                        ? html` <a class="text-link" href=${imageUrl({ file: image.unboxedFile })} target="_blank" rel="noopener">Buka berkas tanpa bar</a>`
                        : null}
                    </dd>
                  </div>`
                : null}
              ${usedBy.length
                ? html`
                    <div>
                      <dt>Dipakai sebagai aset</dt>
                      <dd class="used-assets">
                        ${usedBy.map(
                          (asset) => html`
                            <a key=${asset.id} class="text-link" href=${projectHref('aset')} onClick=${() => openAsset(asset.id)}>
                              ${asset.name}
                            </a>
                          `,
                        )}
                      </dd>
                    </div>
                  `
                : null}
            </dl>
            <${Similarity} panel=${panel} image=${image} />
            ${image.prompt
              ? html`<details class="prompt-details">
                  <summary><${Icon} name="file-text" />Lihat prompt yang dikirim</summary>
                  <pre class="plan-prompt">${image.prompt}</pre>
                </details>`
              : null}
            <a class="text-link" href=${imageUrl(image)} target="_blank" rel="noopener">
              <${Icon} name="arrow-square-out" />Buka berkas asli
            </a>
          `
        : html`
            <p class="prose">
              Panel ini belum punya gambar. Generate membuka dialog biaya lebih dulu; kredit baru terpotong setelah
              kamu menekan Generate di dialog itu.
            </p>
          `}
      <div class="button-row image-actions">
        <button type="button" class="button button-generate" disabled=${Boolean(act.generateWhy)} onClick=${act.generate}>
          <${Icon} name="paper-plane-tilt" />${act.generateLabel}
        </button>
        <a class="button" href=${projectHref('scene')} onClick=${act.openScene}>
          <${Icon} name="film-slate" />Buka scene
        </a>
        ${act.makeActive
          ? html`
              <button type="button" class="button" onClick=${act.makeActive}>
                <${Icon} name="push-pin" />Jadikan gambar aktif
              </button>
            `
          : null}
        ${act.makeAsset
          ? html`
              <button type="button" class="button" onClick=${act.makeAsset}><${Icon} name="stack" />Jadikan aset</button>
            `
          : null}
        ${act.makeFace ? html`<button type="button" class="button" onClick=${act.makeFace}>Jadikan detail wajah</button>` : null}
        ${act.copySheet
          ? html`
              <button type="button" class="button" onClick=${act.copySheet}>
                <${Icon} name="image" />Pasang lembar di panel frame lain
              </button>
            `
          : null}
        ${act.cropSheet
          ? html`
              <button type="button" class="button" onClick=${act.cropSheet}>
                <${Icon} name="image" />Potong lembar ke sub adegan
              </button>
            `
          : null}
        ${act.remove
          ? html`
              <button type="button" class="button button-danger" onClick=${act.remove}>
                <${Icon} name="trash" />Hapus
              </button>
            `
          : null}
      </div>
      ${act.noPrompt ? html`<p class="meta">Isi prompt dulu.</p>` : null}
    </section>
  `;
}

function EmptyGallery() {
  return html`
    <div class="empty">
      <p class="prose">
        Belum ada gambar. Buka tab Scene, pilih panel, lalu tekan Generate gambar. Hasilnya otomatis tersimpan di
        komputer ini dan muncul di halaman ini.
      </p>
      <a class="button" href=${projectHref('scene')}>Buka tab Scene</a>
    </div>
  `;
}

export function GalleryView() {
  const { project, selectedPanelId, selectionPicked } = useStore();
  const [activeOnly, setActiveOnly] = useState(false);
  // Gambar yang dipilih lewat kartu. Berlaku selama masih milik panel terpilih; selain itu gambar aktif panel.
  const [pickedImageId, setPickedImageId] = useState(null);
  const viewerRef = useRef(null);
  const stripRef = useRef(null);
  const gridRef = useRef(null);
  // Pilihan yang berasal dari Galeri sendiri tidak menggulir kisi; hanya pilihan dari DAFTAR SCENE yang menggulir.
  const ownPick = useRef(true);
  const focusSlot = useRef(null);

  const slots = stripSlots(project.scenes);
  const current = slots.find((slot) => slot.panel.id === selectedPanelId) || null;
  const panel = current?.panel || null;
  const image = panel ? panel.images.find((item) => item.id === pickedImageId) || activeImage(panel) : null;

  const everything = allImages();
  const shown = activeOnly ? everything.filter(({ panel: p, image: i }) => p.activeImageId === i.id) : everything;
  const sceneNum = new Map(project.scenes.map((scene, index) => [scene.id, pad2(index + 1)]));

  useEffect(() => {
    const strip = stripRef.current;
    const slot = strip?.querySelector('[aria-current="true"]');
    if (slot) {
      // Geser strip saja, bukan halaman: scrollIntoView ikut menggulir halaman di layar sempit.
      const box = strip.getBoundingClientRect();
      const rect = slot.getBoundingClientRect();
      if (rect.left < box.left) strip.scrollLeft -= box.left - rect.left + 4;
      else if (rect.right > box.right) strip.scrollLeft += rect.right - box.right + 4;
    }
    if (focusSlot.current) {
      strip?.querySelector(`[data-panel="${focusSlot.current}"]`)?.focus();
      focusSlot.current = null;
    }
    if (ownPick.current) {
      ownPick.current = false;
      return;
    }
    if (window.matchMedia(WIDE).matches) {
      gridRef.current?.querySelector(`[data-panel="${selectedPanelId}"]`)?.scrollIntoView({ block: 'nearest' });
    } else {
      viewerRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedPanelId]);

  // Sesudah efek gulir di atas (efek berjalan sesuai urutan), supaya pilihan bawaan tidak menggulir apa pun.
  useEffect(() => {
    if (selectionPicked) return;
    const id = defaultPanelId(project.scenes);
    if (id && id !== selectedPanelId) {
      ownPick.current = true;
      selectPanel(id, { picked: false });
    }
  }, []);

  const pickPanel = (panelId) => {
    ownPick.current = true;
    setPickedImageId(null);
    selectPanel(panelId);
  };

  const pickImage = (panelId, imageId) => {
    ownPick.current = true;
    setPickedImageId(imageId);
    selectPanel(panelId);
    if (!window.matchMedia(WIDE).matches) viewerRef.current?.scrollIntoView({ block: 'start' });
  };

  const step = (delta) => {
    const next = stepPanel(slots, selectedPanelId, delta);
    if (next) pickPanel(next);
    return next;
  };

  // Panah kiri dan kanan hanya saat fokus di penampil atau strip, supaya tidak bentrok dengan isian teks.
  const onKeyDown = (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    if (event.target.matches('input, textarea, select')) return;
    event.preventDefault();
    const next = step(event.key === 'ArrowLeft' ? -1 : 1);
    if (next && event.target.classList.contains('slot')) focusSlot.current = next;
  };

  if (!current) {
    return html`
      <div class="zones galeri">
        <div class="zone-main">
          <h1 class="visually-hidden">Galeri</h1>
          <section class="island"><${EmptyGallery} /></section>
        </div>
      </div>
    `;
  }

  const { scene } = current;
  const ratio = image?.parameters?.aspectRatio || panel.aspectRatio || project.settings.aspectRatio;

  return html`
    <div class="zones galeri">
      <div class="zone-main galeri-penampil">
        <h1 class="visually-hidden">Galeri</h1>
        <section class="island viewer" ref=${viewerRef} aria-labelledby="galeri-penampil-judul" onKeyDown=${onKeyDown}>
          <div class="island-head">
            <${Icon} name="image" />
            <h2 id="galeri-penampil-judul" class="viewer-title">${nameOf(scene, panel)}</h2>
          </div>
          <div class="viewer-frame" style=${{ width: `min(100%, calc(40dvh * (${cssAspect(ratio)})))` }}>
            <${Frame} scene=${scene} panel=${panel} image=${image} ratio=${ratio} />
          </div>
          <${JobError} panel=${panel} />
          <ol class="strip" ref=${stripRef} aria-label="Panel proyek, satu slot per panel">
            ${slots.map(
              (slot) => html`
                <${Slot} key=${slot.panel.id} slot=${slot} current=${slot === current} onPick=${pickPanel} />
              `,
            )}
          </ol>
          <div class="viewer-bar">
            <button
              type="button"
              class="icon-button"
              aria-label="Panel sebelumnya"
              title="Panel sebelumnya"
              onClick=${() => step(-1)}
            >
              <${Icon} name="caret-left" />
            </button>
            <button
              type="button"
              class="icon-button"
              aria-label="Panel berikutnya"
              title="Panel berikutnya"
              onClick=${() => step(1)}
            >
              <${Icon} name="caret-right" />
            </button>
            ${everything.length
              ? html`
                  <label class="checkbox">
                    <input
                      type="checkbox"
                      checked=${activeOnly}
                      onChange=${(event) => setActiveOnly(event.target.checked)}
                    />
                    Hanya gambar aktif tiap panel
                  </label>
                  <button type="button" class="button" onClick=${() => attempt(measureMissingSimilarity)}>
                    Ukur kemiripan wajah yang belum diukur
                  </button>
                `
              : null}
            <p class="meta numeric viewer-count">
              ${everything.length
                ? `${shown.length} dari ${everything.length} gambar, urut sesuai scene.`
                : 'Semua gambar hasil generate terkumpul di sini.'}
            </p>
          </div>
        </section>
      </div>

      <div class="zone-side">
        <${ImageIsland} panel=${panel} image=${image} />
        <${LogMini} />
      </div>

      <div class="zone-main galeri-kisi">
        <section class="island" aria-labelledby="galeri-kisi-judul">
          <h2 id="galeri-kisi-judul" class="visually-hidden">Semua gambar</h2>
          ${everything.length
            ? html`
                <ul class="cards" ref=${gridRef}>
                  ${shown.map(
                    ({ scene: s, panel: p, image: i }) => html`
                      <li key=${i.id}>
                        <button
                          type="button"
                          class="card"
                          data-panel=${p.id}
                          aria-current=${image && i.id === image.id ? 'true' : null}
                          onClick=${() => pickImage(p.id, i.id)}
                        >
                          <img src=${imageUrl(i)} alt=${altOf(s, p)} loading="lazy" />
                          <span class="card-body">
                            <span class="card-title">${sceneNum.get(s.id)} ${p.title || 'Tanpa judul'}</span>
                            <span class="card-meta numeric">${i.modelName} · ${parametersLabel(i.parameters)}${sheetCaption(i)}${barsCaption(i)}</span>
                          </span>
                        </button>
                      </li>
                    `,
                  )}
                </ul>
              `
            : html`<${EmptyGallery} />`}
        </section>
      </div>
      <${GalleryRail} panel=${panel} image=${image} />
    </div>
  `;
}
