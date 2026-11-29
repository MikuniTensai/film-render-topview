// Sebutan @aset di Prompt visual (docs/kontrak-mention-wajah.md bagian 2 dan 3). Tanpa impor browser supaya bisa
// diuji dengan node --test.
//
// Server menyimpan sebutan sebagai token `@{<id aset>}`. Isian menampilkan `@<nama aset>` dan mencatat letak tiap
// sebutan sebagai rentang { start, end, id }; teks `@nama` yang diketik sendiri tetap teks biasa (mockup no. 2).
// Skema v8 (docs/kontrak-busana.md bagian 2): `@{<id aset>/<id setelan>}` tampil `@<nama> · <setelan>` dan rentangnya
// membawa `outfitId`.

export const MENTION_PATTERN = /@\{(as_[0-9a-f]{12})(?:\/(os_[0-9a-f]{12}))?\}/g;
const QUERY_MAX = 40;

/** Id aset yang disebut, urut kemunculan pertama, tanpa duplikat (salinan server/plan.mjs parseMentions). */
export function parseMentions(text) {
  return [...new Set([...(text || '').matchAll(MENTION_PATTERN)].map((match) => match[1]))];
}

/** Salinan server/plan.mjs outfitMentions: sebutan dengan setelan khusus, urut kemunculan, termasuk yang berulang. */
export function outfitMentions(text) {
  return [...(text || '').matchAll(MENTION_PATTERN)].filter((match) => match[2]).map((match) => ({ assetId: match[1], outfitId: match[2] }));
}

/**
 * Karakter yang disebut dengan dua setelan berbeda di satu prompt (mockup busana 5ac). Yang dibandingkan setelan yang
 * dipakai: `@Afris` sama dengan `@Afris · Glam hitam` bila Glam hitam setelan utama (aturan Nisa, belum dijawab Ay).
 * `hard`: dua token setelan khusus yang berbeda; server menolak prompt itu (kontrak-busana 2.1), jadi tidak dikirim.
 */
export function outfitConflicts(stored, assets) {
  const seen = new Map(); // id aset -> { worn: Set, explicit: Set }
  for (const match of (stored || '').matchAll(MENTION_PATTERN)) {
    const asset = assets.find((item) => item.id === match[1]);
    if (asset?.kind !== 'character') continue;
    const entry = seen.get(asset.id) || { worn: new Set(), explicit: new Set() };
    entry.worn.add(match[2] || asset.mainOutfitId || null);
    if (match[2]) entry.explicit.add(match[2]);
    seen.set(asset.id, entry);
  }
  const ids = [...seen].filter(([, entry]) => entry.worn.size > 1).map(([id]) => id);
  return { ids, hard: [...seen].some(([, entry]) => entry.explicit.size > 1) };
}

/** Prompt tersimpan menjadi teks tampilan dan rentang sebutan. Token ke aset yang tidak ada dibuang, sama dengan server. */
export function toDisplay(stored, assets) {
  const mentions = [];
  let text = '';
  let last = 0;
  for (const match of (stored || '').matchAll(MENTION_PATTERN)) {
    text += stored.slice(last, match.index);
    last = match.index + match[0].length;
    const asset = assets.find((item) => item.id === match[1]);
    if (!asset) continue;
    // Setelan yang belum ada di daftar klien tetap disimpan sebagai token setelan, supaya tidak diam-diam jadi utama.
    const outfit = match[2] ? (asset.outfits || []).find((item) => item.id === match[2]) : null;
    const label = outfit ? `@${asset.name} · ${outfit.name}` : `@${asset.name}`;
    mentions.push({ start: text.length, end: text.length + label.length, id: asset.id, ...(match[2] ? { outfitId: match[2] } : {}) });
    text += label;
  }
  return { text: text + (stored || '').slice(last), mentions };
}

/** Teks tampilan dan rentang sebutan menjadi prompt tersimpan. */
export function toStored(text, mentions) {
  let out = '';
  let last = 0;
  for (const mention of [...mentions].sort((a, b) => a.start - b.start)) {
    out += `${text.slice(last, mention.start)}@{${mention.id}${mention.outfitId ? `/${mention.outfitId}` : ''}}`;
    last = mention.end;
  }
  return out + text.slice(last);
}

/**
 * Rentang sebutan sesudah teks berubah dari `before` ke `after` (satu suntingan bersambung, seperti tiap event
 * input). Sebutan yang tersentuh suntingan berubah jadi teks biasa; yang di belakangnya digeser.
 */
