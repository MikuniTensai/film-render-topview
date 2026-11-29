// Tandai coretan lewat rute (docs/kontrak-tandai.md bagian 14): pratinjau, galat isian, kirim lewat Codex tiruan dan
// Topview tiruan sampai versi baru, planSha tanda kotak, dan bahan Claude. Server sungguhan; tidak ada Codex, Topview,
// atau Claude asli dan tidak ada kredit.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { assertFakeClaude, fakeCalls, useFakeClaude } from './claude-helper.mjs';
import { freePort } from './free-port.mjs';
import { decodePng, encodePng } from '../server/png.mjs';
import { maskCoverage, maskWeights } from '../server/mark-image.mjs';
import { seedMarkProject, solid } from './fixtures/tandai-proyek.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FAKE_CODEX = path.join(HERE, 'fake-codex.mjs');
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const ID = 'pr_7a0da1000031';
const COLOR = [200, 50, 10];
// Coretan di sekitar mata: batas goresan [140, 211) x [108, 133), kotak pelingkup { 116, 61, 120 }.
const EYES = { strokes: [{ points: [[150, 120], [175, 118], [200, 122]], radius: 10 }] };
const BOX = { x: 116, y: 61, side: 120 };
const CROP = { x: 98, y: 43, side: 156 };

let fake;
let app;
let dataDir;
let codexHome;
let codexLog;
let claudeLog;
let seed;
const realFetch = globalThis.fetch;

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json().catch(() => null) };
}
const inProject = (route = '') => `/api/projects/${ID}${route}`;
const marksRoute = (tail) => inProject(`/panels/${seed.intro.id}/marks${tail}`);
const panelOf = async () => (await api('GET', inProject())).data.scenes.flatMap((scene) => scene.panels).find((item) => item.id === seed.intro.id);
const codexCalls = () => (fs.existsSync(codexLog) ? fs.readFileSync(codexLog, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
const body = (mark = {}, model) => ({ imageId: seed.images.source.id, ...(model ? { model } : {}), marks: [{ mask: EYES, assetId: seed.members.afris.id, ...mark }] });
const preview = (mark, model) => api('POST', marksRoute('/preview'), body(mark, model));
const sha = (value) => crypto.createHash('sha256').update(value).digest('hex');

async function waitFor(predicate, label) {
  const deadline = Date.now() + 15_000;
  let last;
  while (Date.now() < deadline) {
    last = await panelOf();
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(`Menunggu "${label}" habis waktu. Terakhir: ${JSON.stringify(last?.job)}`);
}

/** Pratinjau, kirim dengan planSha-nya, lalu tunggu versi baru. */
async function markWith(model) {
  const count = (await panelOf()).images.length;
  const planned = await preview({}, model);
  assert.equal(planned.status, 200, JSON.stringify(planned.data));
  assert.deepEqual(planned.data.plan.problems, []);
  const sent = await api('POST', marksRoute(''), { ...body({}, model), confirm: true, planSha: planned.data.plan.planSha });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const done = await waitFor((panel) => !panel.job && panel.images.length === count + 1, `versi hasil tandai coretan (${model || 'codex'})`);
  return { job: sent.data.job, image: done.images.at(-1), plan: planned.data.plan };
}

/** Di luar coretan identik dengan gambar asal; bobot penuh = hasil tiruan; tepi di antara keduanya. */
function assertPastedInside(image) {
  const source = decodePng(fs.readFileSync(path.join(seed.dir, 'images', seed.images.source.file)));
  const after = decodePng(fs.readFileSync(path.join(seed.dir, 'images', image.file)));
  assert.deepEqual([after.width, after.height, after.channels], [source.width, source.height, source.channels]);
  const cover = maskCoverage(EYES, BOX);
  const weights = maskWeights(EYES, BOX, source.width, source.height);
  let [outside, full, edge] = [0, 0, 0];
  for (let y = 0; y < source.height; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      const at = (y * source.width + x) * 3;
      const local = x >= BOX.x && x < BOX.x + BOX.side && y >= BOX.y && y < BOX.y + BOX.side ? (y - BOX.y) * BOX.side + (x - BOX.x) : -1;
      const pixel = [...after.data.subarray(at, at + 3)];
      if (local < 0 || !cover[local]) {
        if (!after.data.subarray(at, at + 3).equals(source.data.subarray(at, at + 3))) outside += 1;
      } else if (weights[local] === 1) {
        assert.deepEqual(pixel, COLOR, `(${x}, ${y})`);
        full += 1;
      } else edge += 1;
    }
  }
  assert.equal(outside, 0, 'piksel berbeda di luar coretan (termasuk di dalam kotak)');
  assert.ok(full > 0 && edge > 0, `${full} penuh, ${edge} bergradasi`);
}

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-tandai-coretan-'));
  codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-tandai-coretan-home-'));
  codexLog = path.join(codexHome, 'panggilan.jsonl');
  claudeLog = path.join(codexHome, 'claude.jsonl');
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  seed = seedMarkProject(dataDir, ID);
  fs.writeFileSync(path.join(codexHome, 'hasil-1254.png'), encodePng(solid(1254, 1254, COLOR)));
  Object.assign(process.env, {
    STORYBOARD_DATA_DIR: dataDir,
    STORYBOARD_PORT: String(PORT),
    STORYBOARD_MCP_URL: fake.url,
    STORYBOARD_POLL_MS: '30',
    STORYBOARD_CODEX_BIN: FAKE_CODEX,
    CODEX_HOME: codexHome,
    FAKE_CODEX_LOG: codexLog,
    FAKE_CODEX_MODE: 'success',
    FAKE_CODEX_RESULT: path.join(codexHome, 'hasil-1254.png'),
    FAKE_CLAUDE_LOG: claudeLog,
  });
  useFakeClaude();
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(DOWNLOAD_HOST)) return Promise.resolve(new Response(encodePng(solid(1024, 1024, COLOR)), { status: 200, headers: { 'Content-Type': 'image/png' } }));
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    return realFetch(input, init);
  };
  app = await import('../server/index.mjs');
  await app.ready;
  // Gambar asal 400 x 300 tanpa bar: aturan "di luar coretan tidak berubah" diperiksa pada gambar sebelum bar.
  await api('PATCH', inProject('/settings'), { cinemaBars: false });
});

