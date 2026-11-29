// Rekomendasi durasi klip video (permintaan Ay 29 Nov 2026: "tidak semua di-generate 30 detik, tergantung scene agar
// pas dan tidak melambat-lambatkan"; kontrak-video.md butir 15). Fungsi murni tanpa impor browser: dipakai editor klip
// dan server/clip-plan.mjs (pratinjau), jadi satu sumber.

// Detik per beat menurut jenis aksi, kecepatan bicara, jeda antar penutur, dan faktor tempo lambat.
export const DURATION_RULES = {
  action: 3, // aksi biasa
  detail: 2, // reaksi, insert, close-up detail
  bigMove: 4, // gerak kamera besar atau reveal
  wordsPerSecond: 2.5, // kecepatan bicara wajar
  speakerGap: 0.5, // jeda antar penutur
  slowFactor: 1.5, // tempo lambat
  fallback: 5, // tanpa bahan apa pun
};

// Pola sebutan aset dan kutipan dialog, sama dengan server/plan.mjs dan audioText di server/clip-plan.mjs.
const MENTION = /@\{(as_[0-9a-f]{12})(?:\/(os_[0-9a-f]{12}))?\}/g;
const QUOTE = /["“]([^"”\n]{1,300})["”]/g;
const DETAIL = /\b(close-?up|insert|detail|reaction|reacts?|glance|nod|reaksi|menoleh sekilas)\b/i;
const BIG_MOVE = /\b(reveal|crane|orbit|arc shot|arcs|dolly|push-?in|pull-?back|tracking|sweep|pan across|whip pan)\b/i;
// Penanda urutan di teks: nomor "1) ... 2) ..." (satu beat per nomor) dan kata sambung "then", "lalu", "kemudian",
// "setelah itu" (satu beat tambahan per kata).
const NUMBERED = /(?:^|\s)\d\)\s/g;
const THEN = /\bthen\b|\blalu\b|\bkemudian\b|\bsetelah itu\b/gi;

const activeSheet = (panel, imageId = panel?.activeImageId) => panel?.images?.find((image) => image.id === imageId)?.storyboard || null;

/** Panel sumber beat: sub lembar (urut frame) bila frame klip lembar storyboard, selain itu panel frame itu sendiri. */
function beatPanels(scene, clip) {
  const frames = { image_to_video: [clip.startFrame], video_edit: [clip.startFrame] }[clip.mode] || [];
  const frame = frames.find(Boolean);
  const panel = frame && scene.panels.find((item) => item.id === frame.panelId);
  if (!panel) return [];
  const sheet = activeSheet(panel, frame.imageId);
  if (!sheet) return [panel];
  const ids = sheet.panelIds?.length ? sheet.panelIds : scene.panels.filter((item) => item.parentId === panel.id).map((item) => item.id);
  return ids.map((id) => scene.panels.find((item) => item.id === id)).filter(Boolean);
}

const words = (text) => (text.trim().match(/\S+/g) || []).length;
const plain = (text) => (text || '').replace(MENTION, 'X');

/** Detik satu beat dari teksnya: detail/reaksi 2, gerak kamera besar/reveal 4, selain itu aksi biasa 3. */
const beatSeconds = (text) => (BIG_MOVE.test(text) ? DURATION_RULES.bigMove : DETAIL.test(text) ? DURATION_RULES.detail : DURATION_RULES.action);

/**
 * Rekomendasi durasi satu klip: `{ seconds, raw, reason, beats, dialogWords }`. `options`: durasi yang ditawarkan model
 * (bilangan bulat, urut naik); hasil dibulatkan ke atas lalu dijepit ke pilihan terkecil yang cukup (atau terbesar).
 * `soundOn`: suara bawaan nyala, jadi dialog dihitung.
 */
export function recommendDuration({ scene, clip, options = [], soundOn = false }) {
  const panels = beatPanels(scene, clip);
  const motion = plain(`${clip.scenePrompt || ''} ${clip.prompt || ''}`);
  const frameBeats = panels.map((panel) => beatSeconds(plain(panel.prompt)));
  const textBeats = Math.max((motion.match(NUMBERED) || []).length, 1) + (motion.match(THEN) || []).length;
  // Beat dari teks hanya menambah bila lebih banyak dari beat frame (sub tunggal = 1 beat).
  const extra = Math.max(0, textBeats - Math.max(frameBeats.length, 1));
  const actionSeconds = frameBeats.reduce((sum, value) => sum + value, 0) + extra * beatSeconds(motion) + (frameBeats.length ? 0 : beatSeconds(motion));
  const quotes = soundOn
    ? [...panels.map((panel) => panel.prompt || ''), clip.scenePrompt || '', clip.prompt || ''].flatMap((text) => [...plain(text).matchAll(QUOTE)].map((match) => match[1]))
    : [];
  const dialogWords = quotes.reduce((sum, quote) => sum + words(quote), 0);
  const dialogSeconds = dialogWords ? dialogWords / DURATION_RULES.wordsPerSecond + Math.max(0, quotes.length - 1) * DURATION_RULES.speakerGap : 0;
  const slow = clip.tempo === 'lambat';
  const raw = Math.max(actionSeconds, dialogSeconds) * (slow ? DURATION_RULES.slowFactor : 1) || DURATION_RULES.fallback;
  const rounded = Math.ceil(raw);
  const seconds = options.length ? options.find((value) => value >= rounded) ?? options[options.length - 1] : rounded;
  const beats = frameBeats.length + extra || 1;
  const sheetBeats = panels.length > 1;
  const reason = [
    sheetBeats ? `${beats} beat dari lembar storyboard` : `${beats} beat aksi`,
    dialogWords ? `dialog ${dialogWords} kata` : null,
    slow ? 'tempo lambat' : null,
  ]
    .filter(Boolean)
    .join(' + ');
  return { seconds, raw: Math.round(raw * 10) / 10, reason, beats, dialogWords };
}

/**
 * Peringatan durasi pilihan Ay dibanding rekomendasi: 'lambat' bila lebih dari 1,5 kali rekomendasi, 'terpotong' bila
 * kurang dari rekomendasi dibagi 1,5; selain itu null.
 */
export function durationWarning(chosen, recommended) {
  if (!Number.isFinite(chosen) || !Number.isFinite(recommended)) return null;
  if (chosen > recommended * 1.5) return 'lambat';
  if (chosen * 1.5 < recommended) return 'terpotong';
  return null;
}

export const DURATION_WARNING_TEXT = {
  lambat: 'akan terasa lambat',
  terpotong: 'aksi atau dialog bisa terpotong',
};
