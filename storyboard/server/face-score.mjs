// Aturan nilai cek kemiripan wajah (docs/kontrak-kemiripan-wajah.md bagian 4 dan 5): wajah mana yang terukur, ambang
// label, pemetaan skor ke persen, dan Karakter mana yang diukur di satu gambar. Satu-satunya tempat angka-angka itu.
// Fungsi murni tanpa impor config.mjs, supaya bisa diuji dan dipakai worker.

// Naikkan tiap kali ambang, pemetaan persen, atau aturan terukur di berkas ini berubah. Ikut disimpan di tiap hasil,
// jadi hasil dari aturan lama dikenali dan diukur ulang oleh "ukur yang belum diukur".
export const SCORE_VERSION = 2;

// Wajah yang tidak memenuhi ini "tidak terukur", bukan 0%. Angka dari uji 29 Nov 2026 pada 76 gambar panel:
// di bawah skor deteksi 0,80 kotaknya sering bukan wajah, dan di bawah sisi 40 px tebakan identitas mendekati acak.
export const DETECTION_MIN = 0.8;
export const SIDE_MIN = 40;
// Hidung di luar garis mata. Acuannya wajah depan, dan pada uji yang sama skor wajah profil tidak memisahkan Karakter
// yang benar dari yang salah (kontrol: benar 0,25, salah sampai 0,31).
export const PROFILE_FROM = 0.5;

// Wajah terukur yang skornya ke Karakter di bawah ini dianggap wajah orang lain (foto di layar, figuran), bukan
// Karakter yang meleset. Dari 156 pasangan di 100 gambar uji (29 Nov 2026, dilihat satu per satu): 28 wajah foto di
// monitor berskor -0,10 sampai 0,10, wajah Karakter yang bergeser paling rendah 0,21, di antaranya kosong. 0,15 titik
// tengah celah itu. Orang lain bisa berskor sampai 0,34 (kontrol), jadi ini hanya menyaring yang jauh.
export const OTHER_BELOW = 0.15;

// Ambang label atas skor cosine SFace. Belum dikalibrasi dengan penilaian mata Ay.
export const SIMILAR_FROM = 0.45;
export const UNSURE_FROM = 0.36;

// Pemetaan skor cosine ke persen: [skor, persen], lurus di antara dua titik, rata di luar ujungnya. Titik awal dari
// Nisa (29 Nov 2026): kedua ambang label, median kontrol positif (0,62), dan dua ujung. Persen ini perkiraan untuk
// dibaca manusia, bukan peluang; mengkalibrasinya cukup mengganti titik di sini dan menaikkan SCORE_VERSION.
export const PERCENT_ANCHORS = [
  [0.1, 5],
  [UNSURE_FROM, 50],
  [SIMILAR_FROM, 70],
  [0.62, 90],
  [0.75, 99],
];

export function similarityPercent(score) {
  const [first] = PERCENT_ANCHORS;
  const last = PERCENT_ANCHORS.at(-1);
  if (score <= first[0]) return first[1];
  if (score >= last[0]) return last[1];
  const at = PERCENT_ANCHORS.findIndex(([value]) => score < value);
  const [fromScore, fromPercent] = PERCENT_ANCHORS[at - 1];
  const [toScore, toPercent] = PERCENT_ANCHORS[at];
  return Math.round(fromPercent + ((score - fromScore) / (toScore - fromScore)) * (toPercent - fromPercent));
}

export const similarityStatus = (score) => (score >= SIMILAR_FROM ? 'mirip' : score >= UNSURE_FROM ? 'ragu' : 'tidak-mirip');

/** Sebab satu wajah `{ det, side, facing }` tidak terukur, atau null bila terukur. */
export function faceProblem(face) {
  if (face.det < DETECTION_MIN) return 'deteksi-lemah';
  if (face.side < SIDE_MIN) return 'wajah-kecil';
  if (face.facing >= PROFILE_FROM) return 'menyamping';
  return null;
}

/**
 * Karakter yang diukur di satu gambar panel, atau null bila tidak ada (gambar itu tidak diukur sama sekali). Hanya
 * Karakter yang punya detail wajah (`faceImages`) yang bisa diukur. Gambar biasa dan potongan lembar: Karakter di
 * `panel.assetIds`. Lembar storyboard: per frame, Karakter panel frame itu sekarang (`storyboard.panelIds`), sama
 * dengan asal aset lembar di sheetPanel (plan.mjs). Hasil `{ characterIds, frames }`; `frames` null bila bukan lembar,
 * selain itu `[{ frame, panelId, characterIds }]` (`frame` mulai 1).
 */