after(async () => {
  globalThis.fetch = realFetch;
  for (const key of ['FAKE_CODEX_MODE', 'FAKE_CODEX_RESULT', 'FAKE_CODEX_LOG', 'FAKE_CLAUDE_OUTPUT', 'FAKE_CLAUDE_LOG']) delete process.env[key];
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(codexHome, { recursive: true, force: true });
});

test('penjaga: Codex, Topview, dan Claude tiruan', () => {
  assert.equal(path.resolve(process.env.STORYBOARD_CODEX_BIN), FAKE_CODEX);
  assert.equal(process.env.STORYBOARD_MCP_URL, fake.url);
  assertFakeClaude();
});

test('pratinjau Codex dengan coretan: kotak dihitung server, petunjuk area lampiran terakhir, kalimat area coretan', async () => {
  const { status, data } = await preview();
  assert.equal(status, 200, JSON.stringify(data));
  const { plan } = data;
  assert.deepEqual(plan.problems, []);
  const [mark] = plan.marks;
  assert.deepEqual(mark.box, BOX);
  assert.deepEqual(mark.crop, CROP);
  assert.deepEqual(mark.mask, EYES);
  assert.equal(mark.feather, 6);
  assert.deepEqual(mark.inputs.map((item) => item.role), ['crop', 'identity', 'mask']);
  assert.equal(mark.inputs[2].file, undefined, 'petunjuk area dibuat saat job berjalan');
  const lines = mark.composedPrompt.split('\n');
  assert.equal(lines[0], 'Edit attachment 1. The person to edit is "Afris": the one whose face is at the square area from 12% to 88% of the width and from 12% to 88% of the height of attachment 1. The rest of attachment 1 is surrounding context.');
  assert.equal(
    lines[1],
    'Only the brushed part of attachment 1 may change: the brushed strokes lie from 27% to 72% of the width and from 42% to 58% of the height of attachment 1, and attachment 3 shows them in white. Change only what the strokes cover; everything outside the strokes stays exactly as in attachment 1, also inside the square area.',
  );
  assert.match(lines[2], /^Replace only the face of that person/);
  assert.match(mark.prompt, /\n3\. Edit area guide: a black-and-white mask of attachment 1 at the same framing, white where the brushed strokes are\./);

  // Tanda kotak dengan kotak yang sama: rencana lain, dan planSha-nya masih rumus lama (tanpa coretan).
  const boxed = (await api('POST', marksRoute('/preview'), { imageId: seed.images.source.id, marks: [{ box: BOX, assetId: seed.members.afris.id }] })).data.plan;
  assert.notEqual(boxed.planSha, plan.planSha);
  assert.equal('mask' in boxed.marks[0], false);
  assert.deepEqual(boxed.marks[0].inputs.map((item) => item.role), ['crop', 'identity']);
  assert.equal(boxed.marks[0].feather, 8);
  assert.match(boxed.marks[0].composedPrompt, /^Edit attachment 1\. The person to edit is "Afris": the one whose head is inside the square area/);
  assert.doesNotMatch(boxed.marks[0].composedPrompt, /brushed/);
  const old = sha(
    JSON.stringify([
      boxed.imageId,
      seed.images.source.file,
      boxed.marks.map((item) => [item.box, item.crop, item.assetId, item.scope, item.inputs.map((input) => input.file ?? null), item.composedPrompt]),
    ]),
  );
  assert.equal(boxed.planSha, old, 'planSha tanda kotak memakai rumus sebelum coretan');

  // Coretan lain dengan kotak yang sama: planSha ikut berubah.
  const other = (await preview({ mask: { strokes: [...EYES.strokes, { points: [[175, 118]], radius: 8, erase: true }] } })).data.plan;
  assert.deepEqual(other.marks[0].box, BOX);
  assert.notEqual(other.planSha, plan.planSha);
});

