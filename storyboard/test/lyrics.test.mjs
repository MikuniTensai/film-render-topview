// MU3, bagian murni: draf lirik dari scene, kompilasi lirik terkirim, sidik lirik, batas model dari konfigurasi
// Topview asli (fixture S0), dan kecocokan audio acuan. Tanpa server dan tanpa jaringan.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { audioFit, compileLyrics, deriveRange, lyricsFingerprint, sectionSpans, sectionsFromScenes, untimedLabels } from '../server/lyrics.mjs';
import { normalizeMusicConfig } from '../server/topview.mjs';
import { greatToGrowV6 } from './fixtures/proyek-gtg.mjs';

const read = (name) => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const project = greatToGrowV6('pr_000000000000');
const config = JSON.parse(read('topview/music-config.json')).result;
const { models } = normalizeMusicConfig(config);
const model = (name) => models.find((item) => item.submitModel === name);

test('draf dari 12 scene Great To Grow: 12 bagian urut scene, baris per baris, penyanyi kosong, scene tidak berubah', () => {
  const before = JSON.stringify(project.scenes);
  const sections = sectionsFromScenes(project.scenes);
  assert.deepEqual(
    sections.map((section) => section.label),
    ['Intro', 'Verse 1', 'Pre-Chorus', 'Chorus', 'Post-Chorus', 'Verse 2', 'Pre-Chorus 2', 'Chorus 2', 'Bridge', 'Dance Break', 'Final Chorus', 'Outro'],
  );
  assert.deepEqual(sections.map((section) => section.fromSceneId), project.scenes.map((scene) => scene.id));
  assert.ok(sections.every((section) => section.singers.length === 0 && section.voiceAssetId === null && !('id' in section)));
  assert.deepEqual(sections[0].lines, [
    { text: 'B! P! A! (hey!)', singers: null },
    { text: 'B! P! A! (hey!)', singers: null },
    { text: 'Great to grow, great to grow', singers: null },
    { text: "Level up, let's go!", singers: null },
  ]);
  assert.equal(JSON.stringify(project.scenes), before);
});

test('draf dari scene: scene tanpa lirik dilewati, baris kosong dan spasi tepi dibuang, kurung siku di judul dibuang', () => {
  const sections = sectionsFromScenes([
    { id: 'sc_1', title: 'Tanpa lirik', lyrics: '  \n ' },
    { id: 'sc_2', title: '[Reff] akhir', lyrics: '  satu \r\n\r\n dua\n' },
  ]);
  assert.deepEqual(sections, [{ label: 'Reff  akhir', singers: [], voiceAssetId: null, fromSceneId: 'sc_2', lines: [{ text: 'satu', singers: null }, { text: 'dua', singers: null }] }]);
});

test('kompilasi tanpa penanda penyanyi: sama persis dengan snapshot 12 bagian, di bawah batas kedua model', () => {
  const text = compileLyrics(sectionsFromScenes(project.scenes), project.assets, { singerMarkers: false });
  assert.equal(`${text}\n`, read('lirik-gtg.txt'));
  assert.equal(text.length, 1838);
  assert.ok(text.length < model('Minimax Music 2.6').limits.lyrics && text.length < model('Topview Music').limits.lyrics);
});

test('kompilasi dengan penanda penyanyi: deskripsi suara di penanda bagian, nama karakter tidak pernah ditulis', () => {
  const [afris, vinka, lila] = project.assets.map((asset) => structuredClone(asset));
  afris.voice = { description: 'suara perempuan hangat, alto', audio: null, consent: null };
  vinka.voice = { description: 'sopran terang [lead]\n', audio: null, consent: null };
  const assets = [afris, vinka, lila];
  const sections = [
    { label: 'Verse 1', singers: [afris.id], voiceAssetId: null, lines: [{ text: 'Pagi datang', singers: null }, { text: 'Angka kemarin', singers: [vinka.id] }] },
    { label: 'Chorus', singers: [afris.id, vinka.id, lila.id], voiceAssetId: null, lines: [{ text: 'Great to grow', singers: null }] },
    { label: 'Bridge', singers: ['semua'], voiceAssetId: vinka.id, lines: [{ text: 'Kalau hari terasa berat', singers: null }] },
    { label: 'Rap', singers: [lila.id], voiceAssetId: null, lines: [{ text: 'Hero itu bukan soal jubah', singers: null }] },
    { label: 'Dance Break', singers: ['semua'], voiceAssetId: null, lines: [] },
  ];
  assert.equal(
    compileLyrics(sections, assets, { singerMarkers: true }),
    [
      // Baris yang penyanyinya beda dari bagiannya mendapat penanda sendiri (C4).
      '[Verse 1: suara perempuan hangat, alto]\nPagi datang\n[sopran terang  lead]\nAngka kemarin',
      '[Chorus: suara perempuan hangat, alto; sopran terang  lead]\nGreat to grow',
      // Bagian "semua" menyebut bahwa semua bernyanyi bersama, di depan suara acuan bagian (C5).
      '[Bridge: semua bernyanyi bersama; sopran terang  lead]\nKalau hari terasa berat',
      '[Rap]\nHero itu bukan soal jubah',
      '[Dance Break: semua bernyanyi bersama]',
    ].join('\n\n'),
  );
  const plain = compileLyrics(sections, assets, { singerMarkers: false });
  assert.equal(plain.split('\n\n')[0], '[Verse 1]\nPagi datang\nAngka kemarin');
  for (const text of [plain, compileLyrics(sections, assets, { singerMarkers: true })]) {
    assert.ok(!/Afris|Vinka|lila/.test(text));
  }
  // Aset yang bukan lagi Karakter dilewati.
  afris.kind = 'prop';
  assert.equal(compileLyrics(sections.slice(0, 1), assets, { singerMarkers: true }).split('\n')[0], '[Verse 1]');
});

