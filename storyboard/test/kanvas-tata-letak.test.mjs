// KN2: perencana Rapikan canvas sebagai fungsi murni (server/canvas-layout.mjs). Tanpa jaringan dan tanpa berkas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CANVAS, kanvasAyProject } from './fixtures/kanvas-proyek.mjs';
import { ROW, canvasDrift, canvasSnapshot, collectNodeIds, planTidy, touches } from '../server/canvas-layout.mjs';

const ID = 'pr_aaaaaaaaaaaa';
const asState = (nodes) => nodes.map((item) => ({ ...item, label: item.title ?? null, parentId: item.parentId || null }));

function fresh() {
  const { project, nodes, intro, active } = kanvasAyProject(ID);
  return { project, nodes: asState(nodes), intro, active, ledger: { nodes: {} } };
}

/**
 * Menjalankan rencana di atas data tiruan seperti canvas-tidy: unggahan jadi node di tujuan dan tercatat di proyek,
 * kartu tertinggal diperbarui, node dipindah, label dibuat. Mengembalikan keadaan baru.
 */
function apply({ project, nodes, ledger }, plan) {
  const next = structuredClone({ project, nodes, ledger });
  const byId = new Map(next.nodes.map((item) => [item.id, item]));
  let count = 0;
  for (const upload of plan.uploads) {
    const nodeId = `node_up_${(count += 1)}`;
    next.nodes.push({ id: nodeId, type: 'image', x: upload.x, y: upload.y, width: 480, height: 270, label: upload.title, parentId: null });
    const panel = next.project.scenes.flatMap((scene) => scene.panels).find((item) => item.id === upload.panelId);
    Object.assign(panel.images.find((item) => item.id === upload.imageId), { canvasId: plan.canvasId, nodeId });
  }
  for (const card of plan.cardUpdates) {
    const asset = next.project.assets.find((item) => item.id === card.assetId);
    const owner = card.outfitId ? asset.outfits.find((item) => item.id === card.outfitId) : asset;
    const mapping = owner.topview[plan.canvasId];
    const media = `node_cardmedia_${(count += 1)}`;
    next.nodes.push({ id: media, type: 'image', x: 12, y: 80, width: 480, height: 270, label: null, parentId: mapping.nodeId });
    Object.assign(mapping, { primaryImageId: owner.activeImageId, mediaNodeId: media });
  }
  for (const move of plan.moves) Object.assign(byId.get(move.nodeId), move.to);
  for (const label of plan.labels) {
    if (label.action === 'create') {
      const nodeId = `node_label_${(count += 1)}`;
      next.nodes.push({ id: nodeId, type: 'text', x: label.x, y: label.y, width: 360, height: 180, label: label.title, parentId: null });
      next.ledger.nodes[nodeId] = { kind: 'label', key: label.key, title: label.title };
    }
    if (label.action === 'update') byId.get(label.nodeId).label = label.title;
  }
  return next;
}

const plan = (data, extra = {}) => planTidy({ project: data.project, canvasId: CANVAS, nodes: data.nodes, ledger: data.ledger, ...extra });

function overlapping(nodes) {
  const top = nodes.filter((item) => !item.parentId);
  const pairs = [];
  for (let i = 0; i < top.length; i += 1) {
    for (let j = i + 1; j < top.length; j += 1) if (touches(top[i], top[j])) pairs.push([top[i].id, top[j].id]);
  }
  return pairs;
}

test('KN2.2: fixture berbentuk data Ay: 54 node dikenal, 23 dipakai, 31 arsip, 1 gambar diunggah, 2 kartu setelan diperbarui', () => {
  const data = fresh();
  assert.equal(collectNodeIds(data.project, CANVAS).size, 54);
  const result = plan(data);
  assert.equal(result.counts.used, 23);
  assert.equal(result.counts.archive, 31);
  assert.equal(result.counts.uploads, 1);
  assert.equal(result.counts.cardUpdates, 2);
  assert.deepEqual(result.uploads.map((item) => item.title), ['01 Intro / Koridor']);
  assert.deepEqual(result.cardUpdates.map((item) => item.title), ['lila · style', 'Kay · rock hitam']);
  assert.equal(result.counts.labelsCreate, 14, '12 label scene, label "Aset", dan label arsip');
  assert.deepEqual(result.notMounted.map((item) => item.title), ['Gaya MV']);
  // Gambar lama kartu lila tetap di dalam kartu, tidak dipindah sendiri.
  assert.deepEqual(result.inCard.filter((item) => !item.used).map((item) => item.nodeId), ['node_omedia_3']);
  assert.ok(result.moves.every((move) => !['node_cmedia_1', 'node_omedia_3'].includes(move.nodeId)), 'anak kartu tidak dipindah');
});

