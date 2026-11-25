// Uji penyegaran token Topview melawan server MCP tiruan. Penolakan token meniru galat asli
// gerbang Topview 25 Nov 2026 (-32004 oauth_jwt dan -32602 Topview-Uid). Yang TIDAK tercakup:
// isi token asli Topview dan apakah server asli menerima header X-Topview-Plugin-* dari NiteMovie.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const EXPIRED = 'Login Topview kedaluwarsa. Hubungkan ulang di Pengaturan.';
const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

let fake;
let app;
let dataDir;

const authFile = () => path.join(dataDir, 'auth.json');
const readAuth = () => JSON.parse(fs.readFileSync(authFile(), 'utf8'));
const status = async () => (await fetch(`${BASE}/api/topview/status`)).json();
const bearer = (token) => `Bearer ${token}`;

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-auth-'));
  fs.writeFileSync(
    path.join(dataDir, 'auth.json'),
    JSON.stringify({
      client: { client_id: 'klien-uji', redirect_uris: [`http://localhost:${PORT}/oauth/callback`] },
      tokens: { access_token: 'token-lama', token_type: 'Bearer', refresh_token: 'refresh-lama' },
    }),
  );
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  app = await import('../server/index.mjs');
  await app.ready;
});

after(async () => {
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('token ditolak gerbang (-32602 Topview-Uid): disegarkan sekali, panggilan diulang dengan token baru', async () => {
  fake.state.expiredTokens.add('token-lama');
  const data = await status();
  assert.deepEqual(data, { connected: true, credit: 10 });
  assert.equal(fake.state.refreshRequests.length, 1);
  assert.deepEqual(fake.state.refreshRequests[0], { grantType: 'refresh_token', refreshToken: 'refresh-lama', clientId: 'klien-uji' });
  assert.equal(fake.state.authHeaders.at(-1), bearer('token-segar'));
  const saved = readAuth();
  assert.equal(saved.tokens.access_token, 'token-segar');
  assert.ok(saved.tokensExpireAt > Date.now() + 3_000_000, 'waktu kedaluwarsa dari expires_in tersimpan');
});

test('token hampir kedaluwarsa: disegarkan sebelum panggilan, token lama tidak dikirim lagi', async () => {
  fake.state.nextAccessToken = 'token-ketiga';
  fs.writeFileSync(authFile(), JSON.stringify({ ...readAuth(), tokensExpireAt: Date.now() + 60_000 }));
  const sent = fake.state.authHeaders.length;
  const data = await status();
  assert.deepEqual(data, { connected: true, credit: 10 });
  assert.equal(fake.state.refreshRequests.length, 2);
  assert.equal(fake.state.refreshRequests[1].refreshToken, 'refresh-baru');
  assert.ok(fake.state.authHeaders.slice(sent).every((header) => header === bearer('token-ketiga')));
});

test('penyegaran gagal: status tidak terhubung dengan pesan jelas, token dihapus', async () => {
  fake.state.expiredTokens.add('token-ketiga');
  fake.state.refreshOutcome = 'invalid_grant';
  const data = await status();
  assert.deepEqual(data, { connected: false, credit: null, error: EXPIRED });
  assert.equal(readAuth().tokens, undefined);
  assert.equal(readAuth().client.client_id, 'klien-uji', 'pendaftaran klien tetap disimpan');
  // Pemeriksaan berikutnya: belum terhubung, UI menampilkan tombol Hubungkan Topview.
  assert.deepEqual(await status(), { connected: false, credit: null });
});

test('galat Canvas -32004 oauth_jwt tanpa refresh token: langsung tidak terhubung', async () => {
  fs.writeFileSync(authFile(), JSON.stringify({ ...readAuth(), tokens: { access_token: 'token-lama', token_type: 'Bearer' } }));
  const refreshes = fake.state.refreshRequests.length;
  const response = await fetch(`${BASE}/api/topview/canvases`);
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error, EXPIRED);
  assert.equal(fake.state.refreshRequests.length, refreshes);
});

test('header klien NiteMovie terkirim di setiap permintaan MCP', () => {
  assert.ok(fake.state.clientHeaders.length > 0);
  for (const headers of fake.state.clientHeaders) assert.deepEqual(headers, { client: 'nitemovie', version: VERSION });
});

test('log tidak memuat token', () => {
  const logFile = path.join(dataDir, 'log.jsonl');
  const text = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
  assert.match(text, /kedaluwarsa/);
  for (const secret of ['token-lama', 'token-segar', 'token-ketiga', 'refresh-lama', 'refresh-baru']) {
    assert.ok(!text.includes(secret), `${secret} tidak boleh tercatat`);
  }
});
