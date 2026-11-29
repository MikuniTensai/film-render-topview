// Sisa job Codex dan perkiraan giliran (public/js/antrean.js bagian "Sisa job Codex", docs/kontrak-antrean.md bagian 5,
// kontrak-sub-adegan.md 13.2 dan 13.4). Kasus utama dari log Ay 29 Nov 2026: 5 lembar x 6 varian Codex, dibatalkan
// sesudah 7 varian jadi. Fungsi murni, tanpa server dan tanpa Codex.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  codexGroupText,
  codexLanes,
  codexQueueText,
  codexTurns,
  codexWaitText,
  collectJobs,
  lanesText,
  pendingVariants,
} from '../public/js/antrean.js';
import { variantEstimateText } from '../public/js/versi.js';

const T0 = '2026-11-29T04:25:00.000Z';
const at = (seconds) => new Date(Date.parse(T0) + seconds * 1000).toISOString();

/** Panel lembar bersub dengan kelompok 6 varian Codex; `index`: varian yang sedang antre atau berjalan. */
function sheet(n, index, status, queuedAt, extra = {}) {
  const batchId = `vb_${n}`;
  const done = Array.from({ length: index - 1 }, (_, i) => i + 1);
  return {
    id: `pn_${n}`,
    title: `Lembar ${n}`,
    parentId: null,
    images: done.map((i) => ({ id: `im_${n}_${i}`, variantOf: { batchId, index: i, total: 6, directed: true } })),
    variants: { batchId, total: 6, done, failed: [], ...extra.variants },
    job: {
      engine: 'codex',
      status,
      queuedAt,
      ...(status === 'running' ? { startedAt: queuedAt } : {}),
      modelName: 'Codex',
      storyboard: { frames: 4, subs: true },
      variant: { batchId, index, total: 6, directed: true },
      ...extra.job,
    },
  };
}

const project = (panels, assets = []) => ({ id: 'pr_aaaaaaaaaaaa', scenes: [{ id: 'sc_1', panels }], assets });

// Keadaan Ay sesudah 7 varian jadi (lembar 1 dan 2 dua varian, sisanya satu), sesaat sebelum dibatalkan: urutan giliran
// L1v1 L2v1 L3v1 L4v1 L5v1 L1v2 L2v2, lalu L3v2 berjalan dan L4v2, L5v2, L1v3, L2v3 antre.
const ayState = () =>
  project([
    sheet(1, 3, 'queued', at(840)),
    sheet(2, 3, 'queued', at(850)),
    sheet(3, 2, 'running', at(600)),
    sheet(4, 2, 'queued', at(720)),
    sheet(5, 2, 'queued', at(780)),
  ]);

test('kasus Ay: 23 job Codex tersisa, 18 di antaranya varian yang belum masuk antrean', () => {
  const lanes = codexLanes(ayState());
  assert.deepEqual(
    lanes.map((lane) => [lane.owner, lane.noun, lane.status, lane.remaining, lane.pending]),
    [
      ['panel:pn_1', 'lembar', 'queued', 4, 3],
      ['panel:pn_2', 'lembar', 'queued', 4, 3],
      ['panel:pn_3', 'lembar', 'running', 5, 4],
      ['panel:pn_4', 'lembar', 'queued', 5, 4],
      ['panel:pn_5', 'lembar', 'queued', 5, 4],
    ],
  );
  const { entries } = collectJobs({ project: ayState() });
  assert.equal(entries.length, 5, 'antrean lama hanya melihat 5 job');
  assert.equal(entries.reduce((total, entry) => total + entry.pending, 0), 18);
  assert.equal(entries[0].detail, 'Varian 3 dari 6, 3 menunggu giliran · Lembar 1');
  assert.equal(entries[2].detail, 'Varian 2 dari 6, 4 menunggu giliran · Lembar 3');
});