test('KN2.3: tidak ada dua kotak bersinggungan (jarak < 24), termasuk terhadap node tidak dikenal di baris scene, area aset, dan arsip', () => {
  const data = fresh();
  const planted = [
    { id: 'node_ay_scene', type: 'image', x: 600, y: 10, width: 480, height: 270, label: 'buatan Ay', parentId: null },
    { id: 'node_ay_aset', type: 'text', x: 100, y: -900, width: 360, height: 180, label: 'catatan Ay', parentId: null },
    { id: 'node_ay_arsip', type: 'video', x: 520, y: 15 * ROW, width: 480, height: 270, label: 'video Ay', parentId: null },
  ];
  data.nodes.push(...planted.map((item) => ({ ...item })));
  const result = plan(data);
  assert.equal(result.counts.unknown, 3);
  assert.deepEqual(result.unknown.inside.map((item) => item.nodeId).sort(), ['node_ay_aset', 'node_ay_scene']);
  assert.ok(!result.moves.some((move) => move.nodeId.startsWith('node_ay_')), 'node tidak dikenal tidak dipindah');
  const after = apply(data, result);
  assert.deepEqual(overlapping(after.nodes), []);
  for (const item of planted) assert.deepEqual(after.nodes.find((node) => node.id === item.id), item);
});

test('KN2.4: baris mengikuti urutan scene setelah dinaikkan, diturunkan, dan disisipkan; dalam baris panel lalu klip', () => {
  const data = fresh();
  const [, verse, pre] = data.project.scenes;
  verse.panels[0].images = [{ id: 'img_000000000a01', file: 'img_000000000a01.png', canvasId: CANVAS, nodeId: 'node_verse' }];
  verse.panels[0].activeImageId = 'img_000000000a01';
  pre.panels[0].images = [{ id: 'img_000000000a02', file: 'img_000000000a02.png', canvasId: CANVAS, nodeId: 'node_pre' }];
  pre.panels[0].activeImageId = 'img_000000000a02';
  pre.clips = [{ id: 'cl_000000000001', title: 'Klip', startFrame: null, endFrame: null, references: [], videos: [{ id: 'vd_000000000001', canvasId: CANVAS, nodeId: 'node_video' }], activeVideoId: 'vd_000000000001' }];
  data.nodes.push(
    { id: 'node_verse', type: 'image', x: 9000, y: 9000, width: 480, height: 270, parentId: null },
    { id: 'node_pre', type: 'image', x: 9600, y: 9000, width: 480, height: 270, parentId: null },
    { id: 'node_video', type: 'video', x: 9600, y: 9600, width: 480, height: 270, parentId: null },
  );
  const at = (result, id) => result.moves.find((move) => move.nodeId === id)?.to;
  let result = plan(data);
  assert.deepEqual(at(result, 'node_verse'), { x: 0, y: ROW });
  assert.deepEqual(at(result, 'node_pre'), { x: 0, y: 2 * ROW });
  assert.deepEqual(at(result, 'node_video'), { x: 512, y: 2 * ROW }, 'klip sesudah panel');

  // Pre-Chorus dinaikkan ke atas Verse 1.
  data.project.scenes.splice(1, 2, pre, verse);
  result = plan(data);
  assert.deepEqual(at(result, 'node_pre'), { x: 0, y: ROW });
  assert.deepEqual(at(result, 'node_verse'), { x: 0, y: 2 * ROW });
  // Diturunkan lagi, lalu satu scene disisipkan di indeks 1.
  data.project.scenes.splice(1, 2, verse, pre);
  data.project.scenes.splice(1, 0, { id: 'sc_00000000sisp', title: 'Sisipan', panels: [], clips: [] });
  result = plan(data);
  assert.deepEqual(at(result, 'node_verse'), { x: 0, y: 2 * ROW });
  assert.deepEqual(at(result, 'node_pre'), { x: 0, y: 3 * ROW });
  assert.equal(result.labels.find((item) => item.key.endsWith('sc_00000000sisp')).title, '02 Sisipan');
  assert.equal(result.labels.find((item) => item.key.endsWith(verse.id)).title, '03 Verse 1');
});