test('galat isian coretan: 400 sebelum Codex atau Topview ditanya', async () => {
  const before = { codex: codexCalls().length, topview: fake.state.calls.length };
  const cases = [
    [{ box: BOX }, /Tanda coretan tidak membawa box/],
    [{ mask: { strokes: [] } }, /Coretan tanda kosong\. Coret dulu/],
    [{ mask: { strokes: [{ points: [[150, 120]], radius: 4 }] } }, /Jari-jari kuas harus bilangan bulat 8 sampai 96 px/],
    [{ mask: { strokes: [{ points: [[150, 120]], radius: 10, warna: 'merah' }] } }, /Coretan tanda harus berisi strokes/],
    [{ mask: { strokes: [{ points: [[400, 120]], radius: 10 }] } }, /keluar dari gambar/],
    [{ mask: { strokes: [{ points: [[10, 10], [300, 10]], radius: 8 }] } }, /terlalu lebar: 307 px, paling besar 150 px/],
    [{ mask: { strokes: [{ points: [[150, 120]], radius: 10, erase: true }] } }, /hanya berisi penghapus/],
    [{ mask: { strokes: [{ points: [[150, 120]], radius: 10 }, { points: [[150, 120]], radius: 30, erase: true }] } }, /kosong: semua goresan kuas sudah terhapus/],
  ];
  for (const [mark, pattern] of cases) {
    const { status, data } = await preview(mark);
    assert.equal(status, 400, JSON.stringify(mark));
    assert.match(data.error, pattern);
  }
  const sent = await api('POST', marksRoute(''), { ...body({ mask: { strokes: [] } }), confirm: true, planSha: 'x' });
  assert.equal(sent.status, 400);
  assert.equal(codexCalls().length, before.codex);
  assert.equal(fake.state.calls.length, before.topview);
});

test('alur Codex: petunjuk area jadi lampiran ketiga, hanya area coretan yang ditempel, rekaman membawa coretan', async () => {
  const { job, image } = await markWith(undefined);
  assert.deepEqual(job.marks[0].mask, EYES);
  assert.deepEqual(job.marks[0].attachments.map((item) => item.role), ['identity', 'mask']);

  const [call] = codexCalls();
  assert.equal(call.images.length, 3);
  assert.equal(path.basename(call.images[0]), 'potongan.png');
  assert.equal(path.basename(call.images[2]), 'area-coretan.png');
  assert.equal(path.dirname(call.images[2]), path.dirname(call.images[0]), 'satu folder masukan sementara');
  assert.deepEqual(call.sizes[2], [1024, 1024]);
  assert.ok(!fs.existsSync(path.dirname(call.images[2])), 'folder masukan dibuang');
  assert.match(call.stdin, /\n3\. Edit area guide: a black-and-white mask/);

  const [record] = image.mark.marks;
  assert.deepEqual(record.mask, EYES);
  assert.deepEqual(record.box, BOX);
  assert.equal(record.feather, 6);
  assert.deepEqual(record.references.map((item) => item.role), ['identity', 'mask']);
  assert.ok(record.seam.max > 0 && record.seam.max <= 255);
  assertPastedInside(image);
});

