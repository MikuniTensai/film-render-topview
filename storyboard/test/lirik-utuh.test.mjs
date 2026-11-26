// Lirik utuh di langkah Lirik (public/js/musik.js, kontrak-musik.md bagian 4.7): teks dari bagian (plainLyrics) dan
// bagian dari teks dengan id, penyanyi, suara acuan, dan scene asal dari lirik sebelumnya (sectionsFromText). Tanpa browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LABEL_MAX, SECTIONS_MAX, SECTION_LINES_MAX, lostNotice, lyricsProblem, plainLyrics, sectionExtras, sectionsFromText } from '../public/js/musik.js';

const line = (id, text, singers = null) => ({ id, text, singers });
const lirik = () => [
  { id: 'ls_i', label: 'Intro', singers: ['semua'], voiceAssetId: null, fromSceneId: 'sc_1', lines: [line('ll_i1', 'B! P! A! (hey!)'), line('ll_i2', "Level up, let's go!", ['as_e'])] },
  {
    id: 'ls_v',
    label: 'Verse 1',
    singers: ['as_b'],
    voiceAssetId: 'as_b',
    fromSceneId: 'sc_2',
    lines: [line('ll_v1', 'Pagi datang, ikat sepatu'), line('ll_v2', 'Angka kemarin sudah berlalu'), line('ll_v3', 'Hari ini kita mulai baru', ['as_d'])],
  },
  { id: 'ls_c', label: 'Chorus', singers: [], voiceAssetId: null, fromSceneId: null, lines: [line('ll_c1', 'Great to grow, great to grow'), line('ll_c2', 'Tumbuh bareng, jangan slow')] },
];
const TEXT = [
  '[Intro]',
  'B! P! A! (hey!)',
  "Level up, let's go!",
  '',
  '[Verse 1]',
  'Pagi datang, ikat sepatu',
  'Angka kemarin sudah berlalu',
  'Hari ini kita mulai baru',
  '',
  '[Chorus]',
  'Great to grow, great to grow',
  'Tumbuh bareng, jangan slow',
].join('\n');
const from = (text, previous = lirik()) => sectionsFromText(text, previous);
const labels = (sections) => sections.map((section) => section.label);

test('bolak-balik tanpa perubahan: struktur sama persis, tidak ada yang hilang', () => {
  assert.equal(plainLyrics(lirik()), TEXT);
  assert.deepEqual(from(TEXT), { sections: lirik(), removed: [] });
  // Dua putaran tetap sama.
  assert.equal(plainLyrics(from(plainLyrics(from(TEXT).sections)).sections), TEXT);
});

test('bolak-balik lirik Great To Grow: 12 bagian, 67 baris', () => {
  const text = fs.readFileSync(new URL('./fixtures/lirik-gtg.txt', import.meta.url), 'utf8');
  const { sections } = sectionsFromText(text);
  assert.equal(sections.length, 12);
  assert.equal(sections.reduce((sum, section) => sum + section.lines.length, 0), 67);
  const saved = sections.map((section, si) => ({
    ...section,
    id: `ls_${si}`,
    singers: si % 2 ? ['as_a'] : ['semua'],
    fromSceneId: `sc_${si}`,
    lines: section.lines.map((item, li) => ({ ...item, id: `ll_${si}_${li}`, singers: li === 1 ? ['as_b'] : null })),
  }));
  assert.equal(plainLyrics(saved), text.trim());
  assert.deepEqual(sectionsFromText(plainLyrics(saved), saved), { sections: saved, removed: [] });
});

test('sunting satu baris: id dan penyanyi baris itu tetap', () => {
  const { sections, removed } = from(TEXT.replace('Hari ini kita mulai baru', 'Hari ini kita mulai lagi'));
  assert.deepEqual(sections[1].lines[2], line('ll_v3', 'Hari ini kita mulai lagi', ['as_d']));
  assert.deepEqual([sections[0], sections[2], ...sections[1].lines.slice(0, 2)], [lirik()[0], lirik()[2], ...lirik()[1].lines.slice(0, 2)]);
  assert.deepEqual(removed, []);
});