test('KN2.5: ukuran tidak pernah diubah; node lebih lebar dari 480 memakan kolom tambahan; ukuran kosong memakai bawaan dan dicatat', () => {
  const data = fresh();
  const [intro] = data.project.scenes;
  intro.panels[0].activeImageId = 'img_000000000501';
  intro.panels.push({ id: 'pn_000000000lebar', title: 'Lebar', images: [{ id: 'img_000000000b01', file: 'b.png', canvasId: CANVAS, nodeId: 'node_lebar' }], activeImageId: 'img_000000000b01', job: null });
  intro.panels.push({ id: 'pn_00000000kosong', title: 'Kosong', images: [{ id: 'img_000000000b02', file: 'c.png', canvasId: CANVAS, nodeId: 'node_tanpa_ukuran' }], activeImageId: 'img_000000000b02', job: null });
  data.nodes.push({ id: 'node_lebar', type: 'image', x: 5000, y: 5000, width: 1000, height: 300, parentId: null });
  data.nodes.push({ id: 'node_tanpa_ukuran', type: 'image', x: 6000, y: 6000, width: null, height: null, parentId: null });
  const result = plan(data);
  const to = (id) => result.moves.find((move) => move.nodeId === id)?.to;
  assert.equal(to('node_gen_1'), undefined, 'gambar aktif sudah di kolom 0 baris 0, tidak dipindah');
  assert.deepEqual(to('node_lebar'), { x: 512, y: 0 });
  assert.deepEqual(to('node_tanpa_ukuran'), { x: 1536, y: 0 }, 'lebar 1000 memakan dua kolom');
  assert.ok(result.moves.every((move) => Object.keys(move.to).join() === 'x,y'), 'tujuan hanya posisi');
  assert.ok(result.notes.some((note) => note.includes('node_tanpa_ukuran') && note.includes('480 x 270')));
});

test('KN2.6: node terkunci, anak kelompok bukan buatan NiteMovie, dan node yang dipakai job tidak dipindah dan dilaporkan', () => {
  const data = fresh();
  data.nodes.push({ id: 'node_grup_ay', type: 'group', x: 20000, y: 20000, width: 2000, height: 1000, label: 'Grup Ay', parentId: null });
  data.nodes.find((item) => item.id === 'node_gen_2').parentId = 'node_grup_ay';
  const flags = new Map([['node_gen_3', { locked: true, hidden: false }]]);
  const result = plan(data, { flags, busyNodeIds: new Set(['node_gen_4']) });
  const moved = new Set(result.moves.map((move) => move.nodeId));
  for (const id of ['node_gen_2', 'node_gen_3', 'node_gen_4']) assert.ok(!moved.has(id), `${id} tidak dipindah`);
  const reasons = Object.fromEntries(result.skipped.filter((item) => item.nodeId).map((item) => [item.nodeId, item.reason]));
  assert.match(reasons.node_gen_2, /kelompok/);
  assert.match(reasons.node_gen_3, /dikunci/);
  assert.match(reasons.node_gen_4, /job/);
  assert.deepEqual(overlapping(apply(data, result).nodes), []);
});

test('KN2.7: rencana dari state hasil rencana sebelumnya kosong; planSha berubah bila himpunan tindakan berubah', () => {
  const data = fresh();
  data.nodes.push({ id: 'node_ay_scene', type: 'image', x: 600, y: 10, width: 480, height: 270, label: 'buatan Ay', parentId: null });
  const first = plan(data);
  assert.equal(first.empty, false);
  const after = apply(data, first);
  const second = plan(after);
  assert.equal(second.empty, true, JSON.stringify(second.counts));
  assert.equal(second.moves.length, 0);
  assert.equal(plan(after).planSha, second.planSha, 'sidik stabil');
  // Ay mengganti gambar aktif Intro ke versi lama: himpunan tindakan berubah.
  after.project.scenes[0].panels[0].activeImageId = 'img_000000000505';
  assert.notEqual(plan(after).planSha, second.planSha);
  // Ay menggeser node buatannya sedikit: koordinat bukan bagian sidik.
  const moved = structuredClone(data);
  moved.nodes.find((item) => item.id === 'node_gen_5').x += 7;
  assert.equal(plan(moved).planSha, first.planSha);
});

test('golongan: buku node membuat sisa generate gagal dan label scene yang dihapus masuk arsip; proyek lain dan acuan klip tidak disentuh', () => {
  const data = fresh();
  data.ledger.nodes.node_sisa = { kind: 'image', createdAt: '2026-11-26T00:00:00.000Z' };
  data.ledger.nodes.node_label_lama = { kind: 'label', key: `scene:${ID}:sc_dihapus0000`, title: '13 Lama' };
  data.ledger.nodes.node_label_lain = { kind: 'label', key: 'scene:pr_bbbbbbbbbbbb:sc_x', title: '01 Proyek lain' };
  data.ledger.nodes.node_milik_b = { kind: 'image' };
  data.project.scenes[3].clips = [{ id: 'cl_000000000002', title: 'Klip', startFrame: null, endFrame: null, references: [{ role: 'reference_audio', canvasId: CANVAS, nodeId: 'node_audio_ay' }], videos: [], activeVideoId: null }];
  data.ledger.nodes.node_audio_ay = { kind: 'image' };
  for (const id of ['node_sisa', 'node_label_lama', 'node_label_lain', 'node_milik_b', 'node_audio_ay']) {
    data.nodes.push({ id, type: id.includes('label') ? 'text' : 'image', x: 30000, y: 30000 + data.nodes.length * 700, width: 480, height: 270, parentId: null });
  }
  const result = plan(data, { otherNodeIds: new Set(['node_milik_b']) });
  const archived = new Set(result.archive.map((item) => item.nodeId));
  assert.ok(archived.has('node_sisa') && archived.has('node_label_lama'));
  for (const id of ['node_label_lain', 'node_milik_b', 'node_audio_ay']) assert.ok(!result.moves.some((move) => move.nodeId === id), `${id} tidak dipindah`);
  assert.deepEqual(result.otherProject, ['node_milik_b']);
});