test('codexTurns mengikuti antrean server: yang berjalan dulu, lalu urut masuk, jalur bervarian kembali ke ujung', () => {
  const { total, finish } = codexTurns(codexLanes(ayState()));
  assert.equal(total, 23);
  // Putaran L3 L4 L5 L1 L2 empat kali (20 giliran), lalu sisa satu job L3, L4, L5.
  assert.deepEqual(finish, { 'panel:pn_3': 21, 'panel:pn_4': 22, 'panel:pn_5': 23, 'panel:pn_1': 19, 'panel:pn_2': 20 });
  assert.deepEqual(codexTurns([]), { total: 0, finish: {} });
});

test('pop up antrean: kalimat Codex menghitung semua job tersisa, termasuk varian yang belum masuk', (t) => {
  const text = codexQueueText(codexLanes(ayState()));
  assert.equal(
    text,
    'Codex: 23 job tersisa dari 5 lembar, termasuk 18 varian yang belum masuk antrean. Satu proses, bergiliran satu job tiap giliran, jadi semuanya kira-kira selesai dalam 41,4 sampai 51,8 menit (108 sampai 135 detik per lembar, menurut log lembar Codex 28 Nov).',
  );
  t.diagnostic(text);
});

test('kelompok varian: Codex bergiliran dengan lembar lain dan sisa waktu lembar ini dari gilirannya', (t) => {
  const lanes = codexLanes(ayState());
  const text = codexGroupText(lanes, 'panel:pn_1');
  assert.equal(
    text,
    'Codex bergiliran dengan 19 job dari 4 lembar lain, termasuk 15 varian yang belum masuk antrean, satu job tiap giliran, jadi varian berikutnya di sini menunggu giliran job itu. Sisa 4 varian lembar ini kira-kira selesai dalam 34,2 sampai 42,8 menit (108 sampai 135 detik per lembar, menurut log lembar Codex 28 Nov).',
  );
  t.diagnostic(text);
  const alone = codexGroupText(codexLanes(project([sheet(1, 5, 'running', at(0))])), 'panel:pn_1');
  assert.equal(alone, 'Codex mengerjakan varian satu per satu. Sisa 2 varian lembar ini kira-kira selesai dalam 3,6 sampai 4,5 menit (108 sampai 135 detik per lembar, menurut log lembar Codex 28 Nov).');
  assert.equal(codexGroupText(lanes, 'panel:pn_9'), '', 'panel tanpa job Codex');
});

test('V1: kelompok di varian terakhir atau yang dibatalkan tidak menyebut varian berikutnya', (t) => {
  const tail = 'kira-kira selesai dalam 1,8 sampai 2,3 menit (108 sampai 135 detik per lembar, menurut log lembar Codex 28 Nov).';
  // Kasus Vinka: L1 dibatalkan selagi varian 2 berjalan, L3 masih punya 5 job.
  const cancelled = codexLanes(
    project([sheet(1, 2, 'running', at(0), { variants: { cancelled: true } }), sheet(3, 2, 'queued', at(20))]),
  );
  const cancelledText = codexGroupText(cancelled, 'panel:pn_1');
  assert.equal(cancelledText, `Varian terakhir lembar ini ${tail}`);
  // Varian 6 dari 6 berjalan, lembar lain masih antre.
  const lastText = codexGroupText(codexLanes(project([sheet(1, 6, 'running', at(0)), sheet(3, 2, 'queued', at(20))])), 'panel:pn_1');
  assert.equal(lastText, `Varian terakhir lembar ini ${tail}`);
  // Varian terakhir yang masih antre di belakang satu job lain: dua giliran.
  const queuedLast = codexGroupText(codexLanes(project([sheet(3, 2, 'running', at(0)), sheet(1, 6, 'queued', at(20))])), 'panel:pn_1');
  assert.match(queuedLast, /^Varian terakhir lembar ini kira-kira selesai dalam 3,6 sampai 4,5 menit/);
  for (const text of [cancelledText, lastText, queuedLast]) assert.doesNotMatch(text, /berikutnya|bergiliran/);
  // Jalur selain lembar: tetap tanpa waktu karangan.
  const untimed = codexLanes(
    project([sheet(1, 6, 'running', at(0)), { id: 'pn_2', title: '', parentId: null, images: [], job: { engine: 'codex', status: 'queued', queuedAt: at(5) } }]),
  );
  assert.equal(codexGroupText(untimed, 'panel:pn_1'), 'Lama gambar Codex selain lembar storyboard belum pernah diukur, jadi belum ada perkiraan waktunya.');
  t.diagnostic(cancelledText);
});

