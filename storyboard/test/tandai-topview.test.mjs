// Tandai lewat model gambar Topview (docs/kontrak-tandai.md bagian 13): pratinjau dengan perkiraan, kirim, unggah
// potongan dan acuan, submit, refresh, unduh, tempel; penolakan "Please subscribe to generate."; batas acuan; hasil
// yang tidak bisa ditempel. Server sungguhan dan MCP Topview tiruan (test/fake-topview.mjs): tidak ada kredit asli.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { decodePng, encodePng } from '../server/png.mjs';
import { JPEG, changedOutside, seedMarkProject, solid } from './fixtures/tandai-proyek.mjs';
import { markBody, markCostText, markFailure, markModels, pickMarkModel } from '../public/js/tandai.js';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const ID = 'pr_7a0da1000021';
const BOX = { x: 100, y: 80, side: 120 };
const COLOR = [200, 50, 10];
// Model tiruan yang menerima paling banyak 2 gambar: cukup untuk potongan dan wajah, tidak untuk busana.
const NARROW = 'edit-sempit';

let fake;
let app;
let dataDir;
let seed;
let download = { bytes: encodePng(solid(1024, 1024, COLOR)), type: 'image/png' };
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
const submits = () => fake.callsTo('submit_topview_canvas_generation_task');
const body = (model, mark = {}) => ({ imageId: seed.images.source.id, model, marks: [{ box: BOX, assetId: seed.members.afris.id, ...mark }] });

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

/** Pratinjau lalu kirim dengan planSha-nya, seperti tombol Kirim di dialog konfirmasi. */
async function send(model, mark) {
  const preview = await api('POST', marksRoute('/preview'), body(model, mark));
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  assert.deepEqual(preview.data.plan.problems, []);
  return api('POST', marksRoute(''), { ...body(model, mark), confirm: true, planSha: preview.data.plan.planSha });
}

before(async () => {
  fake = await startFakeTopview();
  fake.state.models.push({
    taskType: 'image_edit',
    mediaType: 'image',
    model: NARROW,
    displayName: 'Edit Sempit',
    defaults: {},
    requiredParameters: ['aspectRatio'],
    parameterEnums: { aspectRatio: ['1:1', '16:9'] },
    inputRoles: [{ role: 'reference_image', mediaKinds: ['image'], min: 1, max: 2 }],
  });
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-tandai-topview-'));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  seed = seedMarkProject(dataDir, ID);
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  // Codex tidak boleh dipanggil di tes ini: bin yang tidak ada membuat jalur Codex gagal, bukan berjalan.
  process.env.STORYBOARD_CODEX_BIN = path.join(dataDir, 'tidak-ada-codex');
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(DOWNLOAD_HOST)) return Promise.resolve(new Response(download.bytes, { status: 200, headers: { 'Content-Type': download.type } }));
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    return realFetch(input, init);
  };
  app = await import('../server/index.mjs');
  await app.ready;
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('pratinjau Topview: model dan batas acuan dari capabilities, rasio 1:1, token acuan, perkiraan dan saldo; tidak ada unggah atau submit', async () => {
  const { status, data } = await api('POST', marksRoute('/preview'), body('gpt-image-2'));
  assert.equal(status, 200, JSON.stringify(data));
  const { plan } = data;
  assert.deepEqual(plan.problems, []);
  assert.equal(plan.engine, 'topview');
  assert.equal(plan.model, 'gpt-image-2');
  assert.equal(plan.modelName, 'GPT Image 2');
  assert.equal(plan.taskType, 'image_edit');
  assert.equal(plan.parameters.aspectRatio, '1:1');
  assert.equal(plan.referenceMax, 16);
  assert.equal(plan.costEstimate.credits, 0.4);
  assert.equal(plan.estimate, 0.4);
  assert.equal(plan.balance, 10);
  const [mark] = plan.marks;
  assert.deepEqual(mark.inputs.map((item) => item.role), ['crop', 'identity']);
  // Satu penanda per gambar; sebutan berikutnya "image N", bukan "attachment N".
  assert.equal(mark.prompt.match(/<<@ref1>>/g).length, 1);
  assert.equal(mark.prompt.match(/<<@ref2>>/g).length, 1);
  assert.doesNotMatch(mark.prompt, /attachment/);
  assert.match(mark.prompt, /^Reference images, in input order:\nimage 1 <<@ref1>>: The image to edit/);
  assert.match(mark.prompt, /Edit image 1\./);
  assert.ok(plan.notes.some((note) => /kredit Topview/.test(note)));
  assert.equal(fake.state.uploads, 0);
  assert.equal(submits().length, 0);
  assert.equal(fake.callsTo('topview_estimate_task_credits').at(-1).args.req.inputImageCount, 2);

  // Rencana Codex tetap tanpa biaya dan tanpa panggilan Topview baru.
  const before = fake.state.calls.length;
  const codex = (await api('POST', marksRoute('/preview'), body(undefined))).data.plan;
  assert.equal(codex.engine, 'codex');
  assert.equal(codex.estimate, null);
  assert.equal(fake.state.calls.length, before);
});

