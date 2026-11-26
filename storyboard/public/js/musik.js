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

// ---------- Perkiraan waktu per bagian (kontrak bagian 12) ----------
// Hitungan tetap dari tempo dan jumlah bar, bukan tebakan Claude. Asumsi birama 4/4: satu bar = 4 ketukan = 240/BPM detik.

export const TEMPO_DEFAULT = 124; // tempo di Konsep Great To Grow
export const TEMPO_MIN = 40;
export const TEMPO_MAX = 240;
export const BARS_MAX = 256;
// Satu suku kata per ketukan setengah: delapan suku kata mengisi satu bar 4/4 tanpa jeda.
const SYLLABLES_PER_BAR = 8;
const PHRASE_BARS = 4; // frasa lagu pop berkelompok 4 bar
const INTRO_LEAD_BARS = 4; // musik pembuka sebelum vokal pertama
const OUTRO_TAIL_BARS = 4; // musik penutup sesudah vokal terakhir
const BREAK_MIN_BARS = 16; // dance break: rangkaian gerak diulang dua kali
const EMPTY_BARS = 8; // bagian instrumental tanpa baris: satu frasa 8 bar

/**
 * Perkiraan suku kata: kelompok huruf vokal per kata (diftong ai, au, oi dihitung satu), paling sedikit satu per kata,
 * jadi huruf yang dieja seperti "B! P! A!" tetap terhitung tiga.
 */
export function syllables(text) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).reduce((sum, word) => sum + Math.max(1, (word.match(/[aiueoéèê]+/g) || []).length), 0);
}

/** Bar satu baris: baris pendek (chant, hook) satu bar; tiap delapan suku kata menambah satu bar. */
export const lineBars = (text) => Math.max(1, Math.ceil(syllables(text) / SYLLABLES_PER_BAR));

/** Bar bawaan satu bagian dari barisnya dan jenis bagiannya (dibaca dari label), dibulatkan ke atas ke kelipatan 4. */
export function defaultBars(section) {
  const label = section.label.toLowerCase();
  let bars = section.lines.reduce((sum, line) => sum + lineBars(line.text), 0);
  if (/\bintro\b/.test(label)) bars += INTRO_LEAD_BARS;
  if (/\b(outro|ending)\b/.test(label)) bars += OUTRO_TAIL_BARS;
  if (/break|instrumental|interlude/.test(label)) bars = Math.max(bars, BREAK_MIN_BARS);
  if (!bars) bars = EMPTY_BARS;
  return Math.ceil(bars / PHRASE_BARS) * PHRASE_BARS;
}

/** Tempo dari style lagu bila tertulis ("tempo 124 BPM"), atau null. */
export function tempoFromStyles(styles) {
  const match = /(\d{2,3})\s*bpm/i.exec(styles || '');
  const bpm = match ? Number(match[1]) : null;
  return bpm >= TEMPO_MIN && bpm <= TEMPO_MAX ? bpm : null;
}

/** Tempo yang dipakai perkiraan dan asalnya: isian tempo, style lagu, atau bawaan. */
export function tempoInUse(music) {
  if (music.timing?.tempo) return { bpm: music.timing.tempo, source: 'isian' };
  const fromStyles = tempoFromStyles(music.draft.styles);
  return fromStyles ? { bpm: fromStyles, source: 'style' } : { bpm: TEMPO_DEFAULT, source: 'bawaan' };
}

/** "3:05" dari detik, dibulatkan ke detik terdekat. */
export function formatSec(sec) {
  const whole = Math.round(sec);
  return `${Math.floor(whole / 60)}:${pad2(whole % 60)}`;
}

/**
 * Mulai dan selesai tiap bagian berurutan, dari bar (ubahan Ay di `timing.bars`, atau bawaan) dan tempo.
 * Bagian yang diulang (Chorus 2, Final Chorus) dihitung masing-masing karena tiap bagian lirik berdiri sendiri.
 */
export function estimateTimes(music) {
  const { bpm, source } = tempoInUse(music);
  const barSec = 240 / bpm;
  let at = 0;
  const rows = music.lyrics.sections.map((section) => {
    const custom = section.id ? music.timing?.bars?.[section.id] ?? null : null;
    const bars = custom ?? defaultBars(section);
    const row = { id: section.id, label: section.label, bars, defaultBars: defaultBars(section), custom: custom !== null, startSec: at, endSec: at + bars * barSec };
    at = row.endSec;
    return row;
  });
  return { bpm, source, barSec, rows, totalSec: at, totalBars: rows.reduce((sum, row) => sum + row.bars, 0) };
}

/** Rentang scene asal bagian ini di lagu aktif (keputusan no. 35), atau null. */
export function activeRange(music, section) {
  const track = music.tracks.find((item) => item.id === music.activeTrackId);
  return (track && section.fromSceneId && track.ranges?.[section.fromSceneId]) || null;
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