test('V2: ringkasan role=status di dialog tidak ikut berubah saat job Codex lain maju', () => {
  // Dua keadaan antrean berbeda (sebelum dan sesudah satu job lain selesai) memberi kalimat antrean berbeda, tetapi
  // ringkasan yang dibacakan pembaca layar sama.
  const before = codexLanes(project([sheet(1, 1, 'running', at(0)), sheet(2, 1, 'queued', at(10))]));
  const after = codexLanes(project([sheet(1, 2, 'running', at(0)), sheet(2, 1, 'queued', at(10))]));
  const adding = [{ owner: 'panel:pn_5', noun: 'lembar', remaining: 6, pending: 5 }];
  const words = { subject: 'Varian ini', last: 'varian terakhirnya' };
  const queueBefore = codexWaitText(before, adding, words);
  const queueAfter = codexWaitText(after, adding, words);
  assert.notEqual(queueBefore, queueAfter);
  assert.equal(
    variantEstimateText('codex', 6, null, null, Boolean(queueBefore)),
    variantEstimateText('codex', 6, null, null, Boolean(queueAfter)),
  );
  // Codex jadi kosong: ringkasan berubah sekali ke perkiraan lama, perubahan yang memang perlu diumumkan.
  assert.match(variantEstimateText('codex', 6, null, null, false), /Menurut log lembar Codex 28 Nov/);
});

test('dialog Generate: lembar kelima x 6 varian sesudah 4 lembar lain masuk (awal kasus Ay)', (t) => {
  const others = project([sheet(1, 1, 'running', at(0)), sheet(2, 1, 'queued', at(10)), sheet(3, 1, 'queued', at(20)), sheet(4, 1, 'queued', at(30))]);
  const queue = codexWaitText(codexLanes(others), [{ owner: 'panel:pn_5', noun: 'lembar', remaining: 6, pending: 5 }], {
    subject: 'Varian ini',
    last: 'varian terakhirnya',
  });
  assert.equal(
    queue,
    'Codex masih punya 24 job lain dari 4 lembar, termasuk 20 varian yang belum masuk antrean. Varian ini dikerjakan bergiliran dengan job itu, satu job tiap giliran, jadi varian terakhirnya kira-kira selesai dalam 54 sampai 67,5 menit (108 sampai 135 detik per lembar, menurut log lembar Codex 28 Nov).',
  );
  // Kalimat antrean tampil terpisah dari ringkasan role="status" (V2), jadi ringkasan hanya membuang perkiraan waktu lama.
  const text = variantEstimateText('codex', 6, null, null, true);
  assert.equal(
    text,
    '6 varian berarti 6 job Codex, dikerjakan satu per satu karena antrean Codex hanya menjalankan satu proses. Memakai jatah Codex 6 kali. Varian tidak dipotong ke sub adegan dan tidak mengganti gambar aktif sampai kamu menekan "Pakai lembar ini".',
  );
  assert.doesNotMatch(text, /Codex masih punya|menit/);
  t.diagnostic(text);
  // Satu lembar tanpa varian dengan antrean yang sama: lembar ini menunggu 24 giliran.
  const single = codexWaitText(codexLanes(others), [{ owner: 'panel:pn_5', noun: 'lembar', remaining: 1, pending: 0 }], { subject: 'Lembar ini', last: 'lembarnya' });
  assert.match(single, /jadi lembarnya kira-kira selesai dalam 9 sampai 11,3 menit/);
  assert.equal(variantEstimateText('codex', 1, null, null, true), 'Satu lembar, seperti biasa: langsung dipotong ke sub adegan.');
});