test('model yang tidak bisa dipakai masuk problems; model bukan teks 400', async () => {
  const plain = (await api('POST', marksRoute('/preview'), body('imagen-4'))).data.plan;
  assert.match(plain.problems.join(' '), /Imagen 4 tidak bisa mengedit gambar dengan acuan/);
  assert.equal(plain.estimate, null);
  const unknown = (await api('POST', marksRoute('/preview'), body('model-hilang'))).data.plan;
  assert.match(unknown.problems.join(' '), /Model "model-hilang" tidak ada di daftar model gambar Topview/);
  const bad = await api('POST', marksRoute('/preview'), body(42));
  assert.equal(bad.status, 400);
  assert.equal(submits().length, 0);
});

test('batas acuan dari capabilities: wajah (2 gambar) lolos, wajah dan busana (3 gambar) ditahan', async () => {
  const face = (await api('POST', marksRoute('/preview'), body(NARROW))).data.plan;
  assert.deepEqual(face.problems, []);
  assert.equal(face.referenceMax, 2);
  const region = (await api('POST', marksRoute('/preview'), body(NARROW, { scope: 'region' }))).data.plan;
  assert.equal(region.marks[0].inputs.length, 3);
  assert.match(region.problems.join(' '), /mengirim 3 gambar \(potongan dan 2 acuan\), Edit Sempit menerima paling banyak 2/);
  const sent = await api('POST', marksRoute(''), { ...body(NARROW, { scope: 'region' }), confirm: true, planSha: region.planSha });
  assert.equal(sent.status, 400);
  assert.equal(submits().length, 0);
});

test('tanpa confirm 400 dan planSha lama 409: tidak ada unggah atau submit', async () => {
  const noConfirm = await api('POST', marksRoute(''), body('gpt-image-2'));
  assert.equal(noConfirm.status, 400);
  const stale = await api('POST', marksRoute(''), { ...body('gpt-image-2'), confirm: true, planSha: 'lama' });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.code, 'plan-changed');
  assert.equal(fake.state.uploads, 0);
  assert.equal(submits().length, 0);
});

