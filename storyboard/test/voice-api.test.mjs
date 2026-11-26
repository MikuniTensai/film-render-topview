// MU11 lewat HTTP: suara acuan aset Karakter (deskripsi, izin, rekaman) pada server sungguhan melawan MCP Topview
// tiruan. Rekaman uji adalah nada sinus buatan sendiri, bukan suara orang. Tidak ada kredit asli.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { greatToGrowV6 } from './fixtures/proyek-gtg.mjs';
import { wavBytes } from './fixtures/audio-uji.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const ID = 'pr_b8b8b8b8b8b8';
const fixture = greatToGrowV6(ID);
const [afris, vinka] = fixture.assets;
const style = fixture.assets.find((asset) => asset.kind === 'style');
const AUTH = JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } });

let fake;
let app;
let dataDir;
const events = [];

async function api(method, route, body) {
  const response = await fetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const inProject = (route = '') => `/api/projects/${ID}${route}`;
const voiceRoute = (assetId, sub = '') => inProject(`/assets/${assetId}/voice${sub}`);
async function uploadVoice(assetId, bytes, name) {
  const query = name ? `?${new URLSearchParams({ name })}` : '';
  const response = await fetch(`${BASE}${voiceRoute(assetId, '/audio')}${query}`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: bytes });
  return { status: response.status, data: await response.json() };
}
const recordings = (sub = 'assets') => fs.readdirSync(path.join(dataDir, 'projects', ID, sub)).filter((file) => file.startsWith('av_'));
const musicEvents = () => events.filter((event) => event.type === 'music').map((event) => event.data.changed);
const options = async () => (await api('GET', inProject('/music/reference-options'))).data;

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-suara-'));
  fs.mkdirSync(path.join(dataDir, 'projects', ID), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'projects', ID, 'project.json'), JSON.stringify(fixture, null, 2));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), AUTH);
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  app = await import('../server/index.mjs');
  await app.ready;
  (await import('../server/bus.mjs')).bus.on('event', (event) => events.push(event));
});

after(async () => {
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('deskripsi suara dan izin: tersimpan di aset Karakter, teks izin dari server, isian salah ditolak', async () => {
  const empty = (await api('GET', voiceRoute(afris.id))).data;
  assert.equal(empty.voice, null, 'aset hasil migrasi belum punya suara');
  assert.match(empty.consentText, /pemilik suara/);

  events.length = 0;
  const saved = await api('PUT', voiceRoute(afris.id), { description: '  suara perempuan hangat, alto  ', consent: true });
  assert.equal(saved.status, 200);
  const { voice } = saved.data.asset;
  assert.deepEqual({ ...voice, consent: { ...voice.consent, confirmedAt: 'x' } }, {
    description: 'suara perempuan hangat, alto',
    audio: null,
    consent: { confirmedAt: 'x', text: empty.consentText },
  });
  assert.ok(Date.parse(voice.consent.confirmedAt) > 0);
  assert.deepEqual(events.filter((event) => event.type !== 'log').map((event) => event.type), ['asset']);
  // Centang ulang tidak mengganti waktu izin pertama.
  assert.equal((await api('PUT', voiceRoute(afris.id), { consent: true })).data.asset.voice.consent.confirmedAt, voice.consent.confirmedAt);

  for (const [assetId, body, status, message] of [
    [style.id, { description: 'x' }, 400, /hanya untuk aset Karakter/],
    [afris.id, { description: 'x'.repeat(301) }, 400, /terlalu panjang/],
    [afris.id, { consent: 'ya' }, 400, /"consent" harus benar atau salah/],
    [afris.id, { consentText: 'izin palsu' }, 400, /tidak dikenal: consentText/],
    ['as_ffffffffffff', { description: 'x' }, 404, /Aset tidak ditemukan/],
  ]) {
    const { status: got, data } = await api('PUT', voiceRoute(assetId), body);
    assert.equal(got, status, JSON.stringify(body).slice(0, 40));
    assert.match(data.error, message);
  }
  assert.equal((await api('GET', voiceRoute(style.id))).status, 400);
});

test('rekaman tanpa centang izin ditolak tanpa berkas; dengan izin tersimpan di assets/ dan bisa diputar', async () => {
  const refused = await uploadVoice(vinka.id, wavBytes(8));
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /Centang pernyataan izin pemilik suara/);
  assert.deepEqual(recordings(), []);
  assert.deepEqual(recordings('music'), []);
  assert.equal((await api('GET', voiceRoute(vinka.id))).data.voice, null, 'penolakan tidak membuat isian suara');

  const saved = await uploadVoice(afris.id, wavBytes(8), 'rekaman afris.wav');
  assert.equal(saved.status, 200);
  const { audio } = saved.data.asset.voice;
  assert.match(audio.id, /^av_[0-9a-f]{12}$/);
  assert.deepEqual({ ...audio, id: 'x', createdAt: 'x' }, { id: 'x', file: `${audio.id}.wav`, mime: 'audio/wav', bytes: wavBytes(8).length, durationSec: 8, originalName: 'rekaman afris.wav', createdAt: 'x' });
  assert.deepEqual(recordings(), [audio.file]);
  const served = await fetch(`${BASE}/music-files/${ID}/${audio.file}`, { headers: { Range: 'bytes=0-3' } });
  assert.deepEqual([served.status, Buffer.from(await served.arrayBuffer()).toString('latin1')], [206, 'RIFF']);

  const bad = await fetch(`${BASE}${voiceRoute(afris.id, '/audio')}`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: Buffer.from('bukan audio') });
  assert.equal(bad.status, 415);
  assert.deepEqual(recordings(), [audio.file]);
});

