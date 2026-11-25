// Sebutan @aset di Prompt visual (docs/kontrak-mention-wajah.md bagian 2 dan 3). Tanpa impor browser supaya bisa
// diuji dengan node --test.
//
// Server menyimpan sebutan sebagai token `@{<id aset>}`. Isian menampilkan `@<nama aset>` dan mencatat letak tiap
// sebutan sebagai rentang { start, end, id }; teks `@nama` yang diketik sendiri tetap teks biasa (mockup no. 2).

export const MENTION_PATTERN = /@\{(as_[0-9a-f]{12})\}/g;
const QUERY_MAX = 40;

/** Id aset yang disebut, urut kemunculan pertama, tanpa duplikat (salinan server/plan.mjs parseMentions). */
export function parseMentions(text) {
  return [...new Set([...(text || '').matchAll(MENTION_PATTERN)].map((match) => match[1]))];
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
    const label = `@${asset.name}`;
    mentions.push({ start: text.length, end: text.length + label.length, id: asset.id });
    text += label;
  }
  return { text: text + (stored || '').slice(last), mentions };
}

/** Teks tampilan dan rentang sebutan menjadi prompt tersimpan. */
export function toStored(text, mentions) {
  let out = '';
  let last = 0;
  for (const mention of [...mentions].sort((a, b) => a.start - b.start)) {
    out += `${text.slice(last, mention.start)}@{${mention.id}}`;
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

/** Semua sebutan satu aset di prompt tersimpan menjadi nama biasa (dipakai saat aset dilepas dari panel). */
export const unmention = (stored, assetId, name) => (stored || '').split(`@{${assetId}}`).join(name);
