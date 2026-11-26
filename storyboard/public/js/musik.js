// Tab Musik proyek MV (mockup 2026-11-25-musik v2, keputusan Ay no. 33). Tanpa impor browser supaya bisa diuji dengan
// node --test (pola video-summary.js). Bentuk data mengikuti docs/kontrak-musik.md bagian 4 dan 7.

export const SEMUA = 'semua';
export const LINE_MAX = 300;
// Batas server (LYRICS_LIMITS di store.mjs). Dari teks utuh ketiganya bisa terlampaui, jadi dicek sebelum dikirim.
export const LABEL_MAX = 60;
export const SECTIONS_MAX = 60;
export const SECTION_LINES_MAX = 80;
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

/**
 * Lirik tanpa penanda penyanyi, bentuknya sama dengan kompilasi server saat penanda mati (kontrak 4.4). Ini juga isi
 * kotak "Lirik utuh" (kontrak 4.7); kebalikannya `sectionsFromText`.
 */
export const plainLyrics = (sections) =>
  sections.map((section) => [`[${section.label}]`, ...section.lines.map((line) => line.text)].join('\n')).join('\n\n');

// ---------- Lirik utuh: seluruh lirik sebagai satu teks (kontrak 4.7, keputusan Ay no. 45) ----------

const UNTITLED = 'Bagian 1';

/** Teks utuh menjadi `{ label, lines: [teks] }` berurutan. Baris kosong dilewati, spasi di tepi baris dibuang. */
function parseLyricsText(text) {
  const parsed = [];
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (!line) continue;
    // Judul hanya bila seluruh baris berupa satu kurung siku: "Angkat [tangan] ke atas" tetap baris lirik.
    const title = /^\[([^\[\]]+)\]$/.exec(line)?.[1].replace(/\s+/g, ' ').trim();
    if (title) {
      parsed.push({ label: title, lines: [] });
      continue;
    }
    if (!parsed.length) parsed.push({ label: UNTITLED, lines: [] });
    parsed.at(-1).lines.push(line);
  }
  return parsed;
}

const sharedLines = (texts, section) => {
  const old = new Set(section.lines.map((line) => line.text.trim()));
  return texts.filter((text) => old.has(text)).length;
};

/** Baris memakai id dan penyanyi baris lama: yang teksnya sama dulu, lalu sisanya berurutan (baris yang disunting). */
function matchLines(texts, oldLines) {
  const free = [...oldLines];
  const same = texts.map((text) => {
    const at = free.findIndex((line) => line.text.trim() === text);
    return at < 0 ? null : free.splice(at, 1)[0];
  });
  return texts.map((text, i) => ({ ...(same[i] || free.shift() || { singers: null }), text }));
}

/**
 * Bagian dari teks utuh. Yang tidak tertulis di teks (id, penyanyi, suara acuan, scene asal) diambil dari `previous`:
 * bagian dicocokkan lewat judul, lalu lewat isi untuk bagian yang judulnya diganti. `removed`: bagian `previous` yang
 * tidak ada lagi di teks, supaya layar bisa menyebut apa yang hilang sebelum menyimpan.
 */
export function sectionsFromText(text, previous = []) {
  const parsed = parseLyricsText(text);
  const free = new Set(previous);
  // Dari bagian lama yang belum dipakai dan lolos `fits`: yang barisnya paling banyak sama, seri = yang paling atas.
  const take = (lines, fits) => {
    let best = null;
    let most = -1;
    for (const section of free) {
      const shared = sharedLines(lines, section);
      if (shared > most && fits(section, shared)) [best, most] = [section, shared];
    }
    if (best) free.delete(best);
    return best;
  };
  const matched = parsed.map((item) => take(item.lines, (section) => section.label === item.label));
  parsed.forEach((item, i) => {
    // Ganti nama: paling sedikit separuh baris harus sama, supaya lirik baru yang kebetulan memuat satu baris lama
    // ("Oh oh oh") tidak mewarisi penyanyi bagian lain.
    matched[i] ??= take(item.lines, (section, shared) => shared > 0 && shared * 2 >= Math.max(item.lines.length, section.lines.length));
  });
  const sections = parsed.map((item, i) => ({
    ...(matched[i] || { singers: [], voiceAssetId: null, fromSceneId: null }),
    label: item.label,
    lines: matchLines(item.lines, matched[i]?.lines || []),
  }));
  return { sections, removed: previous.filter((section) => free.has(section)) };
}

