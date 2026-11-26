// Isi Style, Tema, dan Tag dengan Claude (POST claude/music-style), docs/kontrak-musik.md bagian 4.9. Server sungguhan,
// `claude` tiruan, MCP Topview tiruan (hanya konfigurasi model musik). Tidak ada panggilan Claude atau Topview asli.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertFakeClaude, fakeCalls, useFakeClaude } from './claude-helper.mjs';
import { startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { greatToGrowV7 } from './fixtures/proyek-gtg.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const ID = 'pr_d1d1d1d1d1d1';
const fixture = greatToGrowV7(ID);
const [afris, vinka] = fixture.assets;
const NAMES = /\b(Afris|Vinka|lila|Fara|Kay)\b/i;

let fake;
let app;
let dataDir;
let logFile;
// Modul server dimuat sesudah STORYBOARD_DATA_DIR diisi, supaya config.mjs tidak menunjuk data asli.
let musicStyleFromClaude;
let stylesToSend;

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const inProject = (route = '') => `/api/projects/${ID}${route}`;
const write = (body = {}) => api('POST', inProject('/claude/music-style'), body);
const musicDraft = async () => (await api('GET', inProject('/music'))).data.music.draft;

async function waitJob(jobId) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const { data } = await api('GET', `/api/claude/jobs/${jobId}`);
    if (data.job.status !== 'running') return data.job;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(`job ${jobId} tidak selesai`);
}

async function run(output, body) {
  process.env.FAKE_CLAUDE_OUTPUT = JSON.stringify(output);
  const { status, data } = await write(body);
  assert.equal(status, 200, JSON.stringify(data));
  assert.equal(data.job.kind, 'music-style');
  return waitJob(data.job.id);
}

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-style-claude-'));
  logFile = path.join(dataDir, 'fake-calls.jsonl');
  fs.mkdirSync(path.join(dataDir, 'projects', ID), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'projects', ID, 'project.json'), JSON.stringify(fixture, null, 2));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.FAKE_CLAUDE_LOG = logFile;
  process.env.FAKE_CLAUDE_MODES = 'success';
  useFakeClaude();
  app = await import('../server/index.mjs');
  await app.ready;
  ({ musicStyleFromClaude } = await import('../server/claude-content.mjs'));
  ({ stylesToSend } = await import('../server/music-topview.mjs'));
});