test('alur Topview: tanpa lampiran petunjuk (hanya kalimat), unggah 2 gambar, hanya area coretan yang ditempel', async () => {
  const uploads = fake.state.uploads;
  const planned = (await preview({}, 'gpt-image-2')).data.plan;
  assert.deepEqual(planned.problems, []);
  assert.deepEqual(planned.marks[0].inputs.map((item) => item.role), ['crop', 'identity']);
  assert.match(planned.marks[0].prompt, /Only the brushed part of image 1 may change: the brushed strokes lie from 27% to 72% of the width/);
  assert.doesNotMatch(planned.marks[0].prompt, /shows them in white|attachment/);
  assert.equal(fake.callsTo('topview_estimate_task_credits').at(-1).args.req.inputImageCount, 2);

  const { image } = await markWith('gpt-image-2');
  assert.equal(fake.state.uploads, uploads + 2, 'potongan dan detail wajah, tanpa petunjuk area');
  const [record] = image.mark.marks;
  assert.equal(record.engine, 'topview');
  assert.deepEqual(record.mask, EYES);
  assert.match(record.prompt, /Only the brushed part of image 1 may change/);
  assertPastedInside(image);
});

test('Claude mark-text: bahan menyebut coretan dan letak relatifnya; tanpa coretan bahannya tetap', async () => {
  process.env.FAKE_CLAUDE_OUTPUT = JSON.stringify({ text: 'Keep the eye shape soft.' });
  const write = (extra) => api('POST', inProject('/claude/mark-text'), { panelId: seed.intro.id, imageId: seed.images.source.id, assetId: seed.members.afris.id, ...extra });
  const waitJob = async (id) => {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      const { data } = await api('GET', `/api/claude/jobs/${id}`);
      if (data.job.status !== 'running') return data.job;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    throw new Error('job Claude tidak selesai');
  };

  let started = await write({ mask: EYES });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  assert.equal((await waitJob(started.data.job.id)).status, 'done');
  let call = fakeCalls(claudeLog).at(-1);
  // Satu goresan mendatar 71 x 25 px di tengah kotak { 116, 61, 120 }; pusat kotak (176, 121) di tengah gambar 400 x 300.
  assert.match(
    call.stdin,
    /\nBentuk tanda: coretan kuas, 1 goresan di bagian tengah kotak tanda, sebarannya melebar mendatar, menutupi sekitar 9% kotak\. Kotak tanda ada di tengah gambar\.\nCatatan pengguna:/,
  );
  assert.ok(call.stdin.includes('jangan menebak bagian wajah atau tubuh dari letak coretan'));
  assert.doesNotMatch(call.stdin, /"points"|\[\[150/);

  // Goresan lain di kiri atas: kotak { 104, 38, 120 }. Pusat goresan itu (125,5; 70,5) di sepertiga kiri dan atas
  // kotak, pusat goresan mata (175,5; 120,5) di sepertiga tengah dan bawah; pusat kotak (164, 98) di sepertiga atas gambar.
  // Penghapus jauh di luar kotak tidak dihitung goresan.
  started = await write({ mask: { strokes: [{ points: [[125, 70]], radius: 8 }, ...EYES.strokes, { points: [[300, 290]], radius: 8, erase: true }] } });
  await waitJob(started.data.job.id);
  call = fakeCalls(claudeLog).at(-1);
  assert.match(call.stdin, /\nBentuk tanda: coretan kuas, 2 goresan di bagian atas kiri, bawah kotak tanda, sebarannya membulat, menutupi sekitar 11% kotak\. Kotak tanda ada di atas gambar\.\n/);

  started = await write({});
  await waitJob(started.data.job.id);
  call = fakeCalls(claudeLog).at(-1);
  assert.doesNotMatch(call.stdin, /Bentuk tanda|coretan/);

  assert.equal((await write({ mask: { strokes: [] } })).status, 400);
  assert.equal((await write({ mask: { strokes: [{ points: [[10, 10], [300, 10]], radius: 8 }] } })).status, 400);
});
