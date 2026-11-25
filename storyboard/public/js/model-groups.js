// Tanpa impor browser supaya bisa diuji dengan node --test.
// Daftar model tetap datang dari capabilities Topview; di sini hanya pola nama keluarga.

// Urutan penting: pola yang lebih khusus dulu (Veo sebelum Gemini, Wan dan Happy Horse sebelum Qwen).
const FAMILIES = [
  ['Seedream', /seedream/],
  ['Seedance', /seedance/],
  ['GPT Image', /gpt.?image/],
  ['Nano Banana', /nano.?banana/],
  ['Midjourney', /midjourney/],
  ['Kling', /kling/],
  ['Grok', /grok/],
  ['Wan', /(^|[^a-z])wan/],
  ['Happy Horse', /happy.?horse/],
  ['Qwen', /qwen/],
  ['MiniMax', /minimax|hailuo/],
  ['Ideogram', /ideogram/],
  ['Imagen', /imagen/],
  ['Hy Image', /hy.?image|hunyuan/],
  ['Kontext', /kontext/],
  ['FLUX', /flux/],
  ['Veo', /veo/],
  ['Gemini', /gemini/],
  ['Vidu', /vidu/],
  ['Topview', /topview/],
];
export const OTHER = 'Lainnya';
export const PINNED = 'Sedang dipakai dan bawaan Topview';

export function modelFamily(item) {
  const text = `${item.model} ${item.displayName || ''}`.toLowerCase();
  return FAMILIES.find(([, pattern]) => pattern.test(text))?.[0] || OTHER;
}

// Angka versi pertama di nama tampilan, cadangannya di id ("Nano Banana Pro" = nano_banana2).
function version(item) {
  const found = (item.displayName || '').match(/\d+(?:\.\d+)*/) || item.model.match(/\d+(?:\.\d+)*/);
  return found ? found[0].split('.').map(Number) : [];
}

function newerFirst(a, b) {
  const va = version(a);
  const vb = version(b);
  for (let i = 0; i < Math.max(va.length, vb.length); i += 1) {
    const diff = (vb[i] ?? -1) - (va[i] ?? -1);
    if (diff) return diff;
  }
  return 0; // sama: urutan Topview dipertahankan (sort stabil)
}

/**
 * Model dikelompokkan per keluarga untuk <optgroup>. Kelompok pertama berisi model `pinned`
 * (sedang dipakai proyek/panel/klip, urut sesuai pinned) lalu model yang `isPreferred`; model itu
 * tidak diulang di keluarganya. Keluarga urut abjad, "Lainnya" terakhir, isinya versi terbaru dulu.
 */
export function groupModels(list, { pinned = [], isPreferred = (item) => item.preferred === true } = {}) {
  const top = [];
  for (const id of pinned) {
    const item = list.find((entry) => entry.model === id);
    if (item && !top.includes(item)) top.push(item);
  }
  for (const item of list) if (isPreferred(item) && !top.includes(item)) top.push(item);

  const families = new Map();
  for (const item of list) {
    if (top.includes(item)) continue;
    const name = modelFamily(item);
    if (!families.has(name)) families.set(name, []);
    families.get(name).push(item);
  }
  const groups = [...families]
    .sort(([a], [b]) => (a === OTHER) - (b === OTHER) || a.localeCompare(b, 'id'))
    .map(([label, items]) => ({ label, items: items.sort(newerFirst) }));
  return top.length ? [{ label: PINNED, items: top }, ...groups] : groups;
}