test('kecocokan rekaman dengan batas acuan tiap model dibaca dari konfigurasi Topview', async () => {
  const { fits, note } = (await api('GET', voiceRoute(afris.id))).data;
  assert.equal(note, null);
  assert.deepEqual(fits, [
    { submitModel: 'Topview Music', displayName: 'Topview Music', problems: ['Terlalu pendek untuk Topview Music: 8 detik, paling sedikit 20 detik.'] },
    { submitModel: 'Minimax Music 2.6', displayName: 'Minimax Music 2.6', problems: [] },
  ]);
  const item = (await options()).items.find((entry) => entry.kind === 'karakter');
  assert.deepEqual([item.id, item.name, item.fits[1].problems], [afris.id, 'Afris', []]);
});

test('izin dicabut: rekaman tetap ada tapi tidak bisa dipilih, draf musik melepasnya', async () => {
  const chosen = await api('PATCH', inProject('/music/draft'), { reference: { kind: 'karakter', assetId: afris.id } });
  assert.deepEqual(chosen.data.draft.reference, { kind: 'karakter', assetId: afris.id });
  const { file } = (await api('GET', voiceRoute(afris.id))).data.voice.audio;

  events.length = 0;
  const revoked = (await api('PUT', voiceRoute(afris.id), { consent: false })).data.asset.voice;
  assert.equal(revoked.consent, null);
  assert.equal(revoked.audio.file, file);
  assert.deepEqual(recordings(), [file]);
  assert.deepEqual(musicEvents(), ['draft']);
  assert.equal((await api('GET', inProject('/music'))).data.music.draft.reference, null);
  assert.deepEqual((await options()).items, []);
  const again = await api('PATCH', inProject('/music/draft'), { reference: { kind: 'karakter', assetId: afris.id } });
  assert.equal(again.status, 400);
  assert.match(again.data.error, /belum punya rekaman suara yang berizin/);
  assert.equal((await uploadVoice(afris.id, wavBytes(8))).status, 400, 'unggah baru juga butuh izin');
});

test('rekaman diganti dan dihapus: berkas lama ke trash, acuan di draf ikut dilepas', async () => {
  await api('PUT', voiceRoute(afris.id), { consent: true });
  const [old] = recordings();
  const replaced = (await uploadVoice(afris.id, wavBytes(10))).data.asset.voice.audio;
  assert.notEqual(replaced.file, old);
  assert.deepEqual(recordings(), [replaced.file]);
  assert.ok(recordings('trash').includes(old));

  await api('PATCH', inProject('/music/draft'), { reference: { kind: 'karakter', assetId: afris.id } });
  events.length = 0;
  const removed = await api('DELETE', voiceRoute(afris.id, '/audio'));
  assert.equal(removed.status, 200);
  assert.equal(removed.data.asset.voice.audio, null);
  assert.ok(removed.data.asset.voice.consent, 'izin tidak ikut dicabut');
  assert.deepEqual(recordings(), []);
  assert.ok(recordings('trash').includes(replaced.file));
  assert.deepEqual(musicEvents(), ['draft']);
  assert.equal((await api('DELETE', voiceRoute(afris.id, '/audio'))).status, 404);
});

test('deskripsi suara dipakai penanda penyanyi di lirik terkirim; nama karakter tidak', async () => {
  await api('PUT', inProject('/music/lyrics'), { sections: [{ label: 'Verse 1', singers: [afris.id], lines: [{ text: 'Pagi datang, ikat sepatu' }] }] });
  const { text } = (await api('GET', inProject('/music/lyrics/compiled'))).data;
  assert.equal(text, '[Verse 1: suara perempuan hangat, alto]\nPagi datang, ikat sepatu');
});

test('aset dengan rekaman dihapus: rekamannya ikut ke trash', async () => {
  const saved = (await uploadVoice(afris.id, wavBytes(7))).data.asset.voice.audio;
  assert.equal((await api('DELETE', inProject(`/assets/${afris.id}?confirm=1`))).status, 200);
  assert.deepEqual(recordings(), []);
  assert.ok(recordings('trash').includes(saved.file));
});

// Sejak MU4 rekaman berizin boleh diunggah sebagai suara acuan saat Generate lagu ditekan (dicek music-gen.test.mjs).
// Yang tetap dikunci di sini: tanpa generate lagu tidak ada unggah atau submit, dan klon suara tidak pernah dipakai.
test('rekaman suara tidak dikirim ke Topview tanpa generate lagu, dan tidak pernah ke klon suara', () => {
  const names = fake.state.calls.map((call) => call.name);
  assert.deepEqual(names.filter((name) => /clone|upload|submit|generate_|create_/.test(name)), []);
  for (const file of fs.readdirSync(new URL('../server/', import.meta.url))) {
    assert.doesNotMatch(fs.readFileSync(new URL(`../server/${file}`, import.meta.url), 'utf8'), /clone_voice/, file);
  }
});