test('area aset (mockup M8): satu baris per Karakter urut proyek, Karakter terakhir paling dekat scene; jenis lain di atas, 8 per baris; label "Aset" di kiri', () => {
  const data = fresh();
  // Sepuluh aset Lokasi terpasang untuk melihat baris membungkus di 8.
  for (let n = 0; n < 10; n += 1) {
    const nodeId = `node_lokasi_${n}`;
    data.project.assets.push({ id: `as_lokasi${String(n).padStart(5, '0')}`, kind: 'environment', name: `Lokasi ${n}`, images: [], activeImageId: null, faceImages: [], outfits: [], topview: { [CANVAS]: { nodeId, primaryImageId: null } } });
    data.nodes.push({ id: nodeId, type: 'asset', x: 50000 + n * 600, y: 50000, width: 480, height: 380, label: `Lokasi ${n}`, parentId: null });
  }
  const result = plan(data);
  const after = apply(data, result);
  const at = (id) => after.nodes.find((node) => node.id === id);
  const rows = [1, 2, 3, 4, 5].map((i) => [`node_card_${i}`, `node_ocard_${i}`, `node_face_${i}_4`].map(at));
  for (const row of rows) {
    assert.equal(new Set(row.map((node) => node.y)).size, 1, 'kartu, setelan, dan wajah satu baris');
    assert.deepEqual(row.map((node) => node.x), [0, 512, 1024]);
  }
  assert.equal(rows[4][0].y + 688, -150, 'Kay (terakhir) paling dekat baris scene');
  for (let i = 1; i < 5; i += 1) assert.equal(rows[i - 1][0].y + 688 + 150, rows[i][0].y, 'Afris paling atas, jarak antarbaris 150');
  const lokasi = Array.from({ length: 10 }, (_, n) => at(`node_lokasi_${n}`));
  assert.equal(new Set(lokasi.slice(0, 8).map((node) => node.y)).size, 1);
  assert.equal(lokasi[8].y + 380 + 150, lokasi[0].y, 'node ke-9 membungkus ke baris di atasnya');
  assert.equal(lokasi[0].y + 380 + 150, rows[0][0].y, 'jenis lain di atas baris Karakter');
  const label = result.labels.find((item) => item.title === 'Aset');
  assert.deepEqual({ x: label.x, y: label.y }, { x: -392, y: lokasi[8].y });
  assert.deepEqual(overlapping(after.nodes), []);
  assert.equal(plan(after).empty, true);
});

test('KN6: penanda "canvas belum sesuai proyek" dari catatan Rapikan terakhir, tanpa Topview', () => {
  const data = fresh();
  assert.deepEqual(canvasDrift(data.project, CANVAS, null), { tidiedBefore: false, stale: true, reasons: ['Gambar kartu tertinggal: lila · style, Kay · rock hitam.'] });
  const tidied = apply(data, plan(data));
  const snapshot = canvasSnapshot(tidied.project);
  assert.deepEqual(canvasDrift(tidied.project, CANVAS, snapshot), { tidiedBefore: true, stale: false, reasons: [] });
  const changed = structuredClone(tidied.project);
  [changed.scenes[1], changed.scenes[2]] = [changed.scenes[2], changed.scenes[1]];
  changed.scenes[0].panels[0].activeImageId = 'img_000000000503';
  changed.assets[0].activeImageId = 'ai_baru_afris';
  changed.assets[0].images.push({ id: 'ai_baru_afris', file: 'baru.png', mime: 'image/png' });
  assert.deepEqual(canvasDrift(changed, CANVAS, snapshot).reasons, ['Urutan atau jumlah scene berubah.', 'Gambar aktif berganti di 1 panel.', 'Gambar kartu tertinggal: Afris.']);
  const renamed = structuredClone(tidied.project);
  renamed.scenes[0].title = 'Pembuka';
  assert.deepEqual(canvasDrift(renamed, CANVAS, snapshot).reasons, ['Judul scene berubah.']);
});
