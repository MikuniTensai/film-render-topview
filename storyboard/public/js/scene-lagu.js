// Waktu scene di lagu dan catatan "lirik berubah" untuk Daftar scene (docs/kontrak-scene-lagu.md bagian 4 dan 5).
// Tanpa impor browser supaya bisa diuji dengan node --test (pola musik.js).
import { estimateTimes, formatSec } from './musik.js';

const lineList = (text) => (text || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean).join('\n');
const sectionText = (section) => section.lines.map((line) => line.text.trim()).filter(Boolean).join('\n');

/** id scene -> bagian bertautnya. Satu scene satu bagian; bagian pertama menang (sama dengan server/scene-lagu.mjs). */
export function linkedSections(scenes, sections) {
  const ids = new Set(scenes.map((scene) => scene.id));
  const out = new Map();
  for (const section of sections) {
    if (ids.has(section.fromSceneId) && !out.has(section.fromSceneId)) out.set(section.fromSceneId, section);
  }
  return out;
}

/**
 * id scene -> `{ startSec, endSec, kind, noTrack, section }`. `kind`: 'ditandai' (rentang tersimpan di lagu aktif),
 * 'perkiraan' (bar diskalakan ke lagu aktif, atau apa adanya bila `noTrack`), atau null (tanpa bagian, tanpa rentang).
 */
export function sceneTimes(scenes, music) {
  const out = new Map();
  if (!music) return out;
  const linked = linkedSections(scenes, music.lyrics.sections);
  const estimates = sectionEstimates(music);
  const track = activeTrack(music);
  for (const scene of scenes) {
    const section = linked.get(scene.id) || null;
    const range = track?.ranges?.[scene.id];
    const estimate = section && estimates.get(section.id);
    if (range) out.set(scene.id, { startSec: range.startMs / 1000, endSec: range.endMs / 1000, kind: 'ditandai', noTrack: false, section });
    else if (estimate) out.set(scene.id, { ...estimate, kind: 'perkiraan', noTrack: !track, section });
    else out.set(scene.id, { startSec: null, endSec: null, kind: null, noTrack: !track, section });
  }
  return out;
}

const activeTrack = (music) => music.tracks.find((item) => item.id === music.activeTrackId) || null;

/** id bagian -> perkiraan `{ startSec, endSec }`, diskalakan ke lagu aktif bila ada. Juga untuk scene yang belum dibuat. */
export function sectionEstimates(music) {
  const out = new Map();
  if (!music?.lyrics.sections.length) return out;
  const estimate = estimateTimes(music);
  const track = activeTrack(music);
  // Bagian terakhir berakhir tepat di akhir lagu aktif (rencana SLQ1 butir 2).
  const scale = track && estimate.totalSec ? track.durationSec / estimate.totalSec : 1;
  for (const row of estimate.rows) out.set(row.id, { startSec: row.startSec * scale, endSec: row.endSec * scale });
  return out;
}

export const formatSpan = (time) => `${formatSec(time.startSec)} - ${formatSec(time.endSec)}`;

/** Teks waktu satu scene untuk Daftar scene dan pemilih scene. */
export function timeText(time) {
  if (!time) return '';
  if (!time.kind) return time.section ? 'tanpa waktu' : 'tanpa bagian lirik';
  return time.kind === 'perkiraan' ? `${formatSpan(time)} · perkiraan` : formatSpan(time);
}

/** Yang membuat tombol "Susun scene dari lirik" muncul: bagian tanpa scene, lirik scene berbeda, urutan berbeda. */
export function pendingArrangement(scenes, sections) {
  const linked = linkedSections(scenes, sections);
  const linkedIds = new Set([...linked.values()].map((section) => section.id));
  const missing = sections.filter((section) => !linkedIds.has(section.id)).length;
  const lyricsChanged = scenes.filter((scene) => linked.has(scene.id) && lineList(scene.lyrics) !== sectionText(linked.get(scene.id))).length;
  const sceneOrder = scenes.filter((scene) => linked.has(scene.id)).map((scene) => linked.get(scene.id).id);
  const sectionOrder = sections.filter((section) => linkedIds.has(section.id)).map((section) => section.id);
  const outOfOrder = sceneOrder.some((id, index) => id !== sectionOrder[index]);
  return { missing, lyricsChanged, outOfOrder, any: Boolean(missing || lyricsChanged || outOfOrder) };
}

