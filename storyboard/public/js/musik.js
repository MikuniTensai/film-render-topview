// Tab Musik proyek MV (mockup 2026-11-25-musik v2, keputusan Ay no. 33). Tanpa impor browser supaya bisa diuji dengan
// node --test (pola video-summary.js). Bentuk data mengikuti docs/kontrak-musik.md bagian 4 dan 7.

export const SEMUA = 'semua';
export const LINE_MAX = 300;
export const VOICE_DESCRIPTION_MAX = 300;

export const STEPS = [
  { key: 'lirik', label: 'Lirik', long: 'Lirik' },
  { key: 'lagu', label: 'Lagu', long: 'Lagu' },
  { key: 'waktu', label: 'Waktu', long: 'Waktu dan lip sync' },
  { key: 'rakit', label: 'Rakit', long: 'Rakit MV' },
];

export const ribu = (n) => n.toLocaleString('id-ID');
const pad2 = (n) => String(n).padStart(2, '0');

/** "3:05,4" dari milidetik: sepersepuluh detik seperti mockup, karena satu ketukan bisa di bawah setengah detik. */
export function formatMs(ms) {
  const tenths = Math.round(ms / 100);
  return `${Math.floor(tenths / 600)}:${pad2(Math.floor((tenths % 600) / 10))},${tenths % 10}`;
}

/** Penyanyi yang berlaku untuk satu baris: pengecualian baris, atau penyanyi bagian. */
export const lineSingers = (section, line) => line.singers ?? section.singers;

/** "Semua", nama karakter dipisah koma, atau '' bila belum ada. Id yang bukan Karakter lagi dilewati. */
export function singerNames(ids, characters) {
  if (ids.includes(SEMUA)) return 'Semua';
  return characters.filter((asset) => ids.includes(asset.id)).map((asset) => asset.name).join(', ');
}

/** Lirik tanpa penanda penyanyi, bentuknya sama dengan kompilasi server saat penanda mati (kontrak 4.4). */
export const plainLyrics = (sections) =>
  sections.map((section) => [`[${section.label}]`, ...section.lines.map((line) => line.text)].join('\n')).join('\n\n');

/** Hitungan untuk Status lirik. `noSinger`: label bagian yang punya baris tanpa penyanyi, tanpa duplikat. */
export function lyricsCounts(sections) {
  const lines = sections.flatMap((section) => section.lines.map((line) => ({ section, line })));
  const noSinger = lines.filter(({ section, line }) => !lineSingers(section, line).length);
  return {
    parts: sections.length,
    lines: lines.length,
    plain: sections.length ? plainLyrics(sections).length : 0,
    noSinger: noSinger.length,
    noSingerLabels: [...new Set(noSinger.map(({ section }) => section.label))],
  };
}

/**
 * Baris pertama yang belum bisa disimpan server (teks 1 sampai 300 karakter, satu baris), atau null.
 * Lirik baru dikirim bila semua baris sah, supaya baris kosong yang baru ditambah tidak ditolak 400 saat diketik.
 */
export function lyricsProblem(sections) {
  for (const [si, section] of sections.entries()) {
    for (const [li, line] of section.lines.entries()) {
      const text = line.text.trim();
      if (!text) return { si, li, text: 'Baris kosong belum tersimpan. Isi atau hapus baris ini.' };
      if (text.length > LINE_MAX) return { si, li, text: `Baris lebih dari ${LINE_MAX} karakter belum tersimpan.` };
    }
  }
  return null;
}

/** Ringkasan satu bagian di kepalanya: "4 baris · Vinka, Fara". */
export function sectionMeta(section, characters) {
  const ids = new Set();
  let semua = false;
  for (const line of section.lines) {
    const who = lineSingers(section, line);
    if (who.includes(SEMUA)) semua = true;
    else who.forEach((id) => ids.add(id));
  }
  const solo = singerNames([...ids], characters);
  const who = semua ? `Semua${solo ? `; solo ${solo}` : ''}` : solo;
  return `${section.lines.length} baris · ${who || 'belum ada penyanyi'}`;
}