/**
 * Yang ikut hilang bila bagian ini dihapus dan tidak tertulis di teks utuh. Kosong berarti seluruh isinya ada di teks,
 * jadi menghapusnya dari teks tidak perlu ditahan.
 */
export function sectionExtras(section, bars = {}) {
  return [
    section.singers.length || section.lines.some((line) => line.singers) ? 'penyanyi' : '',
    section.voiceAssetId ? 'suara acuan' : '',
    section.fromSceneId ? 'kaitan dengan scene' : '',
    section.id && bars[section.id] ? 'jumlah bar' : '',
  ].filter(Boolean);
}

/** Kalimat peringatan untuk bagian ber-`sectionExtras` yang hilang dari teks utuh: bagian mana dan apa yang ikut terhapus. */
export function lostNotice(lost, bars = {}) {
  const extras = [...new Set(lost.flatMap((section) => sectionExtras(section, bars)))];
  const labels = lost.map((section) => section.label).join(', ');
  const which = lost.length === 1 ? `Bagian ${labels} tidak ada lagi di teks ini.` : `${lost.length} bagian tidak ada lagi di teks ini: ${labels}.`;
  return `${which} Bila disimpan, ${new Intl.ListFormat('id', { type: 'conjunction' }).format(extras)} bagian itu ikut terhapus.`;
}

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
 * Hal pertama yang belum bisa disimpan server, atau null: baris (teks 1 sampai 300 karakter, satu baris), judul bagian,
 * jumlah baris per bagian, atau jumlah bagian. `si` dan `li` null bila masalahnya bukan di satu bagian atau satu baris.
 * Lirik baru dikirim bila semuanya sah, supaya baris kosong yang baru ditambah tidak ditolak 400 saat diketik.
 */
export function lyricsProblem(sections) {
  if (sections.length > SECTIONS_MAX) return { si: null, li: null, text: `Lirik dengan lebih dari ${SECTIONS_MAX} bagian belum tersimpan.` };
  for (const [si, section] of sections.entries()) {
    if (section.label.length > LABEL_MAX) return { si, li: null, text: `Judul bagian lebih dari ${LABEL_MAX} karakter belum tersimpan.` };
    if (section.lines.length > SECTION_LINES_MAX) return { si, li: null, text: `Bagian dengan lebih dari ${SECTION_LINES_MAX} baris belum tersimpan.` };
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
  // Hitungan kasar dari tautan bagian; tautan ke scene yang sudah dihapus ikut terhitung (layar Waktu yang memeriksanya).
  const linked = lyrics.sections.filter((section) => section.fromSceneId);
  const marked = active ? linked.filter((section) => active.ranges?.[section.fromSceneId]).length : 0;
  const waktu = !active ? 'Menunggu lagu aktif' : linked.length ? `${marked} dari ${linked.length} bagian tersimpan` : 'Belum ada scene dari lirik';
  return { lirik, lagu, waktu, rakit: 'Belum tersedia' };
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

// Sama dengan MUSIC_LIMITS.theme, .tag, dan .tagCount di server/store.mjs.
export const THEME_MAX = 300;
export const TAG_MAX = 40;
export const TAGS_MAX = 20;

/** Teks style yang dikirim ke Topview. Sama persis dengan stylesToSend di server/music-topview.mjs. */
export function styleText(draft) {
  const theme = (draft.theme ?? '').replace(/\s+/g, ' ').trim();
  const tags = draft.tags ?? [];
  return [draft.styles.trim(), theme && `Theme: ${theme}`, tags.length && `Tags: ${tags.join(', ')}`].filter(Boolean).join('\n');
}

/** Tag baru dari ketikan: dipisah koma, dirapikan seperti cleanTags di server/store.mjs. */
export function addTags(tags, typed) {
  const next = [...tags];
  for (const raw of typed.split(',')) {
    const tag = raw.replace(/\s+/g, ' ').trim();
    if (tag && !next.some((item) => item.toLowerCase() === tag.toLowerCase())) next.push(tag);
  }
  return next;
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