/** Kalimat catatan di Daftar scene. */
export function pendingText({ missing, lyricsChanged, outOfOrder }) {
  const parts = [];
  if (missing) parts.push(`${missing} bagian lirik belum punya scene.`);
  if (lyricsChanged) parts.push(`Lirik ${lyricsChanged} scene beda dari bagiannya.`);
  if (outOfOrder) parts.push('Urutan scene beda dari urutan lirik.');
  return parts.join(' ');
}

// ---------- Langkah Waktu: tandai awal bagian di lagu aktif (SL4, docs/kontrak-scene-lagu.md bagian 7) ----------
// Batas bersambung: bagian i berakhir di awal bagian i+1, bagian terakhir di akhir lagu. Semua dalam milidetik.

export const NUDGE_MS = 100; // jarak terkecil antarbatas, juga langkah tombol panah

/** Bagian bertaut scene, urut lirik: yang ditandai di langkah Waktu. */
export function timingUnits(scenes, sections) {
  const linked = linkedSections(scenes, sections);
  const byId = new Map(scenes.map((scene) => [scene.id, scene]));
  return sections
    .filter((section) => linked.get(section.fromSceneId) === section)
    .map((section) => ({ section, scene: byId.get(section.fromSceneId) }));
}

/** Awal tiap bagian dari rentang tersimpan lagu aktif, null bila belum ditandai. */
export const startsFromRanges = (units, ranges = {}) => units.map(({ scene }) => ranges[scene.id]?.startMs ?? null);

/** Bagian berikutnya yang diketuk: yang pertama belum ditandai, atau panjang daftar bila semua sudah. */
export const nextTap = (starts) => {
  const at = starts.indexOf(null);
  return at < 0 ? starts.length : at;
};

/**
 * Satu ketukan di posisi `ms` menandai awal bagian `index`. Ditolak (`error`) bila tidak sesudah awal bagian
 * sebelumnya atau melewati akhir lagu; bagian sesudahnya yang jadi lebih awal dari ketukan ini dikosongkan supaya
 * urutan tetap naik.
 */
export function tap(starts, index, ms, durationMs) {
  if (index >= starts.length) return { starts, error: 'Semua bagian sudah ditandai.' };
  const time = Math.round(ms);
  const before = starts.slice(0, index).filter((value) => value !== null).at(-1);
  if (before !== undefined && time < before + NUDGE_MS) return { starts, error: 'Ketukan ini tidak sesudah awal bagian sebelumnya.' };
  if (time > durationMs - NUDGE_MS) return { starts, error: 'Ketukan ini di ujung lagu.' };
  const next = starts.map((value, i) => (i === index ? time : i > index && value !== null && value < time + NUDGE_MS ? null : value));
  return { starts: next, error: null };
}

/** Batas geser satu awal bagian: di antara awal bagian sebelum dan sesudahnya yang sudah ditandai. */
export function startLimits(starts, index, durationMs) {
  const before = starts.slice(0, index).filter((value) => value !== null).at(-1);
  const after = starts.slice(index + 1).find((value) => value !== null);
  return { min: before === undefined ? 0 : before + NUDGE_MS, max: (after ?? durationMs) - NUDGE_MS };
}

/** Geser awal bagian `index` ke `ms`, dijepit ke batasnya. */
export function moveStart(starts, index, ms, durationMs) {
  const { min, max } = startLimits(starts, index, durationMs);
  return starts.map((value, i) => (i === index ? Math.min(max, Math.max(min, Math.round(ms))) : value));
}

/**
 * Rentang yang dikirim ke PUT .../ranges untuk semua bagian: bersambung sampai awal bagian berikutnya yang ditandai,
 * bagian terakhir sampai akhir lagu. Bagian yang belum ditandai, atau yang bagian sesudahnya belum ditandai, null
 * (rentang lamanya dihapus, karena layar menampilkannya belum lengkap).
 */
export function rangesFromStarts(units, starts, durationMs) {
  return Object.fromEntries(
    units.map(({ scene }, i) => {
      const startMs = starts[i];
      const endMs = i === units.length - 1 ? durationMs : starts[i + 1];
      return [scene.id, startMs === null || endMs === null || endMs === undefined ? null : { startMs, endMs }];
    }),
  );
}

/** Jumlah perubahan yang akan diterapkan, mengikuti centang "Samakan lirik" (`keepLyrics`) dan hapus. */
export function arrangeChangeCount(rows, keepLyrics, deletes) {
  const counted = rows.filter((row) => {
    if (row.action === 'create' || row.action === 'move') return true;
    if (row.action !== 'update') return false;
    return Boolean(row.moved || row.titleChange || (row.lyricsChange && !keepLyrics.has(row.sceneId)));
  }).length;
  return counted + deletes.size;
}
