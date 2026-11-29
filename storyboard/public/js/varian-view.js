// Pemilih varian lembar storyboard di penampil panel (docs/kontrak-sub-adegan.md bagian 13). Aturan dan teksnya ada di
// versi.js (bisa diuji tanpa browser); berkas ini hanya menggambar dan memanggil server.
import { html, useEffect, useState } from '/vendor/preact-htm.js';
import {
  cancelQueued,
  composeSubSheet,
  deleteOtherVariants,
  getSheetFrames,
  imageUrl,
  notify,
  openDialog,
  pickSheetFrame,
  useSheetVariant,
  useStore,
} from './store.js';
import { codexGroupText, codexLanes } from './antrean.js';
import { Icon } from './icons.js';
import { childrenOf, panelCode, subSheetNotice } from './pohon.js';
import {
  VARIANT_STATUS,
  deleteOthersBody,
  doneVariants,
  frameCropStyle,
  frameRows,
  sheetOutdatedNote,
  variantGroups,
  variantSummary,
  variationLabel,
} from './versi.js';

/** Satu sel: frame `row.frame` dari satu varian, untuk satu sub. `boxes`: keadaan kotak frame varian itu dari server. */
function FrameCell({ row, image, boxes, busy, onPick }) {
  const index = image.variantOf.index;
  const pressed = row.active?.id === image.id;
  const box = boxes?.status === 'ok' ? boxes.data.frames.find((item) => item.frame === row.frame)?.box : null;
  const crop = box ? frameCropStyle(boxes.data, box) : null;
  const picking = busy === `${row.sub.id}/${image.id}`;
  let thumb;
  if (crop) {
    thumb = html`<span class="frame-crop" style=${crop.frame}><img src=${imageUrl(image)} alt="" loading="lazy" style=${crop.image} /></span>`;
  } else {
    const text = boxes?.status === 'error' ? 'Tidak bisa dipotong' : boxes?.status === 'ok' ? 'Frame tidak ada' : 'Memuat frame…';
    thumb = html`<span class="frame-crop frame-crop-kosong"><span>${text}</span></span>`;
  }
  return html`
    <button
      type="button"
      class="frame-sel"
      aria-pressed=${pressed ? 'true' : 'false'}
      aria-label=${`Varian ${index}, frame ${row.frame}${pressed ? ', sedang dipakai' : ''}`}
      disabled=${!crop && !pressed}
      aria-disabled=${busy ? 'true' : null}
      onClick=${() => !busy && !pressed && onPick(row, image)}
    >
      ${thumb}
      <span class="frame-sel-nama" aria-hidden="true">
        <span>Varian ${index}</span>
        ${pressed ? html`<span class="frame-sel-tag">Dipakai</span>` : picking ? html`<span>Memasang…</span>` : null}
      </span>
    </button>
  `;
}

/**
 * "Pilih frame per sub" (kontrak-sub-adegan.md bagian 13.6): baris per sub, kolom per varian selesai. Kotak frame baru
 * diminta saat bagian ini dibuka, karena server harus membaca tiap lembar PNG untuk menghitungnya.
 */