test('sisip baris: baris baru tanpa id dan ikut penyanyi bagian, baris lain tetap', () => {
  const { sections } = from(TEXT.replace('Angka kemarin', 'Baris sisipan\nAngka kemarin'));
  assert.deepEqual(sections[1].lines, [lirik()[1].lines[0], { singers: null, text: 'Baris sisipan' }, ...lirik()[1].lines.slice(1)]);
  assert.deepEqual({ ...sections[1], lines: [] }, { ...lirik()[1], lines: [] });
});

test('hapus baris: baris lain memakai id dan penyanyinya sendiri', () => {
  const { sections, removed } = from(TEXT.replace('Angka kemarin sudah berlalu\n', ''));
  assert.deepEqual(sections[1].lines, [lirik()[1].lines[0], lirik()[1].lines[2]]);
  assert.deepEqual(removed, []);
});

test('pecah dan gabung baris: baris pertama memakai id lama', () => {
  const pecah = from(TEXT.replace('Pagi datang, ikat sepatu', 'Pagi datang,\nikat sepatu')).sections[1].lines;
  assert.deepEqual(pecah.slice(0, 2), [line('ll_v1', 'Pagi datang,'), { singers: null, text: 'ikat sepatu' }]);
  const gabung = from(TEXT.replace('ikat sepatu\nAngka', 'ikat sepatu, Angka')).sections[1].lines;
  assert.deepEqual(gabung, [line('ll_v1', 'Pagi datang, ikat sepatu, Angka kemarin sudah berlalu'), lirik()[1].lines[2]]);
});

test('tambah bagian: bagian baru tanpa id dan tanpa penyanyi', () => {
  const { sections, removed } = from(`${TEXT}\n\n[Outro]\nSampai jumpa`);
  assert.deepEqual(sections.slice(0, 3), lirik());
  assert.deepEqual(sections[3], { singers: [], voiceAssetId: null, fromSceneId: null, label: 'Outro', lines: [{ singers: null, text: 'Sampai jumpa' }] });
  assert.deepEqual(removed, []);
});

test('hapus bagian: sisanya tetap dan yang hilang disebut di removed', () => {
  const [intro, , chorus] = TEXT.split('\n\n');
  const { sections, removed } = from(`${intro}\n\n${chorus}`);
  assert.deepEqual(sections, [lirik()[0], lirik()[2]]);
  assert.deepEqual(removed, [lirik()[1]]);
});

test('ganti nama bagian: id, penyanyi, suara acuan, scene asal, dan baris tetap', () => {
  const { sections, removed } = from(TEXT.replace('[Verse 1]', '[Bait Pertama]'));
  assert.deepEqual(sections[1], { ...lirik()[1], label: 'Bait Pertama' });
  assert.deepEqual(removed, []);
  // Ganti nama sekaligus menyunting satu dari tiga baris masih dikenali.
  const sunting = from(TEXT.replace('[Verse 1]', '[Bait]').replace('Angka kemarin sudah berlalu', 'Angka lama sudah lewat'));
  assert.equal(sunting.sections[1].id, 'ls_v');
  assert.deepEqual(sunting.sections[1].lines[1], line('ll_v2', 'Angka lama sudah lewat'));
});

test('tukar urutan bagian: id dan penyanyi ikut judulnya', () => {
  const [intro, verse, chorus] = TEXT.split('\n\n');
  const { sections, removed } = from([chorus, intro, verse].join('\n\n'));
  assert.deepEqual(sections, [lirik()[2], lirik()[0], lirik()[1]]);
  assert.deepEqual(removed, []);
});

test('judul kembar: menurut urutan, dan yang barisnya cocok bila salah satu dihapus', () => {
  const kembar = [
    { id: 'ls_1', label: 'Chorus', singers: ['semua'], voiceAssetId: null, fromSceneId: null, lines: [line('ll_1', 'Great to grow'), line('ll_2', 'Level up')] },
    { id: 'ls_2', label: 'Verse', singers: [], voiceAssetId: null, fromSceneId: null, lines: [line('ll_3', 'Pagi datang')] },
    { id: 'ls_3', label: 'Chorus', singers: ['as_a'], voiceAssetId: null, fromSceneId: null, lines: [line('ll_4', 'Great to grow'), line('ll_5', 'Level up'), line('ll_6', 'Kita go')] },
  ];
  assert.deepEqual(sectionsFromText(plainLyrics(kembar), kembar), { sections: kembar, removed: [] });
  // Baris kedua Chorus disunting sama: tetap pertama dengan pertama.
  const sama = [kembar[0], kembar[1], { ...kembar[2], lines: kembar[2].lines.slice(0, 2) }];
  assert.deepEqual(sectionsFromText(plainLyrics(sama), sama).sections.map((section) => section.id), ['ls_1', 'ls_2', 'ls_3']);
  // Chorus pertama dihapus: yang tersisa adalah Chorus tiga baris, bukan Chorus pertama.
  const sisa = sectionsFromText('[Verse]\nPagi datang\n\n[Chorus]\nGreat to grow\nLevel up\nKita go', kembar);
  assert.deepEqual(sisa.sections, [kembar[1], kembar[2]]);
  assert.deepEqual(sisa.removed, [kembar[0]]);
});