test('alur lengkap: unggah potongan dan acuan, submit image_edit bertoken, refresh, unduh, tempel; versi baru tidak aktif, di luar kotak 0 piksel berbeda', async () => {
  const before = await panelOf();
  const credit = fake.state.credit;
  const sent = await send('gpt-image-2');
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  assert.equal(sent.data.job.engine, 'topview');
  assert.equal(sent.data.job.canvasId, 'canvas_a');
  assert.equal(sent.data.job.costEstimate.credits, 0.4);
  const done = await waitFor((panel) => !panel.job && panel.images.length === before.images.length + 1, 'versi hasil tandai Topview');

  assert.equal(fake.state.uploads, 2, 'potongan dan detail wajah');
  const [submit] = submits();
  assert.equal(submit.args.taskType, 'image_edit');
  assert.equal(submit.args.model, 'gpt-image-2');
  assert.equal(submit.args.parameters.aspectRatio, '1:1');
  assert.equal(submit.args.inputs.length, 2);
  assert.ok(submit.args.inputs.every((input) => input.role === 'reference_image' && input.source.kind === 'canvas_node' && input.mention.shortCode));
  assert.doesNotMatch(submit.args.prompt, /<<@ref/);
  for (const input of submit.args.inputs) assert.equal(submit.args.prompt.split(`<<@${input.mention.shortCode}>>`).length, 2);
  const media = fake.callsTo('create_topview_canvas_media_node').map((call) => call.args);
  assert.match(media[0].title, /potongan tandai/);
  assert.equal(media[0].mimeType, 'image/png');
  assert.equal(media[1].mimeType, 'image/jpeg', 'detail wajah fixture berupa JPEG');

  assert.equal(done.activeImageId, before.activeImageId);
  const image = done.images.at(-1);
  assert.equal(image.model, 'gpt-image-2');
  assert.equal(image.modelName, 'GPT Image 2');
  assert.equal(image.taskType, 'mark');
  assert.equal(image.nodeId, null);
  assert.equal(image.cost.estimate.credits, 0.4);
  assert.deepEqual([image.cost.actual.status, image.cost.actual.credits], ['confirmed', 0.2]);
  assert.equal(image.mark.decision, null);
  assert.equal(image.mark.fromImageId, seed.images.source.id);
  const [record] = image.mark.marks;
  assert.equal(record.engine, 'topview');
  const [refresh] = fake.callsTo('refresh_topview_canvas_generation_task');
  assert.deepEqual([record.nodeId, record.taskId], [refresh.args.nodeId, refresh.args.taskId]);
  assert.equal(record.id, sent.data.job.marks[0].id);
  assert.equal(record.inputNodeIds.length, 2);
  assert.equal(record.prompt, submit.args.prompt);
  assert.deepEqual(record.references.map((item) => item.role), ['identity']);
  assert.deepEqual(record.resultSize, { width: 1024, height: 1024 });
  assert.ok(fs.existsSync(path.join(seed.dir, 'marks', record.cropFile)));
  assert.ok(fs.existsSync(path.join(seed.dir, 'marks', record.resultFile)));

  const source = decodePng(fs.readFileSync(path.join(seed.dir, 'images', seed.images.source.file)));
  const after = decodePng(fs.readFileSync(path.join(seed.dir, 'images', image.file)));
  assert.deepEqual([after.width, after.height], [source.width, source.height]);
  assert.equal(changedOutside(source, after, BOX), 0);
  assert.equal(fake.state.credit, Math.round((credit - 0.2) * 100) / 100);
});

test('"Please subscribe to generate.": job gagal di tahap submit apa adanya, tanpa task dan tanpa potongan kredit', async () => {
  fake.state.subscribed = false;
  try {
    const before = await panelOf();
    const credit = fake.state.credit;
    const tasks = fake.state.tasks.size;
    const sent = await send('gpt-image-2');
    assert.equal(sent.status, 200, JSON.stringify(sent.data));
    const failed = await waitFor((panel) => panel.job?.status === 'failed', 'penolakan langganan');
    assert.equal(failed.job.engine, 'topview');
    assert.equal(failed.job.stage, 'submit');
    assert.equal(failed.job.error, 'Please subscribe to generate.');
    assert.equal(failed.images.length, before.images.length);
    assert.equal(fake.state.tasks.size, tasks);
    assert.equal(fake.state.credit, credit);
    const shown = markFailure(failed.job);
    assert.match(shown.title, /belum berlangganan/);
    assert.match(shown.hint, /kredit tidak terpotong/);
    assert.equal(shown.retry, false);
  } finally {
    fake.state.subscribed = true;
  }
});