test('sidik lirik: berubah bila label atau teks berubah, tetap bila hanya penyanyi berubah, null bila kosong', () => {
  const sections = [{ label: 'Intro', singers: [], voiceAssetId: null, lines: [{ text: 'satu', singers: null }] }];
  const sha = lyricsFingerprint(sections);
  assert.match(sha, /^[0-9a-f]{64}$/);
  assert.equal(lyricsFingerprint([{ ...sections[0], singers: ['as_1'], voiceAssetId: 'as_1', lines: [{ text: 'satu', singers: ['semua'] }] }]), sha);
  assert.notEqual(lyricsFingerprint([{ ...sections[0], label: 'Intro 2' }]), sha);
  assert.notEqual(lyricsFingerprint([{ ...sections[0], lines: [{ text: 'dua', singers: null }] }]), sha);
  assert.equal(lyricsFingerprint([]), null);
});

test('konfigurasi musik asli: batas lirik, style, dan audio acuan per model dibaca dari raw, bukan ditulis tetap', () => {
  assert.deepEqual(models.map((item) => [item.submitModel, item.limits.lyrics, item.limits.styles]), [['Topview Music', 5000, 1000], ['Minimax Music 2.6', 3500, 2000]]);
  assert.deepEqual(model('Minimax Music 2.6').limits.audio, { extensions: ['mp3', 'wav'], minDurationSec: 6, maxDurationSec: 500, maxBytes: 10485760, maxCount: 1 });
  assert.deepEqual(model('Topview Music').requiredSubmitFields, ['taskType', 'model']);
  assert.equal(model('Topview Music').styleTags.length, 10);
  // Tanpa includeRawConfig Topview tidak mengirim `raw`: batas menjadi null, tidak ditebak.
  const bare = normalizeMusicConfig({ models: config.models.map(({ raw, ...item }) => item) });
  assert.deepEqual(bare.models[0].limits, { lyrics: null, styles: null, audio: null });
  assert.throws(() => normalizeMusicConfig({}), /tidak terbaca/);
});

test('kecocokan audio acuan dengan batas model: format, durasi, dan ukuran', () => {
  const audio = (file, durationSec, bytes = 1000) => ({ file, durationSec, bytes });
  assert.deepEqual(audioFit(audio('mr_a.mp3', 30), model('Minimax Music 2.6')), []);
  assert.deepEqual(audioFit(audio('mr_a.mp3', 30), model('Topview Music')), []);
  assert.match(audioFit(audio('mr_a.m4a', 30), model('Minimax Music 2.6'))[0], /Format \.m4a tidak diterima Minimax Music 2\.6 \(yang diterima: mp3, wav\)/);
  assert.deepEqual(audioFit(audio('mr_a.m4a', 30), model('Topview Music')), []);
  assert.match(audioFit(audio('mr_a.wav', 10), model('Topview Music'))[0], /Terlalu pendek untuk Topview Music: 10 detik, paling sedikit 20 detik/);
  assert.match(audioFit(audio('mr_a.wav', 121), model('Topview Music'))[0], /Terlalu panjang untuk Topview Music/);
  assert.match(audioFit(audio('mr_a.wav', 30, 10485761), model('Topview Music'))[0], /Terlalu besar untuk Topview Music/);
  assert.equal(audioFit(audio('mr_a.wav', 3, 10485761), model('Minimax Music 2.6')).length, 2);
  assert.match(audioFit(audio('mr_a.wav', 30), { displayName: 'Model X', limits: { audio: null } })[0], /Model X tidak menyebut batas audio acuan/);
});

// ---------- MU6: waktu bagian dan lirik turunan ----------

const line = (id, singers = null) => ({ id, text: `baris ${id}`, singers });
const SECTIONS = [
  { id: 'ls_a', label: 'Intro', singers: ['as_1'], lines: [line('a1'), line('a2')] },
  { id: 'ls_b', label: 'Verse', singers: ['semua'], lines: [line('b1', ['as_2']), line('b2')] },
  { id: 'ls_c', label: 'Chorus', singers: ['as_1', 'as_2'], lines: [line('c1'), line('c2'), line('c3')] },
];
const CHARACTERS = ['as_1', 'as_2', 'as_3'];
const spans = (times, duration = 9000) => sectionSpans(SECTIONS, times, duration);