test('teks tanpa judul bagian: satu bagian "Bagian 1"; judul pertama yang dihapus dianggap ganti nama', () => {
  assert.deepEqual(sectionsFromText('Satu\nDua\n\nTiga').sections, [
    { singers: [], voiceAssetId: null, fromSceneId: null, label: 'Bagian 1', lines: ['Satu', 'Dua', 'Tiga'].map((text) => ({ singers: null, text })) },
  ]);
  const { sections, removed } = from(TEXT.replace('[Intro]\n', ''));
  assert.deepEqual(sections[0], { ...lirik()[0], label: 'Bagian 1' });
  assert.deepEqual(removed, []);
});

test('teks kosong: tidak ada bagian, semua bagian lama masuk removed', () => {
  assert.deepEqual(from(''), { sections: [], removed: lirik() });
  assert.deepEqual(from(' \n\t\r\n'), { sections: [], removed: lirik() });
  assert.deepEqual(sectionsFromText(''), { sections: [], removed: [] });
});

test('kurung siku: judul hanya bila seluruh baris satu kurung siku', () => {
  const { sections } = sectionsFromText('[Verse 1]\nAngkat [tangan] ke atas\n[hey] ayo\n[a] [b]\n[ ]\n[]\n  [  Pre   Chorus  ]  \nLanjut');
  assert.deepEqual(labels(sections), ['Verse 1', 'Pre Chorus']);
  assert.deepEqual(sections[0].lines.map((item) => item.text), ['Angkat [tangan] ke atas', '[hey] ayo', '[a] [b]', '[ ]', '[]']);
  assert.deepEqual(sections[1].lines.map((item) => item.text), ['Lanjut']);
});

test('CRLF, spasi di ujung, tab, dan baris kosong beruntun tidak mengubah struktur', () => {
  const kotor = `\r\n\r\n${TEXT.replaceAll('\n', '  \r\n').replace('[Verse 1]', '\r\n\r\n\t[Verse 1]\t')}\r\n\r\n\r\n`;
  assert.deepEqual(from(kotor), { sections: lirik(), removed: [] });
  assert.deepEqual(from(TEXT.replaceAll('\n', '\r')).sections, lirik());
});

test('tempel lirik yang sama sekali baru: semua bagian lama hilang, bagian baru tanpa penyanyi', () => {
  const { sections, removed } = from('[Bait 1]\nLangit biru di atas kota\nKita jalan pelan saja\n\n[Reff]\nOh oh oh\nGreat to grow, great to grow\nSatu lagi\nDua lagi');
  assert.deepEqual(removed, lirik());
  assert.deepEqual(labels(sections), ['Bait 1', 'Reff']);
  // Satu dari empat baris Reff kebetulan sama dengan Chorus lama: bukan ganti nama, jadi tidak mewarisi apa pun.
  for (const section of sections) {
    assert.deepEqual({ ...section, lines: [] }, { singers: [], voiceAssetId: null, fromSceneId: null, label: section.label, lines: [] });
    assert.ok(section.lines.every((item) => item.id === undefined && item.singers === null));
  }
});

test('lirik baru dengan judul yang sama: bagian tetap, baris mewarisi id dan penyanyi menurut urutan', () => {
  const { sections, removed } = from('[Intro]\nSatu\n\n[Verse 1]\nDua\nTiga\nEmpat\nLima\n\n[Chorus]\nEnam');
  assert.deepEqual(removed, []);
  assert.deepEqual(sections[0].lines, [line('ll_i1', 'Satu')]);
  assert.deepEqual(sections[1].lines, [line('ll_v1', 'Dua'), line('ll_v2', 'Tiga'), line('ll_v3', 'Empat', ['as_d']), { singers: null, text: 'Lima' }]);
  assert.deepEqual({ ...sections[1], lines: [] }, { ...lirik()[1], lines: [] });
});

