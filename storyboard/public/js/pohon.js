// Pohon sub adegan di layar (docs/kontrak-sub-adegan.md). Tanpa impor browser supaya bisa diuji dengan node --test.
// Aturannya sama dengan server/plan.mjs (treeOrder, panelCode, sheetFrames).

export const SUB_DEPTH_MAX = 5; // sama dengan server/plan.mjs
export const SHEET_FRAMES_MAX = 9; // sama dengan server/plan.mjs
export const SUB_PANELS_MIN = 2; // sama dengan server/claude-content.mjs

export const childrenOf = (panels, id) => panels.filter((panel) => (panel.parentId ?? null) === id);

/**
 * Baris pohon urut induk lalu sub: `{ panel, depth, code, kids }` dengan `depth` 1 untuk panel utama, `code` 01, 01.2,
 * 01.2.1, dan `kids` jumlah sub langsung. Induk yang tidak ada di scene dianggap tidak ada: panelnya jadi panel utama.
 */
export function panelTree(panels) {
  const ids = new Set(panels.map((panel) => panel.id));
  const parentOf = (panel) => (panel.parentId && ids.has(panel.parentId) && panel.parentId !== panel.id ? panel.parentId : null);
  const rows = [];
  const placed = new Set();
  const visit = (parentId, depth, prefix) => {
    const kids = panels.filter((panel) => parentOf(panel) === parentId && !placed.has(panel.id));
    kids.forEach((panel, index) => {
      placed.add(panel.id);
      const code = prefix ? `${prefix}.${index + 1}` : String(index + 1).padStart(2, '0');
      rows.push({ panel, depth, code, kids: panels.filter((item) => parentOf(item) === panel.id).length });
      visit(panel.id, depth + 1, code);
    });
  };
  visit(null, 1, '');
  // Lingkaran induk (data rusak) tetap tampil sebagai panel utama di akhir.
  for (const panel of panels) if (!placed.has(panel.id)) rows.push({ panel, depth: 1, code: String(rows.length + 1).padStart(2, '0'), kids: 0 });
  return rows;
}

/** Nomor satu panel di pohon scene, atau '' bila panel tidak ada di sana. */
export const panelCode = (panels, panelId) => panelTree(panels).find((row) => row.panel.id === panelId)?.code || '';

/** Id semua turunan panel. */
export function descendantIds(panels, id) {
  const out = [];
  for (const child of childrenOf(panels, id)) out.push(child.id, ...descendantIds(panels, child.id));
  return out;
}

/** Tingkat panel: 1 untuk panel utama. */
export const depthOf = (panels, panelId) => panelTree(panels).find((row) => row.panel.id === panelId)?.depth || 1;

/**
 * Sumber frame lembar panel ini, aturan sheetFrames di server: sub langsungnya bila ada, selain itu panel sejajarnya.
 * `filled`: yang berisi Prompt visual, `frames`: yang masuk lembar, `subs`: true bila dari sub.
 */
export function sheetSource(panels, panel) {
  const kids = childrenOf(panels, panel.id);
  const source = kids.length ? kids : childrenOf(panels, panel.parentId ?? null);
  const filled = source.filter((item) => item.prompt.trim());
  return { source, filled, frames: filled.slice(0, SHEET_FRAMES_MAX), subs: kids.length > 0 };
}

/**
 * Sel lembar susunan panel induk, aturan composeSubSheet di server (kontrak-sub-adegan.md bagian 10): sub langsung,
 * paling banyak SHEET_FRAMES_MAX. `frames`: jumlah sel, `filled`: sel yang sub-nya punya gambar.
 */
export function subSheetSource(panels, panel) {
  const subs = childrenOf(panels, panel.id).slice(0, SHEET_FRAMES_MAX);
  return { frames: subs.length, filled: subs.filter((sub) => sub.images.length).length };
}

/** Pesan sesudah "Perbarui lembar dari gambar sub" untuk Panel `code`; `result` jawaban POST panels/<pid>/sub-sheets. */
export function subSheetNotice(code, { unchanged, frames, empty, over, moved }) {
  // `moved`: sub yang gambar aktifnya dipindah server ke potongan lembar terbaru (atau ke versi terbaru bila belum ada yang aktif).
  const shifted = moved ? [`Gambar aktif ${moved} sub adegan dipindah ke yang terbaru.`] : [];
  if (unchanged) return [`Lembar Panel ${code} sudah memakai gambar sub adegan yang sekarang. Tidak ada versi baru.`, ...shifted].join(' ');
  return [
    `Lembar Panel ${code} diperbarui dari gambar ${frames - empty} sub adegan.`,
    ...shifted,
    ...(empty ? [`${empty} sel kosong karena sub adegannya belum punya gambar.`] : []),
    ...(over ? [`${over} sub adegan sesudah yang ke-${SHEET_FRAMES_MAX} tidak ikut.`] : []),
  ].join(' ');
}

/** Baris yang tampil: sub dari panel yang dilipat (`folded[id]`) disembunyikan. */
export function visibleRows(rows, folded) {
  const hidden = new Set();
  return rows.filter((row) => {
    const parentId = row.panel.parentId;
    if (parentId && (hidden.has(parentId) || folded[parentId])) {
      hidden.add(row.panel.id);
      return false;
    }
    return true;
  });
}