test('hasil yang tidak bisa ditempel (tidak persegi, JPEG): gagal di tahap mark, hasil disimpan di trash/', async () => {
  const cases = [
    { bytes: encodePng(solid(1024, 800, COLOR)), type: 'image/png', code: 'not-square', pattern: /^Hasil Topview tidak persegi \(1024 x 800\), jadi tidak bisa ditempel ke kotak tanda\. Hasil Topview disimpan di trash\/(mk_[0-9a-f]{12}-hasil-ditolak\.png)\.$/ },
    { bytes: JPEG, type: 'image/jpeg', code: 'not-png', pattern: /^Hasil Topview bukan PNG, jadi tidak ditempel\. Hasil Topview disimpan di trash\/(mk_[0-9a-f]{12}-hasil-ditolak\.jpg)\.$/ },
  ];
  try {
    for (const item of cases) {
      download = item;
      const before = await panelOf();
      const sent = await send('gpt-image-2');
      assert.equal(sent.status, 200, JSON.stringify(sent.data));
      const failed = await waitFor((panel) => panel.job?.status === 'failed' && panel.job.errorCode === item.code, item.code);
      assert.equal(failed.job.stage, 'mark');
      const [, kept] = item.pattern.exec(failed.job.error) || [];
      assert.ok(kept, failed.job.error);
      assert.ok(fs.existsSync(path.join(seed.dir, 'trash', kept)));
      assert.equal(failed.images.length, before.images.length);
      assert.match(markFailure(failed.job).hint, /tetap memakai kredit Topview/);
    }
  } finally {
    download = { bytes: encodePng(solid(1024, 1024, COLOR)), type: 'image/png' };
  }
});

test('pilihan terakhir disimpan di pengaturan proyek (markModel); kosong berarti Codex', async () => {
  const saved = await api('PATCH', inProject('/settings'), { markModel: 'gpt-image-2' });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.markModel, 'gpt-image-2');
  const cleared = await api('PATCH', inProject('/settings'), { markModel: '  ' });
  assert.equal(cleared.data.markModel, null);
});

test('logika layar: model yang bisa dipakai, pilihan model, badan kirim, kalimat biaya, kegagalan Topview', () => {
  const list = [
    { model: 'a', displayName: 'A', tasks: { text_to_image: { roles: [] } } },
    { model: 'b', displayName: 'B', tasks: { image_edit: { roles: [{ role: 'reference_image', min: 1, max: 10 }] } } },
    { model: 'c', displayName: 'C', preferred: true, tasks: { image_edit: { roles: [{ role: 'reference_image', min: 1, max: 16 }] } } },
  ];
  const usable = markModels(list);
  assert.deepEqual(usable.map((item) => [item.model, item.referenceMax]), [['b', 10], ['c', 16]]);
  assert.equal(pickMarkModel('b', usable), 'b');
  assert.equal(pickMarkModel('hilang', usable), 'c');
  assert.equal(pickMarkModel(null, []), null);

  const mark = { box: BOX, assetId: 'as_1', target: 'character', withOutfit: false, instruction: ' x ' };
  assert.equal('model' in markBody('img_1', mark), false, 'badan Codex sama dengan sebelum ada pilihan mesin');
  assert.equal(markBody('img_1', mark, 'c').model, 'c');
  assert.equal(markCostText({ estimate: 0.4, balance: 10 }), 'Perkiraan 0,4 kredit, saldo 10 kredit.');
  assert.equal(markCostText({ estimate: null, balance: null }), 'Perkiraan biaya belum terbaca.');

  const paid = markFailure({ engine: 'topview', stage: 'poll', nodeId: 'node_1', taskId: 'task_1', error: 'x' });
  assert.deepEqual([paid.retry, paid.resume], [false, true]);
  assert.equal(markFailure({ engine: 'topview', stage: 'mark', errorCode: 'reference-missing', error: 'x' }).retry, true);
  assert.equal(markFailure({ engine: 'topview', stage: 'mark', errorCode: 'source-missing', error: 'x' }).retry, false);
});