test('rentang bagian: selesai = mulai bagian berikut atau akhir lagu; bagian tanpa waktu tidak ditebak', () => {
  assert.deepEqual(spans({ ls_a: 0, ls_b: 3000, ls_c: 6000 }).map(({ startMs, endMs }) => [startMs, endMs]), [[0, 3000], [3000, 6000], [6000, 9000]]);
  const gap = spans({ ls_a: 0, ls_c: 6000 });
  assert.deepEqual(gap.map(({ startMs, endMs }) => [startMs, endMs]), [[0, null], [null, null], [6000, 9000]]);
  assert.deepEqual(untimedLabels(gap), ['Intro', 'Verse']);
  assert.deepEqual(untimedLabels(spans({})), ['Intro', 'Verse', 'Chorus']);
});

test('bagian dari scene memakai rentang scene itu, bagian lain tetap dari waktu bagian (Ay no. 35)', () => {
  const fromScenes = SECTIONS.map((section, index) => (index < 2 ? { ...section, fromSceneId: `sc_${index}` } : section));
  const ranges = { sc_0: { startMs: 500, endMs: 2500 }, sc_1: { startMs: 2500, endMs: 7000 } };
  // Chorus tanpa scene asal: mulai dari waktunya sendiri; Intro tanpa rentang scene memakai waktu bagian bila ada.
  const result = sectionSpans(fromScenes, { ls_c: 7000 }, 9000, ranges).map(({ startMs, endMs }) => [startMs, endMs]);
  assert.deepEqual(result, [[500, 2500], [2500, 7000], [7000, 9000]]);
  const noRange = sectionSpans(fromScenes, { ls_a: 0 }, 9000, { sc_1: ranges.sc_1 }).map(({ startMs, endMs }) => [startMs, endMs]);
  assert.deepEqual(noRange, [[0, 2500], [2500, 7000], [null, null]]);
  // Waktu bagian sesudah bagian berikutnya (rentang scene lebih awal) tidak menghasilkan rentang terbalik.
  assert.deepEqual(sectionSpans(fromScenes, { ls_c: 8000 }, 9000, ranges)[2].endMs, 9000);
  assert.equal(sectionSpans([SECTIONS[2], { ...SECTIONS[0], fromSceneId: 'sc_0' }], { ls_c: 3000 }, 9000, ranges)[0].endMs, null);
});

test('lirik turunan rentang penuh: semua baris bagian di dalamnya, tanpa bagian sebagian, "semua" diurai ke Karakter', () => {
  const all = deriveRange(spans({ ls_a: 0, ls_b: 3000, ls_c: 6000 }), { startMs: 0, endMs: 6000 }, CHARACTERS);
  assert.deepEqual(all.lines.map((item) => item.id), ['a1', 'a2', 'b1', 'b2']);
  assert.deepEqual(all.partialSections, []);
  assert.deepEqual(all.singers, ['as_1', 'as_2', 'as_3']);
  assert.deepEqual(all.lines[0], { sectionId: 'ls_a', id: 'a1', text: 'baris a1', singers: ['as_1'], startMs: 0, endMs: 1500, estimated: true });
  assert.deepEqual(all.lines[2].singers, ['as_2'], 'penyanyi baris mengganti penyanyi bagian');
  assert.deepEqual(all.lines[3].singers, ['semua']);
});

test('lirik turunan rentang sebagian: bagian terpotong ditandai, baris dibagi rata sebagai perkiraan', () => {
  const part = deriveRange(spans({ ls_a: 0, ls_b: 3000, ls_c: 6000 }), { startMs: 1000, endMs: 4500 }, CHARACTERS);
  assert.deepEqual(part.lines.map((item) => [item.id, item.startMs, item.endMs]), [['a1', 0, 1500], ['a2', 1500, 3000], ['b1', 3000, 4500]]);
  assert.deepEqual(part.partialSections, [
    { sectionId: 'ls_a', label: 'Intro', startMs: 0, endMs: 3000 },
    { sectionId: 'ls_b', label: 'Verse', startMs: 3000, endMs: 6000 },
  ]);
  assert.deepEqual(part.singers, ['as_1', 'as_2'], 'baris "semua" di luar rentang tidak ikut');
  // Batas tepat di ujung bagian: bagian sebelumnya tidak ikut.
  assert.deepEqual(deriveRange(spans({ ls_a: 0, ls_b: 3000, ls_c: 6000 }), { startMs: 6000, endMs: 9000 }, CHARACTERS).lines.map((item) => item.id), ['c1', 'c2', 'c3']);
});

test('lirik turunan tanpa waktu bagian: kosong, bukan tebakan; penyanyi yang bukan Karakter lagi dibuang', () => {
  assert.deepEqual(deriveRange(spans({}), { startMs: 0, endMs: 9000 }, CHARACTERS), { lines: [], singers: [], partialSections: [] });
  const onlyChorus = deriveRange(spans({ ls_a: 0, ls_c: 6000 }), { startMs: 0, endMs: 9000 }, ['as_2']);
  assert.deepEqual(onlyChorus.lines.map((item) => item.id), ['c1', 'c2', 'c3']);
  assert.deepEqual(onlyChorus.singers, ['as_2']);
});
