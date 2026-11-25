// Beda per kata untuk layar tinjau tulisan Claude (mockup layar 3 dan 9).
// Spasi dan baris baru ikut kata di depannya, jadi teks tampil seperti aslinya.

function words(text) {
  return [...text.trim().matchAll(/(\S+)(\s*)/g)].map((match) => ({ word: match[1], space: match[2] }));
}

/**
 * `before` dan `after`: daftar { word, space, mark }. `mark` di `before` = tidak ada di tulisan baru,
 * di `after` = tambahan. `marked` false bila kurang dari seperempat kata sama: garis di hampir semua
 * kata tidak membantu membaca, jadi layar menulis "Hampir seluruh teks berbeda" saja.
 */
export function wordDiff(beforeText, afterText) {
  const a = words(beforeText);
  const b = words(afterText);
  const n = a.length;
  const m = b.length;
  // Tabel LCS. Isian paling panjang 4000 karakter, jadi paling banyak sekitar 2000 x 2000 sel.
  const table = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] = a[i].word === b[j].word ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const before = [];
  const after = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i].word === b[j].word) {
      before.push({ ...a[i], mark: false });
      after.push({ ...b[j], mark: false });
      i += 1;
      j += 1;
    } else if (j < m && (i === n || table[i][j + 1] >= table[i + 1][j])) {
      after.push({ ...b[j], mark: true });
      j += 1;
    } else {
      before.push({ ...a[i], mark: true });
      i += 1;
    }
  }
  const longest = Math.max(n, m);
  return { before, after, marked: longest > 0 && table[0][0] / longest >= 0.25 };
}
