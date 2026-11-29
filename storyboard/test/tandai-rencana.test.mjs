// Tandai, paket TD2 (docs/kontrak-tandai.md bagian 3.1, 3.2, 4): pilihan untuk layar dan pratinjau tanda.
// Server sungguhan dan Codex tiruan (test/fake-codex.mjs). Tidak ada Codex asli dan tidak ada Topview.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { freePort } from './free-port.mjs';
import { STYLE, listing, seedMarkProject } from './fixtures/tandai-proyek.mjs';

const FAKE_CODEX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-codex.mjs');
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const ID = 'pr_7a0da1000001';
const BOX = { x: 100, y: 80, side: 120 };

let app;
let dataDir;
let codexHome;
let codexLog;
let seed;

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json().catch(() => null) };
}
const inProject = (route = '') => `/api/projects/${ID}${route}`;
const marksRoute = (tail, panel = seed.intro) => inProject(`/panels/${panel.id}/marks${tail}`);
const calls = () => (fs.existsSync(codexLog) ? fs.readFileSync(codexLog, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
const body = (mark = {}, imageId = seed.images.source.id) => ({ imageId, marks: [{ box: BOX, assetId: seed.members.afris.id, ...mark }] });
const preview = (mark, imageId) => api('POST', marksRoute('/preview'), body(mark, imageId));
async function plan(mark, imageId) {
  const { status, data } = await preview(mark, imageId);
  assert.equal(status, 200, JSON.stringify(data));
  return data.plan;
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-tandai-rencana-'));
  codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-tandai-rencana-home-'));
  codexLog = path.join(codexHome, 'panggilan.jsonl');
  seed = seedMarkProject(dataDir, ID);
  // Pesanan Topview yang sudah jadi tapi gagal disalin: masih bisa dilanjutkan tanpa membayar lagi.
  seed.chorus.job = { status: 'failed', stage: 'download', nodeId: 'node_gen_9', taskId: 'task_9', model: 'seedream-5.5', error: 'Unduhan terputus.' };
  fs.writeFileSync(path.join(seed.dir, 'project.json'), JSON.stringify(seed.project, null, 2));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = 'http://127.0.0.1:9/tidak-dipakai';
  process.env.STORYBOARD_CODEX_BIN = FAKE_CODEX;
  process.env.CODEX_HOME = codexHome;
  process.env.FAKE_CODEX_LOG = codexLog;
  process.env.FAKE_CODEX_MODE = 'success';
  app = await import('../server/index.mjs');
  await app.ready;
});

after(async () => {
  await app?.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(codexHome, { recursive: true, force: true });
});

test('penjaga: tes ini hanya memakai Codex tiruan', () => {
  assert.equal(path.resolve(process.env.STORYBOARD_CODEX_BIN), FAKE_CODEX);
  assert.ok(!process.env.CODEX_HOME.startsWith(path.join(os.homedir(), '.codex')));
});

test('options: semua angka batas dari satu tempat, ukuran gambar, dan rentang sisi kotak', async () => {
  const { status, data } = await api('GET', marksRoute(`/options?imageId=${seed.images.source.id}`));
  assert.equal(status, 200, JSON.stringify(data));
  // Angka yang dikunci dari uji bukti kedua (pesan Nisa 26 Nov); ambang sambungan belum ditetapkan.
  assert.deepEqual(data.limits, {
    minSide: 120, maxSideRatio: 0.5, contextRatio: 0.15, featherRatio: 0.07, featherMin: 6,
    sendSize: 1024, squareTolerance: 0.02, seamWarnMean: null, instructionMax: 600, marksPerSend: 1,
    // Coretan (kontrak bagian 14, 29 Nov): usulan, belum diuji dengan Codex atau Topview asli.
    brushRadiusMin: 8, brushRadiusMax: 96, maskFeather: 6, maskStrokesMax: 100, maskPointsMax: 4000,
  });
  assert.equal(data.referenceMax, 5);
  assert.deepEqual(data.image, { id: seed.images.source.id, width: 400, height: 300, side: { min: 120, max: 150 } });
  assert.deepEqual(data.problems, []);
});

test('options: Karakter di gambar lebih dulu, tiap Karakter menyebut acuan wajah dan busananya', async () => {
  const { afris, vinka, lila, fara, kay } = seed.members;
  const { data } = await api('GET', marksRoute(`/options?imageId=${seed.images.source.id}`));
  assert.deepEqual(data.characters.map((item) => [item.name, item.inImage]), [['Afris', true], ['Vinka', true], ['Fara', true], ['lila', false], ['Kay', false]]);
  const of = (asset) => data.characters.find((item) => item.assetId === asset.id);
  const face = (asset) => ({ kind: 'face', imageId: asset.faceImages[0].id, file: asset.faceImages[0].file });
  const main = (asset) => ({ imageId: asset.images[0].id, file: asset.images[0].file });

  assert.deepEqual(of(afris).identity, face(afris));
  assert.deepEqual(of(afris).wardrobe, { kind: 'recorded', outfitId: 'os_aaaaaaaaaaaa', outfitName: 'Glam Hitam', imageId: 'ai_aaaaaaaaaaaa', file: 'ai_aaaaaaaaaaaa.png' });
  assert.deepEqual([of(afris).note, of(afris).problem], [null, null]);
  // Setelan yang tercatat di gambar sudah dihapus: jatuh ke setelan utama saat ini.
  assert.deepEqual(of(vinka).wardrobe, { kind: 'main-outfit', outfitId: 'os_cccccccccccc', outfitName: 'Rock', imageId: 'ai_cccccccccccc', file: 'ai_cccccccccccc.png' });
  assert.deepEqual(of(fara).identity, face(fara));
  assert.equal(of(fara).wardrobe, null);
  assert.deepEqual(of(lila).identity, { kind: 'main', ...main(lila) });
  assert.deepEqual(of(lila).wardrobe, { kind: 'asset-main', outfitId: null, outfitName: null, ...main(lila) });
  assert.match(of(lila).note, /lila belum punya detail wajah\. Yang dikirim gambar utamanya/);
  assert.deepEqual([of(kay).identity, of(kay).wardrobe], [null, null]);
  assert.match(of(kay).problem, /Kay belum punya detail wajah maupun gambar utama/);
  assert.ok(!data.characters.some((item) => item.assetId === seed.style.id), 'aset Gaya tidak ditawarkan');
});

test('options: gambar yang tidak bisa ditandai dijawab dengan alasannya; 400 dan 404', async () => {
  const cases = [
    ['jpeg', /belum bisa ditandai\. Berkas ini JPEG, bukan PNG/],
    ['deep', /PNG 16-bit belum didukung/],
    ['small', /Gambar 200 x 220 terlalu kecil untuk ditandai: kotak paling kecil 120 px, sedangkan kotak terbesar untuk gambar ini 100 px/],
    ['missing', /Berkas gambar ini tidak ada di folder proyek/],
    ['text', /Berkas ini bukan PNG/],
  ];
  for (const [name, pattern] of cases) {
    const { status, data } = await api('GET', marksRoute(`/options?imageId=${seed.images[name].id}`));
    assert.equal(status, 200, name);
    assert.deepEqual(data.image, { id: seed.images[name].id, width: null, height: null, side: null }, name);
    assert.equal(data.problems.length, 1, name);
    assert.match(data.problems[0], pattern, name);
    assert.equal(data.characters.length, 5, name);
  }
  assert.equal((await api('GET', marksRoute('/options'))).status, 400);
  assert.equal((await api('GET', marksRoute('/options?imageId=img_tidakada0000'))).status, 404);
  assert.equal((await api('GET', inProject(`/panels/pn_tidakada0000/marks/options?imageId=${seed.images.source.id}`))).status, 404);
  // Gambar milik panel lain tidak bisa dibuka lewat panel ini.
  assert.equal((await api('GET', marksRoute(`/options?imageId=${seed.images.topview.id}`))).status, 404);
  assert.equal((await api('GET', marksRoute(`/options?imageId=${seed.images.topview.id}`, seed.chorus))).status, 200);
});

test('pratinjau tidak menjalankan Codex dan tidak menulis berkas', async () => {
  const before = listing(dataDir);
  const item = await plan({ scope: 'region', instruction: 'Bros tetap.' });
  assert.deepEqual(item.problems, []);
  await api('GET', marksRoute(`/options?imageId=${seed.images.source.id}`));
  assert.deepEqual(listing(dataDir), before);
  assert.equal(calls().length, 0);
  assert.ok(!fs.existsSync(path.join(seed.dir, 'marks')), 'folder marks belum dibuat');
});

test('bentuk rencana: potongan, transisi, catatan biaya, tanpa perkiraan kredit', async () => {
  const item = await plan();
  assert.deepEqual(
    { panelId: item.panelId, imageId: item.imageId, engine: item.engine, model: item.model, modelName: item.modelName, taskType: item.taskType, parameters: item.parameters, image: item.image, referenceMax: item.referenceMax, estimate: item.estimate, costEstimate: item.costEstimate },
    { panelId: seed.intro.id, imageId: seed.images.source.id, engine: 'codex', model: 'codex', modelName: 'Codex', taskType: 'mark', parameters: { aspectRatio: '1:1' }, image: { width: 400, height: 300 }, referenceMax: 5, estimate: null, costEstimate: null },
  );
  assert.equal(item.limits.minSide, 120);
  const [mark] = item.marks;
  assert.deepEqual(mark.box, BOX);
  assert.deepEqual(mark.crop, { x: 82, y: 62, side: 156 });
  assert.equal(mark.feather, 8);
  assert.deepEqual([mark.assetId, mark.assetName, mark.scope, mark.instruction, mark.outfitId], [seed.members.afris.id, 'Afris', 'face', '', null]);
  assert.match(item.notes[0], /^Tanpa kredit Topview\. Memakai jatah Codex di PC ini\./);
  assert.match(item.planSha, /^[0-9a-f]{64}$/);
});

test('urutan lampiran: potongan, identitas wajah, lalu acuan busana hanya untuk cakupan region', async () => {
  const { afris, vinka, lila, fara, kay } = seed.members;
  const roles = (item) => item.marks[0].inputs.map((input) => input.role);
  const all = [];

  let item = await plan();
  all.push(item);
  assert.deepEqual(roles(item), ['crop', 'identity']);
  assert.deepEqual(item.marks[0].inputs[0], { role: 'crop', text: 'The image to edit: a square crop of a music video still.' });
  assert.deepEqual(item.marks[0].inputs[1], { role: 'identity', kind: 'face', imageId: afris.faceImages[0].id, file: afris.faceImages[0].file, text: 'Identity reference for "Afris": face detail sheet. Use it for the face identity only.' });
  assert.equal(item.notes.length, 1);

  // Tanpa detail wajah: gambar utama dengan catatan.
  item = await plan({ assetId: lila.id });
  all.push(item);
  assert.deepEqual(roles(item), ['crop', 'identity']);
  assert.deepEqual(item.marks[0].inputs[1], { role: 'identity', kind: 'main', imageId: lila.images[0].id, file: lila.images[0].file, text: 'Identity reference for "lila": main character image. Use it for the face identity only.' });
  assert.match(item.notes[1], /wajah di sana kecil, hasil bisa kurang mirip/);
  assert.deepEqual(item.problems, []);

  // Tanpa keduanya: ditahan, dan teks tidak disusun.
  item = await plan({ assetId: kay.id });
  all.push(item);
  assert.deepEqual(roles(item), ['crop']);
  assert.match(item.problems[0], /Kay belum punya detail wajah maupun gambar utama/);
  assert.deepEqual([item.marks[0].composedPrompt, item.marks[0].prompt], [null, null]);

  // Cakupan busana: setelan yang tercatat di gambar asal.
  item = await plan({ scope: 'region' });
  all.push(item);
  assert.deepEqual(roles(item), ['crop', 'identity', 'wardrobe']);
  assert.deepEqual(item.marks[0].inputs[2], { role: 'wardrobe', kind: 'recorded', outfitId: 'os_aaaaaaaaaaaa', imageId: 'ai_aaaaaaaaaaaa', file: 'ai_aaaaaaaaaaaa.png', text: 'Wardrobe reference for "Afris", wardrobe "Glam Hitam". Use it for the clothing only.' });
  assert.equal(item.marks[0].outfitId, 'os_aaaaaaaaaaaa');

  // Setelan tercatat sudah dihapus: setelan utama saat ini.
  item = await plan({ assetId: vinka.id, scope: 'region' });
  all.push(item);
  assert.deepEqual(item.marks[0].inputs[2], { role: 'wardrobe', kind: 'main-outfit', outfitId: 'os_cccccccccccc', imageId: 'ai_cccccccccccc', file: 'ai_cccccccccccc.png', text: 'Wardrobe reference for "Vinka", wardrobe "Rock". Use it for the clothing only.' });
  assert.match(item.marks[0].composedPrompt, /\n\nWardrobe "Rock"\.\nProject style rules\./);

  // Tanpa setelan: gambar utama. Di sini berkasnya sama dengan acuan identitas, jadi satu lampiran saja.
  item = await plan({ assetId: lila.id, scope: 'region' });
  all.push(item);
  assert.deepEqual(roles(item), ['crop', 'identity']);
  assert.equal(item.marks[0].inputs[1].text, 'Identity and wardrobe reference for "lila": main character image.');
  assert.match(item.marks[0].composedPrompt, /matches the wardrobe in attachment 2: .* follow attachment 2\./);
  assert.ok(!item.marks[0].composedPrompt.includes('Wardrobe "'), 'gambar utama bukan setelan bernama');
  assert.equal(item.marks[0].outfitId, null);
  assert.deepEqual(item.problems, []);

  // Tanpa gambar setelan maupun gambar utama: cakupan busana ditahan, cakupan wajah tetap bisa.
  item = await plan({ assetId: fara.id, scope: 'region' });
  all.push(item);
  assert.match(item.problems[0], /Fara belum punya gambar setelan maupun gambar utama.*Pakai cakupan wajah saja/);
  assert.equal(item.marks[0].composedPrompt, null);
  assert.deepEqual((await plan({ assetId: fara.id })).problems, []);

  for (const each of all) assert.ok(each.marks[0].inputs.length <= 5 && each.marks[0].inputs.length <= each.referenceMax);
});

const FACE_PROMPT = [
  'Edit attachment 1. The person to edit is "Afris": the one whose head is inside the square area from 12% to 88% of the width and from 12% to 88% of the height of attachment 1. The rest of attachment 1 is surrounding context.',
  'Replace only the face of that person (the visible skin area of the face) so that its identity matches the person in attachment 2: face shape, eyes, eyebrows, nose, lips, cheeks, and skin tone follow attachment 2 as they are, not beautified.',
  'Keep everything else from attachment 1 exactly as it is: position and size of the head in the frame, head direction and gaze direction, expression, head covering or hair, clothing, accessories, every other person, background, lighting, colors, and sharpness.',
  'Do not shift, zoom, or re-crop the composition: the edges of the result must still match the edges of attachment 1.',
  'No text, no watermark.',
].join('\n');

const REGION_PROMPT = [
  'Edit attachment 1. The person to edit is "Afris": the one whose head is inside the square area from 0% to 77% of the width and from 12% to 88% of the height of attachment 1. The rest of attachment 1 is surrounding context.',
  'Replace the face of that person (the visible skin area of the face) so that its identity matches the person in attachment 2: face shape, eyes, eyebrows, nose, lips, cheeks, and skin tone follow attachment 2 as they are, not beautified.',
  'Also correct the clothing of that person inside the square area so that it matches the wardrobe in attachment 3: garments, head covering, colors, materials, and accessories follow attachment 3.',
  'Keep everything else from attachment 1 exactly as it is: position and size of the head and body in the frame, pose, head direction and gaze direction, expression, every other person, background, lighting, colors, and sharpness.',
  'Do not shift, zoom, or re-crop the composition: the edges of the result must still match the edges of attachment 1.',
  'No text, no watermark.',
  'Additional instruction: Bros bintang tetap di kerudung.',
  '',
  'Wardrobe "Glam Hitam": Jaket kulit hitam berpayet, kerudung hitam.',
  'Project style rules. Follow every clothing, wardrobe, and modesty rule below. Ignore set, location, lighting, and camera directions in them for this edit:',
  STYLE,
].join('\n');

test('teks instruksi cakupan wajah sama persis dengan kontrak bagian 4.2 dan 4.3', async () => {
  const [mark] = (await plan()).marks;
  assert.equal(mark.composedPrompt, FACE_PROMPT);
  assert.equal(
    mark.prompt,
    [
      'Edit exactly one image with the image_gen tool: redo one marked part of a music video still.',
      'Aspect ratio: 1:1 (square). Use the image_gen size closest to this ratio.',
      '',
      'Attached images, in attachment order:',
      '1. The image to edit: a square crop of a music video still.',
      '2. Identity reference for "Afris": face detail sheet. Use it for the face identity only.',
      'Pass every attached image to image_gen as a reference image (at most 5, which this list never exceeds).',
      'Attachment 1 is the image to edit. Every other attachment is a reference only: do not copy its pose, framing, background, or lighting.',
      '',
      'Save the final image as a PNG file at exactly this path: <folder sementara job>/hasil.png',
      'If image_gen stores the file somewhere else, copy it to that path.',
      'Do not create or change any other file, and do not run commands other than what is needed to save the image there.',
      'When finished, reply with one line: the path of the saved image.',
      '',
      'Image prompt:',
      FACE_PROMPT,
    ].join('\n'),
  );
  // Kata khusus proyek tidak ditulis mati di teks dasar.
  assert.doesNotMatch(mark.composedPrompt, /hijab|jaket|leather|koridor/i);
});

test('teks instruksi cakupan busana: letak kotak di potongan yang digeser, instruksi tambahan, setelan, aturan gaya proyek', async () => {
  // Kotak menempel di tepi kiri: potongan digeser masuk, jadi kotak tidak lagi di tengah potongan.
  const [mark] = (await plan({ box: { x: 0, y: 80, side: 120 }, scope: 'region', instruction: '  Bros bintang tetap di kerudung.  ' })).marks;
  assert.deepEqual(mark.crop, { x: 0, y: 62, side: 156 });
  assert.equal(mark.instruction, 'Bros bintang tetap di kerudung.');
  assert.equal(mark.composedPrompt, REGION_PROMPT);
  assert.match(mark.prompt, /\n3\. Wardrobe reference for "Afris", wardrobe "Glam Hitam"\. Use it for the clothing only\.\nPass every attached image/);
  // Cakupan wajah tidak membawa aturan busana proyek.
  assert.ok(!(await plan({ instruction: 'x' })).marks[0].composedPrompt.includes('Project style rules'));
});

test('galat 400 dan 404 sebelum apa pun dijalankan', async () => {
  const { afris } = seed.members;
  const send = (payload) => api('POST', marksRoute('/preview'), payload);
  const bad = async (payload, pattern, label) => {
    const { status, data } = await send(payload);
    assert.equal(status, 400, `${label}: ${JSON.stringify(data)}`);
    assert.match(data.error, pattern, label);
  };
  await bad(body({ box: { x: 300, y: 0, side: 120 } }), /keluar dari gambar/, 'kotak keluar di kanan');
  await bad(body({ box: { x: 0, y: 200, side: 120 } }), /keluar dari gambar/, 'kotak keluar di bawah');
  await bad(body({ box: { x: 1.5, y: 0, side: 120 } }), /bilangan bulat tidak negatif/, 'pecahan');
  await bad(body({ box: { x: -1, y: 0, side: 120 } }), /bilangan bulat tidak negatif/, 'negatif');
  await bad(body({ box: { x: '0', y: 0, side: 120 } }), /bilangan bulat tidak negatif/, 'teks');
  await bad(body({ box: null }), /bilangan bulat tidak negatif/, 'tanpa kotak');
  await bad(body({ box: { x: 0, y: 0, side: 119 } }), /terlalu kecil: 119 px, paling kecil 120 px/, 'di bawah batas');
  await bad(body({ box: { x: 0, y: 0, side: 151 } }), /terlalu besar: 151 px, paling besar 150 px/, 'di atas batas');
  await bad(body({ assetId: seed.style.id }), /hanya bisa ditujukan ke aset Karakter, Prop, Lokasi, atau Lainnya\. "Gaya MV" aset Gaya/, 'aset Gaya');
  await bad(body({ scope: 'body' }), /"face", "region", atau "object"/, 'cakupan');
  await bad(body({ instruction: 'x'.repeat(601) }), /maksimal 600 karakter/, 'instruksi panjang');
  await bad(body({ instruction: 7 }), /maksimal 600 karakter/, 'instruksi bukan teks');
  await bad(body({ assetId: 5 }), /Pilih karakter/, 'assetId bukan teks');
  await bad(body({ warna: 'merah' }), /Isian tanda tidak dikenal: warna/, 'isian tanda asing');
  await bad({ ...body(), lain: 1 }, /Isian tandai tidak dikenal: lain/, 'isian asing');
  await bad({ marks: body().marks }, /imageId/, 'tanpa imageId');
  await bad({ imageId: seed.images.source.id }, /1 tanda per kirim/, 'tanpa marks');
  await bad({ imageId: seed.images.source.id, marks: [] }, /1 tanda per kirim/, 'marks kosong');
  await bad({ imageId: seed.images.source.id, marks: [body().marks[0], body().marks[0]] }, /1 tanda per kirim/, 'dua tanda');
  await bad({ imageId: seed.images.source.id, marks: ['x'] }, /Tiap tanda harus berupa objek/, 'tanda bukan objek');
  // Kotak salah bentuk tetap 400 walau gambarnya tidak bisa dibaca ukurannya.
  await bad(body({ box: { x: 0, y: 0 } }, seed.images.jpeg.id), /bilangan bulat tidak negatif/, 'kotak salah bentuk di gambar JPEG');
  assert.equal((await preview({ instruction: 'x'.repeat(600) })).status, 200);

  assert.equal((await preview({ assetId: 'as_tidakada0000' })).status, 404);
  assert.equal((await preview({}, 'img_tidakada0000')).status, 404);
  assert.equal((await api('POST', inProject('/panels/pn_tidakada0000/marks/preview'), body())).status, 404);
  assert.equal((await api('POST', `/api/projects/pr_000000000000/panels/${seed.intro.id}/marks/preview`, body())).status, 404);
  assert.equal(calls().length, 0);
  assert.equal(afris.kind, 'character');
});

test('yang menahan kirim masuk problems: gambar bukan PNG yang didukung, Codex belum login, panel dengan job aktif', async () => {
  for (const [name, pattern] of [['jpeg', /JPEG, bukan PNG/], ['deep', /16-bit belum didukung/], ['small', /terlalu kecil untuk ditandai/], ['missing', /tidak ada di folder proyek/]]) {
    const item = await plan({}, seed.images[name].id);
    assert.match(item.problems[0], pattern, name);
    assert.deepEqual(item.image, { width: null, height: null }, name);
    assert.deepEqual([item.marks[0].crop, item.marks[0].feather, item.marks[0].composedPrompt], [null, null, null], name);
  }

  process.env.FAKE_CODEX_AUTH = 'logged-out';
  assert.match((await plan()).problems[0], /Codex belum login/);
  delete process.env.FAKE_CODEX_AUTH;
  process.env.STORYBOARD_CODEX_BIN = path.join(codexHome, 'tidak-ada-codex');
  assert.match((await plan()).problems[0], /Codex CLI tidak ditemukan/);
  process.env.STORYBOARD_CODEX_BIN = FAKE_CODEX;

  // Panel sedang membuat gambar lewat Generate biasa: tandai menunggu.
  process.env.FAKE_CODEX_MODE = 'slow';
  process.env.FAKE_CODEX_DELAY_MS = '10000';
  assert.equal((await api('POST', inProject('/generate'), { panelIds: [seed.intro.id] })).status, 200);
  assert.match((await plan()).problems[0], /Panel ini masih membuat gambar/);
  assert.equal((await api('POST', inProject(`/panels/${seed.intro.id}/cancel`))).status, 200);
  process.env.FAKE_CODEX_MODE = 'success';
  assert.deepEqual((await plan()).problems, []);

  // Job gagal yang masih bisa dilanjutkan tidak boleh tertimpa job tandai: pesanannya sudah dibayar.
  const chorus = { imageId: seed.images.topview.id, marks: [{ box: { x: 180, y: 75, side: 120 }, assetId: seed.members.afris.id }] };
  const blocked = await api('POST', marksRoute('/preview', seed.chorus), chorus);
  assert.equal(blocked.status, 200, JSON.stringify(blocked.data));
  assert.match(blocked.data.plan.problems[0], /pesanan Topview yang gambarnya belum tersalin/);
  const sent = await api('POST', marksRoute('', seed.chorus), { ...chorus, confirm: true, planSha: blocked.data.plan.planSha });
  assert.equal(sent.status, 400);
  assert.equal(calls().filter((call) => /marked part/.test(call.stdin)).length, 0);
});

test('planSha berubah bila kotak, karakter, cakupan, instruksi, atau berkas acuan berubah', async () => {
  const { afris, vinka } = seed.members;
  const sha = async (mark) => (await plan(mark)).planSha;
  const base = await sha();
  assert.equal(await sha(), base, 'permintaan yang sama, sha yang sama');
  const changed = {
    kotak: await sha({ box: { ...BOX, x: 101 } }),
    ukuran: await sha({ box: { ...BOX, side: 121 } }),
    karakter: await sha({ assetId: vinka.id }),
    cakupan: await sha({ scope: 'region' }),
    instruksi: await sha({ instruction: 'Senyum tipis.' }),
  };
  for (const [name, value] of Object.entries(changed)) assert.notEqual(value, base, name);
  assert.equal(new Set(Object.values(changed)).size, 5);

  // Detail wajah dihapus: acuan identitas berganti ke gambar utama, rencana lama tidak berlaku lagi.
  const removed = await api('DELETE', inProject(`/assets/${afris.id}/faces/${afris.faceImages[0].id}`));
  assert.equal(removed.status, 200, JSON.stringify(removed.data));
  const after = await plan();
  assert.notEqual(after.planSha, base);
  assert.equal(after.marks[0].inputs[1].kind, 'main');
});
