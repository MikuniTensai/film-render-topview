// Uji serang Vinka 29 Nov 2026 untuk Tandai coretan lewat rute (kontrak-tandai.md bagian 14): `mask: null` sama dengan
// tanda kotak lama, coretan pada gambar yang tidak terbaca, bahan Claude dengan coretan tak sah, dan server yang
// terblok selama coretan besar dihitung. Server sungguhan; Codex, Topview, dan Claude tiruan, tanpa kredit.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeTopview } from './fake-topview.mjs';
import { assertFakeClaude, fakeCalls, useFakeClaude } from './claude-helper.mjs';
import { freePort } from './free-port.mjs';
import { seedMarkProject } from './fixtures/tandai-proyek.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FAKE_CODEX = path.join(HERE, 'fake-codex.mjs');
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const ID = 'pr_7a0da1000041';
const EYES = { strokes: [{ points: [[150, 120], [175, 118], [200, 122]], radius: 10 }] };

let fake;
let app;
let dataDir;
let codexHome;
let claudeLog;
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
const previewOn = (imageId, mark) => api('POST', inProject(`/panels/${seed.intro.id}/marks/preview`), { imageId, marks: [{ assetId: seed.members.afris.id, ...mark }] });

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-vinka-coretan-'));
  codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-vinka-coretan-home-'));
  claudeLog = path.join(codexHome, 'claude.jsonl');
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  seed = seedMarkProject(dataDir, ID);
  Object.assign(process.env, {
    STORYBOARD_DATA_DIR: dataDir,
    STORYBOARD_PORT: String(PORT),
    STORYBOARD_MCP_URL: fake.url,
    STORYBOARD_CODEX_BIN: FAKE_CODEX,
    CODEX_HOME: codexHome,
    FAKE_CODEX_MODE: 'success',
    FAKE_CLAUDE_LOG: claudeLog,
  });
  useFakeClaude();
  app = await import('../server/index.mjs');
  await app.ready;
  await api('PATCH', inProject('/settings'), { cinemaBars: false });
});

after(async () => {
  for (const key of ['FAKE_CODEX_MODE', 'FAKE_CLAUDE_LOG']) delete process.env[key];
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.rmSync(codexHome, { recursive: true, force: true });
});

test('V-A0 penjaga: Codex, Topview, dan Claude tiruan', () => {
  assert.equal(path.resolve(process.env.STORYBOARD_CODEX_BIN), FAKE_CODEX);
  assert.equal(process.env.STORYBOARD_MCP_URL, fake.url);
  assertFakeClaude();
});

test('V-A1 data lama: tanda kotak dengan mask: null = tanda kotak tanpa kunci mask (rencana dan planSha sama)', async () => {
  const box = { x: 116, y: 61, side: 120 };
  const plain = await previewOn(seed.images.source.id, { box });
  const nulled = await previewOn(seed.images.source.id, { box, mask: null });
  assert.equal(plain.status, 200, JSON.stringify(plain.data));
  assert.equal(nulled.status, 200, JSON.stringify(nulled.data));
  assert.equal(nulled.data.plan.planSha, plain.data.plan.planSha);
  assert.equal('mask' in nulled.data.plan.marks[0], false);
});

test('V-A2 coretan di gambar asal yang tidak terbaca (JPEG, 16-bit) tidak membuat 500', async () => {
  for (const image of [seed.images.jpeg, seed.images.deep]) {
    const { status, data } = await previewOn(image.id, { mask: EYES });
    assert.notEqual(status, 500, `${image.file}: ${JSON.stringify(data)}`);
    if (status === 200) assert.ok(data.plan.problems.length, JSON.stringify(data.plan));
  }
});

test('V-A3 coretan di tepi kanan bawah gambar 400 x 300: sah dan kotaknya di dalam gambar; satu piksel di luar ditolak', async () => {
  const edge = await previewOn(seed.images.source.id, { mask: { strokes: [{ points: [[399, 299]], radius: 10 }] } });
  assert.equal(edge.status, 200, JSON.stringify(edge.data));
  const { box, crop } = edge.data.plan.marks[0];
  assert.deepEqual(box, { x: 280, y: 180, side: 120 });
  assert.ok(crop.x + crop.side <= 400 && crop.y + crop.side <= 300, JSON.stringify(crop));
  const out = await previewOn(seed.images.source.id, { mask: { strokes: [{ points: [[400, 100]], radius: 10 }] } });
  assert.equal(out.status, 400);
  assert.equal(out.data.error, 'Coretan tanda keluar dari gambar.');
});

test('V-A4 Claude mark-text: coretan yang seluruhnya terhapus atau keluar gambar ditolak 400 sebelum Claude dipanggil', async () => {
  const before = fakeCalls(claudeLog).length;
  const write = (mask) => api('POST', inProject('/claude/mark-text'), { panelId: seed.intro.id, imageId: seed.images.source.id, assetId: seed.members.afris.id, mask });
  const erased = await write({ strokes: [{ points: [[150, 120]], radius: 10 }, { points: [[150, 120]], radius: 30, erase: true }] });
  assert.equal(erased.status, 400);
  assert.match(erased.data.error, /kosong: semua goresan kuas sudah terhapus/);
  const outside = await write({ strokes: [{ points: [[400, 10]], radius: 10 }] });
  assert.equal(outside.status, 400);
  assert.equal(outside.data.error, 'Coretan tanda keluar dari gambar.');
  assert.equal(fakeCalls(claudeLog).length, before);
});

// Coretan sah terbesar untuk gambar 400 x 300 (sisi kotak paling besar 150): 4000 titik jari-jari 69. Pratinjau dihitung
// sinkron, jadi permintaan lain (di sini GET proyek, di layar semua panggilan API) menunggu sampai selesai.
test('V-A5 selama pratinjau coretan besar dihitung, server tetap menjawab permintaan lain di bawah 1 detik', async () => {
  const strokes = Array.from({ length: 100 }, (_, s) => ({ points: Array.from({ length: 40 }, (_, k) => [150 + ((k * 7 + s * 3) % 10), 120 + ((k * 5 + s) % 10)]), radius: 69 }));
  let settled = false;
  const heavy = previewOn(seed.images.source.id, { mask: { strokes } }).finally(() => {
    settled = true;
  });
  // GET proyek berulang selama pratinjau berjalan; yang dicatat jeda terlama satu GET.
  let longest = 0;
  while (!settled) {
    const started = performance.now();
    await api('GET', inProject());
    longest = Math.max(longest, performance.now() - started);
  }
  const result = await heavy;
  assert.equal(result.status, 200, JSON.stringify(result.data).slice(0, 300));
  assert.ok(longest < 1000, `GET proyek terlama menunggu ${Math.round(longest)} ms`);
});