function FramePicker({ scene, panel, group }) {
  const variants = doneVariants(group);
  const [open, setOpen] = useState(false);
  const [boxes, setBoxes] = useState({});
  const [busy, setBusy] = useState(null);
  const [composing, setComposing] = useState(false);
  const ratio = panel.aspectRatio || '';
  const ids = variants.map((image) => image.id).join(',');
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    setBoxes(Object.fromEntries(variants.map((image) => [image.id, { status: 'loading' }])));
    for (const image of variants) {
      getSheetFrames(panel.id, image.id).then(
        (data) => live && setBoxes((prev) => ({ ...prev, [image.id]: { status: 'ok', data } })),
        (err) => live && setBoxes((prev) => ({ ...prev, [image.id]: { status: 'error', error: err.message } })),
      );
    }
    return () => {
      live = false;
    };
  }, [open, ids, ratio]);

  const rows = frameRows(scene.panels, group);
  const code = (id) => panelCode(scene.panels, id);
  const pick = async (row, image) => {
    setBusy(`${row.sub.id}/${image.id}`);
    try {
      const result = await pickSheetFrame(panel.id, image.id, row.sub.id);
      notify('info', `Sub ${code(row.sub.id)} sekarang memakai frame ${row.frame} dari varian ${image.variantOf.index}${result.cropped ? '' : ' (potongan yang sudah ada)'}.`);
    } catch (err) {
      notify('error', err.message);
    }
    setBusy(null);
  };
  const compose = async () => {
    setComposing(true);
    try {
      notify('info', subSheetNotice(code(panel.id), await composeSubSheet(panel.id)));
    } catch (err) {
      notify('error', err.message);
    }
    setComposing(false);
  };
  const parentActive = panel.images.find((image) => image.id === panel.activeImageId) || null;
  const note = sheetOutdatedNote(rows, parentActive);
  const failed = variants.filter((image) => boxes[image.id]?.status === 'error');

  return html`
    <details class="frame-pilih" onToggle=${(event) => setOpen(event.currentTarget.open)}>
      <summary>Pilih frame per sub</summary>
      <p class="meta">
        Pilih satu frame untuk tiap sub adegan, dari varian mana saja. Frame yang dipilih jadi gambar aktif sub itu, juga di
        sub yang sedang memakai hasil Tandai atau gambar buatannya sendiri; gambar lamanya tetap ada di deretan versi sub.
        Lembar induk tidak berubah.
      </p>
      ${rows.length
        ? html`<ol class="frame-pilih-list">
            ${rows.map(
              (row) => html`
                <li key=${row.sub.id} class="frame-pilih-baris">
                  <p class="frame-pilih-sub">
                    <strong>Sub ${code(row.sub.id)}</strong> ${row.sub.title || 'Tanpa judul'}
                    <span class="meta">${row.active ? `Dipakai: varian ${row.active.variantOf.index}` : row.current}</span>
                  </p>
                  <div class="frame-pilih-sel" role="group" aria-label=${`Frame untuk Sub ${code(row.sub.id)}`}>
                    ${variants.map(
                      (image) => html`<${FrameCell} key=${image.id} row=${row} image=${image} boxes=${boxes[image.id]} busy=${busy} onPick=${pick} />`,
                    )}
                  </div>
                </li>
              `,
            )}
          </ol>`
        : html`<p class="meta" data-testid="frame-pilih-kosong">Sub adegan lembar ini sudah tidak ada di scene, jadi tidak ada frame yang bisa dipilih.</p>`}
      ${failed.map(
        (image) => html`<p key=${image.id} class="meta status-error">Varian ${image.variantOf.index} belum bisa dipilih: ${boxes[image.id].error}</p>`,
      )}
      ${note
        ? html`
            <p class="meta" data-testid="frame-pilih-catatan">${note}</p>
            <div class="button-row">
              <button type="button" class="button" disabled=${composing || Boolean(busy)} onClick=${compose}>
                <${Icon} name="image" />${composing ? 'Menyusun lembar…' : 'Perbarui lembar dari gambar sub'}
              </button>
            </div>
          `
        : null}
    </details>
  `;
}

function VariantTile({ panel, group, tile, busy, onUse }) {
  const { image } = tile;
  const name = `Varian ${tile.index} dari ${group.total}`;
  const chosen = image && group.chosen?.id === image.id;
  const inUse = chosen && panel.activeImageId === image.id;
  const status = `${VARIANT_STATUS[tile.status]}${inUse ? ', sedang dipakai' : chosen ? ', pernah dipakai' : ''}`;
  return html`
    <li class="varian-item" data-status=${tile.status}>
      ${image
        ? html`<button
            type="button"
            class="varian-thumb"
            aria-label=${`${name}. Buka ukuran penuh.`}
            onClick=${() => openDialog({ type: 'image', panelId: panel.id, imageId: image.id })}
          >
            <img src=${imageUrl(image)} alt="" loading="lazy" />
          </button>`
        : html`<div class="varian-thumb varian-kosong" aria-hidden="true">
            ${tile.status === 'running' ? html`<span class="progress-line"></span>` : null}
          </div>`}
      <p class="varian-nama">
        <strong>${name}</strong>
        <span class=${tile.status === 'failed' ? 'meta status-error' : 'meta'}>${status}</span>
      </p>
      ${group.directed ? html`<p class="meta varian-arahan">${variationLabel(tile.index)}</p>` : null}
      ${tile.error ? html`<p class="meta varian-galat">${tile.error}</p>` : null}
      ${image
        ? html`<button type="button" class="button" disabled=${busy || inUse} onClick=${() => onUse(image)}>
            ${inUse ? 'Sedang dipakai' : 'Pakai lembar ini'}
          </button>`
        : null}
    </li>
  `;
}