after(async () => {
  delete process.env.FAKE_CLAUDE_OUTPUT;
  delete process.env.FAKE_CLAUDE_MODES;
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('perapian jawaban: tag dirapikan seperti draf, tag dibuang dari belakang sampai muat, nama dan koma ditolak', () => {
  const characters = [{ name: 'Kay' }, { name: 'Afris' }];
  const ok = musicStyleFromClaude(
    { styles: '  K-pop, 124 BPM  ', theme: 'Grow  together\n every day', tags: ['upbeat', 'UPBEAT', ' morning  workout ', 'okay vibes'] },
    { limit: 1000, modelName: 'Topview Music', characters },
  );
  assert.deepEqual(ok.draft, {
    styles: 'K-pop, 124 BPM',
    theme: 'Grow together every day',
    tags: ['upbeat', 'morning workout', 'okay vibes'],
    chars: 'K-pop, 124 BPM\nTheme: Grow together every day\nTags: upbeat, morning workout, okay vibes'.length,
    limit: 1000,
    modelName: 'Topview Music',
    notes: [],
  });

  const styles = 'x'.repeat(60);
  const cut = musicStyleFromClaude({ styles, theme: '', tags: ['alpha', 'beta', 'gamma'] }, { limit: 75, modelName: null, characters });
  assert.deepEqual(cut.draft.tags, ['alpha']);
  assert.equal(cut.draft.chars, stylesToSend({ styles, theme: '', tags: ['alpha'] }).length);
  assert.ok(cut.draft.chars <= 75);
  assert.deepEqual(cut.draft.notes, ['2 tag terakhir dari Claude dibuang supaya teks gabungan muat batas 75 karakter: beta, gamma.']);

  assert.match(musicStyleFromClaude({ styles: 'x'.repeat(80), theme: '', tags: ['a'] }, { limit: 75, modelName: 'M', characters }).problem, /tetap lebih dari batas 75 karakter \(M\)/);
  assert.match(musicStyleFromClaude({ styles: 'Pop', theme: '', tags: ['a, b'] }, { limit: 1000, modelName: null, characters }).problem, /memuat koma/);
  assert.match(musicStyleFromClaude({ styles: 'Pop', theme: 'Afris leads', tags: [] }, { limit: 1000, modelName: null, characters }).problem, /nama karakter \(Afris\)/);
  assert.match(musicStyleFromClaude({ styles: '   ', theme: '', tags: [] }, { limit: 1000, modelName: null, characters }).problem, /Style kosong/);
});

test('lirik belum terkunci: 409 sebelum Claude dipanggil', async () => {
  assertFakeClaude();
  const refused = await write();
  assert.equal(refused.status, 409);
  assert.equal(refused.data.code, 'lyrics-unlocked');
  assert.equal(fakeCalls(logFile).length, 0);
});

test('draf memakai batas style model terpilih; prompt membawa lirik terkunci, suara, isian sekarang, dan arahan', async () => {
  assert.equal((await api('PUT', inProject(`/assets/${afris.id}/voice`), { description: 'alto hangat' })).status, 200);
  assert.equal((await api('PUT', inProject(`/assets/${vinka.id}/voice`), { description: 'sopran terang' })).status, 200);
  const lock = await api('POST', inProject('/music/lyrics/lock'));
  assert.equal(lock.status, 200, JSON.stringify(lock.data));
  const current = { model: 'Topview Music', styles: 'K-pop', theme: 'Tumbuh bersama', tags: ['pagi'] };
  assert.equal((await api('PATCH', inProject('/music/draft'), current)).status, 200);

  const styles = `Bright K-pop dance, 124 BPM, synth bass, five-member vocal group, ${'y'.repeat(800)}`;
  const tags = Array.from({ length: 12 }, (_, i) => `tag nomor ${i + 1}`);
  const job = await run({ styles, theme: 'Great things grow when we grow together.', tags }, { instruction: 'Tempo cocok untuk senam pagi' });
  assert.equal(job.status, 'done', JSON.stringify(job.error));
  assert.equal(job.result.limit, 1000);
  assert.equal(job.result.modelName, 'Topview Music');
  assert.ok(job.result.tags.length < tags.length && job.result.tags.length > 0, 'sebagian tag dibuang supaya muat');
  assert.deepEqual(job.result.tags, tags.slice(0, job.result.tags.length));
  assert.equal(job.result.chars, stylesToSend(job.result).length);
  assert.ok(job.result.chars <= 1000);
  assert.match(job.result.notes[0], /tag terakhir dari Claude dibuang supaya teks gabungan muat batas 1\.000 karakter \(Topview Music\)/);
  assert.deepEqual(await musicDraft(), { ...(await musicDraft()), ...current }, 'draf tersimpan tidak berubah sebelum Ay memakai');

  const call = fakeCalls(logFile).at(-1);
  assert.match(call.stdin, /paling banyak 1000 karakter \(batas model Topview Music\)/);
  assert.match(call.stdin, /- Afris: alto hangat\n- Vinka: sopran terang\n/);
  assert.match(call.stdin, /Lirik terkunci \(penyanyi: baris\):\n\[[^\]]+\] penyanyi bagian: Afris\nAfris: /);
  assert.match(call.stdin, /Style sekarang:\nK-pop\nTema sekarang: Tumbuh bersama\nTag sekarang: pagi\n/);
  assert.match(call.stdin, /Arahan tambahan:\nTempo cocok untuk senam pagi/);
  assert.match(call.stdin, /Jangan menulis nama karakter/);
  const schema = JSON.parse(call.argv[call.argv.indexOf('--json-schema') + 1]);
  assert.equal(schema.properties.styles.maxLength, 1000);
  assert.equal(schema.properties.theme.maxLength, 300);
  assert.equal(schema.properties.tags.maxItems, 20);
  assert.equal(schema.properties.tags.items.maxLength, 40);
  assert.equal(fake.callsTo('topview_generate_music').length, 0);

  // "Pakai tulisan Claude" = PATCH apa adanya; aturan draf menerimanya.
  const used = await api('PATCH', inProject('/music/draft'), { styles: job.result.styles, theme: job.result.theme, tags: job.result.tags });
  assert.equal(used.status, 200, JSON.stringify(used.data));
  assert.equal(stylesToSend(used.data.draft).length, job.result.chars);
});

test('jawaban dengan nama karakter, tag berkoma, atau tema di atas 300: job gagal invalid-output, draf tidak berubah', async () => {
  const before = await musicDraft();
  const named = await run({ styles: 'K-pop with Kay rapping', theme: '', tags: [] });
  assert.equal(named.status, 'failed');
  assert.equal(named.error.code, 'invalid-output');
  assert.match(named.error.detail, /nama karakter \(Kay\)/);
  assert.ok(named.error.raw.includes('Kay rapping'));

  const comma = await run({ styles: 'K-pop', theme: '', tags: ['upbeat, bright'] });
  assert.equal(comma.status, 'failed');
  assert.match(comma.error.detail, /memuat koma/);

  const long = await run({ styles: 'K-pop', theme: 'z'.repeat(301), tags: [] });
  assert.equal(long.status, 'failed');
  assert.equal(long.error.code, 'invalid-output');
  assert.deepEqual(await musicDraft(), before);
});

test('JSON rusak dan Claude gagal: job gagal dengan kode galat yang sama dengan fitur Claude lain', async () => {
  for (const [mode, code] of [
    ['broken-json', 'invalid-output'],
    ['usage-limit', 'usage-limit'],
  ]) {
    process.env.FAKE_CLAUDE_MODES = mode;
    const { data } = await write();
    const job = await waitJob(data.job.id);
    assert.equal(job.status, 'failed');
    assert.equal(job.error.code, code);
  }
  process.env.FAKE_CLAUDE_MODES = 'success';
});

test('Topview belum terhubung: batas simpan 4000 dipakai dan disebut di catatan', async () => {
  assert.equal((await api('POST', '/api/topview/logout')).status, 200);
  const job = await run({ styles: 'K-pop', theme: 'Grow together', tags: ['upbeat'] });
  assert.equal(job.status, 'done', JSON.stringify(job.error));
  assert.equal(job.result.limit, 4000);
  assert.equal(job.result.modelName, null);
  assert.match(job.result.notes[0], /Topview belum terhubung, batas style model belum terbaca\. Batas simpan 4\.000 karakter/);
  const call = fakeCalls(logFile).at(-1);
  assert.match(call.stdin, /paling banyak 4000 karakter \(batas model belum terbaca/);
  assert.doesNotMatch(JSON.stringify(job.result), NAMES);
});