export function similarityTargets(project, panel, image) {
  const withFace = new Set(project.assets.filter((asset) => asset.kind === 'character' && asset.faceImages?.length).map((asset) => asset.id));
  const pick = (ids) => [...new Set(ids || [])].filter((id) => withFace.has(id));
  if (!image.storyboard) {
    const characterIds = pick(panel.assetIds);
    return characterIds.length ? { characterIds, frames: null } : null;
  }
  const panels = project.scenes.flatMap((scene) => scene.panels);
  const frames = image.storyboard.panelIds.map((panelId, index) => ({
    frame: index + 1,
    panelId,
    characterIds: pick(panels.find((item) => item.id === panelId)?.assetIds),
  }));
  const characterIds = pick(frames.flatMap((frame) => frame.characterIds));
  return characterIds.length ? { characterIds, frames } : null;
}

const round = (value) => Math.round(value * 10_000) / 10_000;

/**
 * Nilai tiap Karakter di satu daerah gambar (seluruh gambar, atau satu frame lembar). Satu wajah untuk satu Karakter:
 * pasangan (wajah terukur, Karakter) berskor tertinggi dipasangkan dulu, supaya dua Karakter tidak mengaku wajah yang
 * sama. `references`: `{ id: sebab acuan tidak terbaca | null }`.
 * Hasil per Karakter `{ assetId, status, score, percent }`, atau `{ assetId, status: 'tidak-terukur', reason, detail? }`
 * dengan `reason` 'acuan', 'tanpa-wajah', 'deteksi-lemah', 'wajah-kecil', 'menyamping', 'wajah-lain' (wajah terukur
 * yang tersisa berskor di bawah OTHER_BELOW ke Karakter ini), atau 'tanpa-pasangan' (semua wajah di daerah itu terukur
 * dan sudah dipasangkan ke Karakter lain).
 */
export function scoreRegion(faces, characterIds, references) {
  const usable = faces.filter((face) => !faceProblem(face));
  const pairs = usable
    .flatMap((face) => characterIds.filter((id) => !references[id] && face.scores[id] >= OTHER_BELOW).map((id) => ({ face, id, score: face.scores[id] })))
    .sort((a, b) => b.score - a.score);
  const matched = new Map();
  const taken = new Set();
  for (const { face, id, score } of pairs) {
    if (matched.has(id) || taken.has(face)) continue;
    matched.set(id, score);
    taken.add(face);
  }
  // Karakter yang tidak kebagian wajah: bila ada wajah tidak terukur di daerah ini, wajah itu mungkin miliknya, jadi
  // sebabnya diambil dari yang paling jelas terdeteksi di antara wajah tidak terukur. Baru sesudah itu wajah orang lain.
  const skipped = faces.filter(faceProblem).sort((a, b) => b.det - a.det)[0];
  const leftover = usable.some((face) => !taken.has(face)) ? 'wajah-lain' : usable.length ? 'tanpa-pasangan' : 'tanpa-wajah';
  return characterIds.map((assetId) => {
    if (references[assetId]) return { assetId, status: 'tidak-terukur', reason: 'acuan', detail: references[assetId] };
    if (matched.has(assetId)) {
      const score = matched.get(assetId);
      return { assetId, status: similarityStatus(score), score: round(score), percent: similarityPercent(score) };
    }
    return { assetId, status: 'tidak-terukur', reason: skipped ? faceProblem(skipped) : leftover };
  });
}

/**
 * Hasil mesin ukur (`{ faces, references }`) menjadi isi rekaman gambar. Gambar biasa: `characters`. Lembar: `frames`
 * per frame, dan `characters` meringkas tiap Karakter di antara frame yang mengharapkannya: `measured` dari `expected`
 * frame terukur, nilai dan label frame terukur terlemah (dengan `frame`-nya), dan `best` frame terukur terbaik. Frame
 * tidak terukur tidak menurunkan label. Tidak terukur di semua frame: 'tidak-terukur' dengan sebab yang sama di semua
 * frame, atau 'beragam'.
 */
export function scoreImage({ faces, references }, targets) {
  if (!targets.frames) return { faces: faces.length, characters: scoreRegion(faces, targets.characterIds, references) };
  const frames = targets.frames
    .filter((frame) => frame.characterIds.length)
    .map(({ frame, panelId, characterIds }) => ({
      frame,
      panelId,
      characters: scoreRegion(faces.filter((face) => face.frame === frame), characterIds, references),
    }));
  const characters = targets.characterIds.map((assetId) => {
    const found = frames.flatMap(({ frame, characters: list }) => list.filter((item) => item.assetId === assetId).map((item) => ({ ...item, frame })));
    const measured = found.filter((item) => item.status !== 'tidak-terukur').sort((a, b) => a.score - b.score);
    const count = { measured: measured.length, expected: found.length };
    if (measured.length) {
      const { score, percent, frame } = measured.at(-1);
      return { ...measured[0], best: { score, percent, frame }, ...count };
    }
    const { frame, ...first } = found[0];
    return found.every((item) => item.reason === first.reason) ? { ...first, ...count } : { assetId, status: 'tidak-terukur', reason: 'beragam', ...count };
  });
  return { faces: faces.length, characters, frames };
}