/** Baris berurutan dengan penyanyi yang sama: nama hanya ditulis di baris pertama (tampilan terkunci, mockup 2b). */
export function sameSingersAsPrevious(section, index) {
  if (index === 0) return false;
  const key = (line) => [...lineSingers(section, line)].sort().join('+');
  return key(section.lines[index - 1]) === key(section.lines[index]);
}

/** Versi lagu yang dibuat dari lirik sebelum diubah ("usang"), kontrak 4.3. */
export const isStale = (track, lyrics) => Boolean(track.lyricsSha && track.lyricsSha !== lyrics.sha);

const sameSet = (a, b) => a.length === b.length && a.every((id) => b.includes(id));

/**
 * Bagian dengan penyanyi satu baris diganti. Server tidak menerima penyanyi baris kosong (`null` = ikut bagian), jadi
 * bila baris dikosongkan sementara bagiannya punya penyanyi, penyanyi bagian dipindah ke tiap baris lain dulu.
 */
export function withLineSingers(section, index, ids) {
  const lines = section.lines.map((line) => ({ ...line }));
  if (ids.length) {
    lines[index].singers = sameSet(ids, section.singers) ? null : ids;
    return { ...section, lines };
  }
  if (!section.singers.length) {
    lines[index].singers = null;
    return { ...section, lines };
  }
  return {
    ...section,
    singers: [],
    lines: lines.map((line, i) => ({ ...line, singers: i === index ? null : line.singers ?? section.singers })),
  };
}

/** "Pakai untuk semua baris bagian ini": penyanyi baris itu menjadi penyanyi bagian, pengecualian baris dibuang. */
export function singersForSection(section, index) {
  const ids = lineSingers(section, section.lines[index]);
  return { ...section, singers: [...ids], lines: section.lines.map((line) => ({ ...line, singers: null })) };
}

/** Hitungan baris per karakter di seluruh lirik: baris sendiri atau berdua, dan baris "Semua". */
export function characterLines(sections, assetId) {
  let own = 0;
  let semua = 0;
  for (const section of sections) {
    for (const line of section.lines) {
      const who = lineSingers(section, line);
      if (who.includes(SEMUA)) semua += 1;
      else if (who.includes(assetId)) own += 1;
    }
  }
  return [own ? `${own} baris sendiri atau berdua` : '', semua ? `${semua} baris Semua` : ''].filter(Boolean).join(', ') || 'Tidak punya baris';
}

/** Keterangan tiap langkah di kolom kiri, dihitung dari jawaban GET /music. */
export function stepNotes(music) {
  const { lyrics, tracks, activeTrackId } = music;
  const active = tracks.find((track) => track.id === activeTrackId) || null;
  const lirik = !lyrics.sections.length ? 'Lirik masih kosong' : lyrics.lockedAt ? 'Terkunci' : 'Draf, belum dikunci';
  const lagu = active ? `Aktif: ${active.title}${isStale(active, lyrics) ? ' (usang)' : ''}` : 'Belum ada lagu aktif';
  return { lirik, lagu, waktu: active ? 'Belum tersedia' : 'Menunggu lagu aktif', rakit: 'Belum tersedia' };
}

/** Panjang lagu untuk ringkasan klip: lagu aktif dari GET /music, atau isian Pengaturan bila belum ada lagu aktif. */
export function songSeconds(music, settings) {
  if (music?.data?.activeTrackId && Number.isFinite(music.songDurationSec)) return music.songDurationSec;
  return settings.songDurationSec ?? null;
}

/** Puncak gelombang dari sampel audio: `count` nilai 0..1, puncak absolut per potongan, kanal pertama saja. */
export function peaks(samples, count) {
  const out = new Array(count).fill(0);
  if (!samples.length) return out;
  const size = samples.length / count;
  let max = 0;
  for (let i = 0; i < count; i += 1) {
    let peak = 0;
    const end = Math.min(samples.length, Math.floor((i + 1) * size));
    for (let j = Math.floor(i * size); j < end; j += 1) peak = Math.max(peak, Math.abs(samples[j]));
    out[i] = peak;
    max = Math.max(max, peak);
  }
  return max ? out.map((value) => value / max) : out;
}
