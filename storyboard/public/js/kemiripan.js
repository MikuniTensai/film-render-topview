// Teks dan aturan tampilan cek kemiripan wajah (docs/kontrak-kemiripan-wajah.md bagian 8). Tanpa impor browser supaya
// bisa diuji dengan node --test. Ambang, label, dan persen dihitung server (server/face-score.mjs); berkas ini hanya
// menampilkan yang tersimpan di rekaman gambar.

export const SIMILARITY_LABEL = { mirip: 'Mirip', ragu: 'Ragu', 'tidak-mirip': 'Tidak mirip', 'tidak-terukur': 'Tidak terukur' };

const REASON = {
  acuan: 'detail wajah Karakter ini tidak terbaca',
  'tanpa-wajah': 'tidak ada wajah terdeteksi',
  'deteksi-lemah': 'wajahnya tidak cukup jelas',
  'wajah-kecil': 'wajahnya lebih kecil dari 40 piksel',
  menyamping: 'wajahnya menyamping, acuannya wajah depan',
  'wajah-lain': 'wajah yang ada jauh berbeda dari detail wajahnya, kemungkinan wajah orang lain',
  'tanpa-pasangan': 'wajah yang terukur lebih cocok dengan Karakter lain',
  beragam: 'sebabnya berbeda per frame',
};

export const SIMILARITY_NOTE =
  'Persen ini perkiraan dari skor kemiripan model wajah, belum dikalibrasi dengan penilaian mata. Pakai sebagai petunjuk untuk melihat ulang gambarnya, bukan sebagai keputusan. Diukur di komputer ini; gambar tidak dikirim ke mana pun.';

/**
 * Id Karakter yang diukur di satu gambar; kosong berarti gambar itu tidak diukur dan bagian kemiripan tidak tampil.
 * Salinan similarityTargets di server/face-score.mjs (diuji sama di test/).
 */
export function similarityCharacterIds(project, panel, image) {
  const withFace = new Set(project.assets.filter((asset) => asset.kind === 'character' && asset.faceImages?.length).map((asset) => asset.id));
  const panels = project.scenes.flatMap((scene) => scene.panels);
  const ids = image.storyboard
    ? image.storyboard.panelIds.flatMap((id) => panels.find((item) => item.id === id)?.assetIds || [])
    : panel.assetIds || [];
  return [...new Set(ids)].filter((id) => withFace.has(id));
}

/** 0.6234 menjadi "0,62": koma desimal seperti angka lain di layar. */
const scoreText = (score) => score.toFixed(2).replace('.', ',');

/**
 * Satu baris hasil untuk layar: `{ key, name, status, label, value, detail }`. `value` teks persen ("kira-kira 82%")
 * atau null bila tidak terukur; `detail` skor mentah, atau sebab tidak terukur. Ringkasan lembar (`item.expected`
 * ada): label dan persen frame terukur terlemah, persen terbaik bila frame-nya lain, dan berapa frame yang terukur.
 * `assets`: aset proyek untuk nama; Karakter yang asetnya sudah dihapus disebut apa adanya.
 */
export function similarityRow(item, assets) {
  const name = assets.find((asset) => asset.id === item.assetId)?.name || 'Karakter yang sudah dihapus';
  const row = { key: item.assetId, name, status: item.status, label: SIMILARITY_LABEL[item.status] };
  if (item.status === 'tidak-terukur') {
    const reason = REASON[item.reason] || 'sebabnya tidak tercatat';
    return { ...row, value: null, detail: item.expected ? `${reason}. Tidak terukur di ${item.expected} dari ${item.expected} frame.` : reason };
  }
  const percent = `kira-kira ${item.percent}%`;
  const score = `skor ${scoreText(item.score)}`;
  // Rekaman aturan nilai versi 1: satu angka terlemah saja.
  if (!item.expected) return { ...row, value: percent, detail: `${score}${item.frame ? `, terendah di frame ${item.frame}` : ''}` };
  const counted = `Terukur di ${item.measured} dari ${item.expected} frame.`;
  if (item.best.frame === item.frame) return { ...row, value: percent, detail: `${score} di frame ${item.frame}. ${counted}` };
  return {
    ...row,
    value: `terlemah ${percent}, terbaik kira-kira ${item.best.percent}%`,
    detail: `${score} di frame ${item.frame} dan ${scoreText(item.best.score)} di frame ${item.best.frame}. ${counted}`,
  };
}

/** Pesan gagal ukur: sebabnya dari server, dan penegasan bahwa gambarnya tetap ada. */
export const similarityFailure = (record) => `Cek kemiripan wajah gagal. ${record.error || 'Sebabnya tidak tercatat.'} Gambarnya tidak terpengaruh.`;