test('antrean kosong: tidak ada kalimat tambahan, perkiraan dialog sama seperti sebelumnya', () => {
  const empty = project([{ id: 'pn_1', title: '', parentId: null, images: [], job: null }]);
  assert.deepEqual(codexLanes(empty), []);
  assert.deepEqual(codexLanes(null), []);
  assert.equal(codexQueueText([]), '');
  assert.equal(codexWaitText([], [{ owner: 'panel:pn_1', noun: 'lembar', remaining: 6, pending: 5 }], { subject: 'Varian ini', last: 'x' }), '');
  // Panel yang di-generate tidak menghitung dirinya sendiri sebagai "job lain".
  const self = codexLanes(project([sheet(1, 1, 'running', at(0))]));
  assert.equal(codexWaitText(self, [{ owner: 'panel:pn_1', noun: 'lembar', remaining: 6, pending: 5 }], { subject: 'Varian ini', last: 'x' }), '');
  assert.equal(
    variantEstimateText('codex', 12, null, null, false),
    variantEstimateText('codex', 12),
    'tanpa job lain kalimatnya tidak berubah',
  );
});

test('kelompok yang dibatalkan, gagal, atau sudah diganti tidak menambah sisa varian', () => {
  const cancelled = sheet(1, 2, 'running', at(0), { variants: { cancelled: true } });
  const failed = sheet(2, 3, 'failed', at(10), { job: { error: 'Codex kena batas pemakaian.' } });
  const replaced = sheet(3, 2, 'queued', at(20));
  replaced.variants = { batchId: 'vb_lain', total: 4, done: [], failed: [] };
  const topview = sheet(4, 2, 'queued', at(30), { job: { engine: 'topview' } });
  const p = project([cancelled, failed, replaced, topview]);
  assert.equal(pendingVariants(cancelled), 0);
  assert.equal(pendingVariants(failed), 0);
  assert.equal(pendingVariants(replaced), 0);
  assert.equal(pendingVariants(topview), 4, 'antrean global juga menghitung sisa varian Topview');
  assert.deepEqual(
    codexLanes(p).map((lane) => [lane.owner, lane.remaining]),
    [
      ['panel:pn_1', 1],
      ['panel:pn_3', 1],
    ],
    'job gagal dan job Topview bukan jalur Codex; yang dibatalkan hanya menyisakan job yang berjalan',
  );
  const noVariant = { id: 'pn_5', images: [], job: { engine: 'codex', status: 'queued' } };
  assert.equal(pendingVariants(noVariant), 0);
});

test('jalur selain lembar: jumlah tetap disebut, waktu tidak dikarang', (t) => {
  const p = project(
    [sheet(1, 5, 'running', at(0)), { id: 'pn_2', title: 'Close-up', parentId: null, images: [], job: { engine: 'codex', status: 'queued', queuedAt: at(5) } }],
    [{ id: 'as_1', name: 'Afris', images: [], outfits: [{ id: 'os_1', name: 'Seragam', images: [], job: { engine: 'codex', status: 'queued', queuedAt: at(9) } }] }],
  );
  const lanes = codexLanes(p);
  assert.equal(lanesText(lanes), '1 lembar, 1 panel, dan 1 setelan');
  assert.equal(lanesText(lanes.slice(0, 1)), '1 lembar');
  assert.equal(lanesText([lanes[0], lanes[2]]), '1 lembar dan 1 setelan');
  const queue = codexQueueText(lanes);
  assert.equal(
    queue,
    'Codex: 4 job tersisa dari 1 lembar, 1 panel, dan 1 setelan, termasuk 1 varian yang belum masuk antrean. Satu proses, bergiliran satu job tiap giliran. Lama gambar Codex selain lembar storyboard belum pernah diukur, jadi belum ada perkiraan waktunya.',
  );
  const wait = codexWaitText(lanes, [{ owner: 'panel:pn_9', noun: 'lembar', remaining: 3, pending: 2 }], { subject: 'Varian ini', last: 'varian terakhirnya' });
  assert.doesNotMatch(wait, /menit/);
  assert.match(wait, /^Codex masih punya 4 job lain dari 1 lembar, 1 panel, dan 1 setelan/);
  t.diagnostic(queue);
});