export function shiftMentions(mentions, before, after) {
  const room = Math.min(before.length, after.length);
  let head = 0;
  while (head < room && before[head] === after[head]) head += 1;
  let tail = 0;
  while (tail < room - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
  const editEnd = before.length - tail;
  const delta = after.length - before.length;
  return mentions.flatMap((mention) => {
    if (mention.end <= head) return [mention];
    if (mention.start >= editEnd) return [{ ...mention, start: mention.start + delta, end: mention.end + delta }];
    return [];
  });
}

const MENTION_HISTORY_MAX = 100;

/**
 * Riwayat sebutan per teks tampilan untuk satu kotak prompt. Undo dan redo textarea mengembalikan teks, bukan
 * sebutannya, jadi `@Vinka` hasil Ctrl+Z akan tersimpan mentah bila hanya memakai shiftMentions (BUG-KSC-5).
 * `next(before, text, inputType)`: sebutan sesudah satu event input; `remember(state)` mencatat keadaan yang tampil.
 */
export function mentionHistory() {
  const seen = new Map(); // teks tampilan -> mentions, yang terbaru di belakang
  const remember = ({ text, mentions }) => {
    seen.delete(text);
    seen.set(text, mentions);
    if (seen.size > MENTION_HISTORY_MAX) seen.delete(seen.keys().next().value);
  };
  const next = (before, text, inputType) =>
    (/^history(Undo|Redo)$/.test(inputType || '') && seen.get(text)) || shiftMentions(before.mentions, before.text, text);
  return { remember, next };
}

/**
 * Kata @ yang sedang diketik di kursor: { start, query } atau null. @ hanya dihitung di awal teks atau sesudah
 * spasi, jadi alamat surel tidak membuka daftar (mockup no. 2).
 */
export function mentionQuery(text, caret, mentions) {
  if (mentions.some((mention) => caret > mention.start && caret <= mention.end)) return null;
  const from = Math.max(0, caret - QUERY_MAX - 1);
  const at = text.lastIndexOf('@', caret - 1);
  if (at < from || at < 0) return null;
  if (at > 0 && !/\s/.test(text[at - 1])) return null;
  if (mentions.some((mention) => at >= mention.start && at < mention.end)) return null;
  const query = text.slice(at + 1, caret);
  if (/[\n\r]/.test(query)) return null;
  return { start: at, query };
}

/** Aset yang cocok dengan saringan, urut kategori dulu lalu urutan proyek. */
export function matchAssets(assets, query, kinds) {
  const needle = query.trim().toLowerCase();
  const found = assets.filter((asset) => !needle || asset.name.toLowerCase().includes(needle));
  return kinds.flatMap(({ kind }) => found.filter((asset) => asset.kind === kind));
}

const norm = (text) => text.toLowerCase().replace(/·/g, ' ').replace(/\s+/g, ' ').trim();
const hasImage = (outfit) => outfit.images.some((image) => image.id === outfit.activeImageId);

/**
 * Pilihan menu @ dua tingkat (mockup busana layar 3): baris aset, dan untuk Karakter dengan lebih dari satu setelan
 * sub-baris per setelan. Mengetik nama setelan ("@glam") langsung menyaring setelan semua karakter. `onlyAsset`: menu
 * ganti setelan di dalam sebutan, berisi karakter itu dan semua setelannya. Setelan tanpa gambar `disabled`.
 * Baris: { key, asset, outfit: null | setelan, disabled }.
 */
export function mentionOptions(assets, query, kinds, onlyAsset = null) {
  const needle = norm(query);
  const rows = [];
  for (const asset of matchAssets(onlyAsset ? [onlyAsset] : assets, '', kinds)) {
    const outfits = asset.kind === 'character' ? asset.outfits || [] : [];
    const own = Boolean(onlyAsset) || !needle || asset.name.toLowerCase().includes(needle);
    const subs = onlyAsset
      ? outfits
      : own
        ? outfits.length > 1 ? outfits : []
        : outfits.filter((outfit) => norm(`${asset.name} ${outfit.name}`).includes(needle) || norm(outfit.name).includes(needle));
    if (own) rows.push({ key: asset.id, asset, outfit: null, disabled: false });
    for (const outfit of subs) rows.push({ key: `${asset.id}/${outfit.id}`, asset, outfit, disabled: !hasImage(outfit) });
  }
  return rows;
}

/** Sebutan yang memuat kursor (bukan di ujungnya), untuk menu ganti setelan; hanya Karakter. */
export function mentionAt(mentions, caret, assets) {
  const hit = mentions.find((mention) => caret > mention.start && caret < mention.end);
  return hit && assets.find((asset) => asset.id === hit.id)?.kind === 'character' ? hit : null;
}

/**
 * `assetIds` panel sesudah prompt berubah, salinan aturan server (kontrak bagian 3, patch `prompt` saja):
 * yang sebutannya hilang dilepas, yang baru disebut ditambah di akhir, yang dipilih tanpa sebutan tetap.
 */
export function syncAssetIds(assetIds, beforePrompt, afterPrompt) {
  const before = new Set(parseMentions(beforePrompt));
  const after = parseMentions(afterPrompt);
  const kept = (assetIds || []).filter((id) => !before.has(id) || after.includes(id));
  return [...kept, ...after.filter((id) => !kept.includes(id))];
}

/** Semua sebutan satu aset, dengan atau tanpa setelan, menjadi nama biasa (dipakai saat aset dilepas dari panel). */
export const unmention = (stored, assetId, name) => (stored || '').replace(MENTION_PATTERN, (token, id) => (id === assetId ? name : token));