function VariantGroup({ scene, panel, group }) {
  const { project } = useStore();
  const [busy, setBusy] = useState(false);
  const act = async (work) => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      notify('error', err.message);
    }
    setBusy(false);
  };
  const use = (image) =>
    act(async () => {
      const result = await useSheetVariant(panel.id, image.id);
      if (result.problem) notify('error', `Varian ${image.variantOf.index} jadi lembar aktif, tetapi belum dipotong ke sub adegan: ${result.problem}`);
      else notify('info', `Varian ${image.variantOf.index} dipakai: jadi lembar aktif panel ini, dan ${result.panelIds.length} sub adegan memakai potongannya.`);
    });
  const others = group.tiles.filter((tile) => tile.image && tile.image.id !== group.chosen?.id).length;
  const askDeleteOthers = () =>
    openDialog({
      type: 'confirm',
      title: 'Hapus varian lain?',
      body: deleteOthersBody(group, others),
      confirmLabel: 'Hapus varian lain',
      onConfirm: () => deleteOtherVariants(panel.id, group.chosen.id),
    });
  const codex = panel.job?.engine === 'codex';
  // Kelompok yang sedang dikerjakan Codex: giliran dengan lembar lain dan sisa waktunya (kontrak-sub-adegan.md 13.4).
  const codexNote = codex && group.running ? codexGroupText(codexLanes(project), `panel:${panel.id}`) : '';
  const waiting = group.tiles.some((tile) => tile.status === 'waiting');
  // Pesanan Topview yang sudah terkirim tidak bisa dihentikan; yang bisa dibatalkan hanya varian yang belum berjalan.
  const canCancel = group.running && (codex || waiting);
  let deleteHint = null;
  if (group.running) deleteHint = 'Hapus varian lain bisa dipakai sesudah kelompok ini selesai atau sisanya dibatalkan.';
  else if (!group.chosen && others) deleteHint = 'Pakai satu varian dulu; sesudah itu varian lain bisa dihapus sekaligus.';

  return html`
    <div class="varian-kelompok">
      <p class="meta" role="status">${variantSummary(group)}${group.cancelled ? '. Sisa varian dibatalkan' : ''}.</p>
      ${codexNote ? html`<p class="meta" data-testid="varian-codex-giliran">${codexNote}</p>` : null}
      <ul class="varian-list">
        ${group.tiles.map((tile) => html`<${VariantTile} key=${tile.index} panel=${panel} group=${group} tile=${tile} busy=${busy} onUse=${use} />`)}
      </ul>
      <div class="button-row">
        ${canCancel
          ? html`<button type="button" class="button" disabled=${busy} onClick=${() => act(() => cancelQueued(panel.id))}>
              ${codex ? 'Hentikan Codex dan batalkan sisa varian' : 'Batalkan varian yang belum berjalan'}
            </button>`
          : null}
        ${others
          ? html`<button type="button" class="button button-danger" disabled=${busy || group.running || !group.chosen} onClick=${askDeleteOthers}>
              <${Icon} name="trash" />Hapus varian lain
            </button>`
          : null}
      </div>
      ${canCancel && !codex ? html`<p class="meta">Varian yang sudah terkirim tetap diselesaikan Topview.</p>` : null}
      ${others && deleteHint ? html`<p class="meta">${deleteHint}</p>` : null}
      ${doneVariants(group).length >= 2 ? html`<${FramePicker} scene=${scene} panel=${panel} group=${group} />` : null}
    </div>
  `;
}

/**
 * Semua kelompok varian panel ini, terbaru dulu. Panel lembar dari sub adegan yang belum punya varian mendapat satu
 * kalimat petunjuk; panel lain tidak menampilkan apa-apa.
 */
export function VariantPicker({ scene, panel }) {
  const groups = variantGroups(panel);
  const titleId = `varian-${panel.id}`;
  if (!groups.length) {
    if (!panel.storyboardSheet || !childrenOf(scene.panels, panel.id).length) return null;
    return html`
      <section class="varian" aria-labelledby=${titleId}>
        <h3 id=${titleId} class="field-label">Varian lembar storyboard</h3>
        <p class="meta" data-testid="varian-kosong">
          Belum ada varian. Di dialog Generate, pilih jumlah varian lebih dari 1 untuk membuat beberapa lembar sekaligus, lalu
          pilih yang paling pas di sini.
        </p>
      </section>
    `;
  }
  return html`
    <section class="varian" aria-labelledby=${titleId}>
      <h3 id=${titleId} class="field-label">Varian lembar storyboard</h3>
      <p class="meta">
        Varian belum dipotong ke sub adegan dan tidak mengganti gambar aktif. "Pakai lembar ini" menjadikannya lembar aktif panel
        ini dan memotongnya ke sub adegan.
      </p>
      ${groups.map((group) => html`<${VariantGroup} key=${group.batchId} scene=${scene} panel=${panel} group=${group} />`)}
    </section>
  `;
}
