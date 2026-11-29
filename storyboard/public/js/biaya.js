// Teks biaya generate (keputusan Ay 25): fungsi murni tanpa impor, supaya bisa dites di Node.

export const NOT_RECORDED = 'Biaya tidak tercatat (dibuat sebelum pencatatan)';
export const ORDINARY_CREDIT = 'Generate dari NiteMovie memakai kredit biasa, bukan Unlimited.';
export const CODEX_QUOTA = 'Jatah Codex di PC ini, bukan kredit Topview';
export const NO_COST = 'Tanpa biaya: disusun dari gambar sub adegan, tanpa generate';

const credit = (value) => `${Number(value).toLocaleString('id-ID', { maximumFractionDigits: 2 })} kredit`;
const known = (value) => value !== null && value !== undefined && Number.isFinite(Number(value));

/**
 * Peringatan di dialog konfirmasi. `items` = pesanan yang siap dikirim, masing-masing membawa
 * `costEstimate` dari server. Unlimited hanya disebut bila perkiraan Topview menyatakan unlimitedApplied true.
 */
export function creditNotice(items, total, balance) {
  const applied = items.filter((item) => item.costEstimate?.unlimitedApplied === true).length;
  const lines = [];
  if (applied && applied === items.length) {
    lines.push('Perkiraan Topview menyatakan mode Unlimited berlaku untuk pesanan ini.');
  } else {
    lines.push(ORDINARY_CREDIT);
    if (applied) lines.push(`Perkiraan Topview menyatakan Unlimited berlaku untuk ${applied} dari ${items.length} pesanan.`);
  }
  if (known(total) && known(balance)) {
    lines.push(`Perkiraan potongan ${credit(total)}, saldo sesudahnya ${credit(balance - total)}.`);
  }
  return lines;
}

/** Baris biaya untuk detail gambar atau klip: `{ estimate, actual, reason }`, atau hanya `estimate` untuk rekaman lama. */
export function costLines(cost) {
  if (!cost) return { estimate: NOT_RECORDED, actual: null, reason: null };
  if (cost.quota === 'codex') return { estimate: CODEX_QUOTA, actual: null, reason: null };
  if (cost.quota === 'none') return { estimate: NO_COST, actual: null, reason: null };
  const estimate = cost.estimate;
  let estimateText = 'Perkiraan tidak tercatat (dikirim tanpa dialog konfirmasi)';
  if (estimate && known(estimate.credits)) {
    estimateText = `Perkiraan ${credit(estimate.credits)}`;
    if (known(estimate.estimatedCredits) && estimate.estimatedCredits !== estimate.credits) {
      estimateText += ` (harga model ${credit(estimate.estimatedCredits)})`;
    }
    estimateText += estimate.unlimitedApplied === true ? ', Unlimited menurut perkiraan Topview' : ', kredit biasa';
  } else if (estimate) {
    estimateText = 'Perkiraan tidak diberikan Topview';
  }
  const actual = cost.actual;
  if (actual?.status === 'confirmed') {
    return { estimate: estimateText, actual: `Potongan nyata ${credit(actual.credits)} (log kredit Topview)`, reason: null };
  }
  return { estimate: estimateText, actual: 'Potongan nyata belum terkonfirmasi', reason: actual?.reason || null };
}

/** Total biaya semua gambar dan klip satu proyek, dari rekaman yang tersimpan. */
export function projectCost(project) {
  const records = project.scenes.flatMap((scene) => [
    // Salinan lembar storyboard di panel frame lain (copyOf), potongannya di sub adegan (cropOf), dan lembar yang
    // disusun dari gambar sub (composedOf) bukan pesanan baru.
    ...scene.panels.flatMap((panel) => panel.images.filter((image) => !image.copyOf && !image.cropOf && !image.composedOf)),
    ...(scene.clips || []).flatMap((clip) => clip.videos),
  ]);
  const summary = { orders: records.length, estimated: 0, estimatedCount: 0, confirmed: 0, confirmedCount: 0, unconfirmedCount: 0, unrecordedCount: 0, codexCount: 0 };
  for (const record of records) {
    const cost = record.cost;
    if (cost?.quota === 'codex') {
      summary.codexCount += 1;
      continue;
    }
    if (!cost) {
      summary.unrecordedCount += 1;
      continue;
    }
    if (known(cost.estimate?.credits)) {
      summary.estimated += Number(cost.estimate.credits);
      summary.estimatedCount += 1;
    }
    if (cost.actual?.status === 'confirmed') {
      summary.confirmed += Number(cost.actual.credits);
      summary.confirmedCount += 1;
    } else {
      summary.unconfirmedCount += 1;
    }
  }
  return summary;
}