test('judul yang rusak sementara lalu diperbaiki, dicocokkan ke lirik yang sama: kembali persis', () => {
  const rusak = from(TEXT.replace('[Verse 1]', '[Verse 1'));
  assert.deepEqual(labels(rusak.sections), ['Intro', 'Chorus']);
  assert.deepEqual(rusak.removed, [lirik()[1]]);
  assert.equal(rusak.sections[0].lines.length, 6);
  // Layar menahan keadaan di atas dan tetap mencocokkan ke lirik sebelum rusak.
  assert.deepEqual(from(TEXT), { sections: lirik(), removed: [] });
});

test('sectionExtras: yang tidak tertulis di teks utuh', () => {
  const [intro, verse, chorus] = lirik();
  assert.deepEqual(sectionExtras(intro), ['penyanyi', 'kaitan dengan scene']);
  assert.deepEqual(sectionExtras(verse, { ls_v: 12 }), ['penyanyi', 'suara acuan', 'kaitan dengan scene', 'jumlah bar']);
  assert.deepEqual(sectionExtras(chorus, { ls_v: 12 }), []);
  assert.deepEqual(sectionExtras({ ...chorus, lines: [line('ll_c1', 'x', ['as_a'])] }), ['penyanyi']);
  assert.deepEqual(sectionExtras(sectionsFromText('[Baru]\nx').sections[0], { undefined: 4 }), []);
});

test('lostNotice menyebut bagian yang hilang dan apa yang ikut terhapus', () => {
  const [intro, verse, chorus] = lirik();
  assert.equal(
    lostNotice([verse], { ls_v: 12 }),
    'Bagian Verse 1 tidak ada lagi di teks ini. Bila disimpan, penyanyi, suara acuan, kaitan dengan scene, dan jumlah bar bagian itu ikut terhapus.',
  );
  assert.equal(
    lostNotice([intro, verse]),
    '2 bagian tidak ada lagi di teks ini: Intro, Verse 1. Bila disimpan, penyanyi, kaitan dengan scene, dan suara acuan bagian itu ikut terhapus.',
  );
  assert.equal(lostNotice([{ ...chorus, singers: ['semua'] }]), 'Bagian Chorus tidak ada lagi di teks ini. Bila disimpan, penyanyi bagian itu ikut terhapus.');
});

test('lyricsProblem menahan judul, jumlah baris, dan jumlah bagian yang melebihi batas server', () => {
  const batas = (text) => lyricsProblem(sectionsFromText(text).sections);
  assert.equal(batas(`[${'j'.repeat(LABEL_MAX)}]\nok`), null);
  assert.deepEqual(batas(`[A]\nok\n[${'j'.repeat(LABEL_MAX + 1)}]\nok`), { si: 1, li: null, text: 'Judul bagian lebih dari 60 karakter belum tersimpan.' });
  assert.equal(batas(`[A]\n${'baris\n'.repeat(SECTION_LINES_MAX)}`), null);
  assert.deepEqual(batas(`[A]\n${'baris\n'.repeat(SECTION_LINES_MAX + 1)}`), { si: 0, li: null, text: 'Bagian dengan lebih dari 80 baris belum tersimpan.' });
  const banyak = (n) => Array.from({ length: n }, (_, i) => `[B${i}]`).join('\n');
  assert.equal(batas(banyak(SECTIONS_MAX)), null);
  assert.deepEqual(batas(banyak(SECTIONS_MAX + 1)), { si: null, li: null, text: 'Lirik dengan lebih dari 60 bagian belum tersimpan.' });
  assert.deepEqual(batas(`[A]\nok\n${'x'.repeat(301)}`), { si: 0, li: 1, text: 'Baris lebih dari 300 karakter belum tersimpan.' });
});

test('teks berbahaya tetap teks biasa di judul dan baris', () => {
  const xss = '<img src=x onerror=alert(1)>';
  const { sections } = sectionsFromText(`[${xss}]\n${xss}`);
  assert.deepEqual([sections[0].label, sections[0].lines[0].text], [xss, xss]);
  assert.equal(plainLyrics(sections), `[${xss}]\n${xss}`);
});
