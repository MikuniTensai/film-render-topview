// MU4 lewat HTTP: pratinjau, konfirmasi, suara acuan, submit, pantau, dan unduh lagu pada server sungguhan melawan MCP
// Topview tiruan (docs/kontrak-musik.md 4.8). Rekaman dan "lagu" uji adalah nada sinus buatan sendiri. Tidak ada kredit asli.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { greatToGrowV6 } from './fixtures/proyek-gtg.mjs';
import { wavBytes } from './fixtures/audio-uji.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const ID = 'pr_c9c9c9c9c9c9';
const fixture = greatToGrowV6(ID);
const [afris, vinka, lila, fara, kay] = fixture.assets;
const NAMES = /Afris|Vinka|lila|Fara|Kay/i;
const AUTH = JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } });
const SONG = wavBytes(4);

// Proyek yang ditulis sebelum server mulai: satu job lagu sedang berjalan, satu terhenti saat memesan.
const RUNNING_ID = 'pr_c8c8c8c8c8c8';
const STUCK_ID = 'pr_c7c7c7c7c7c7';
const withJob = (id, job) => ({
  ...greatToGrowV6(id),
  music: {
    lyrics: { sections: [], lockedAt: null, sha: null },
    draft: { model: null, styles: '', instrumental: false, enhancePrompt: false, singerMarkers: true, reference: null },
    references: [],
    tracks: [],
    activeTrackId: null,
    job,
  },
});

let fake;
let app;
let dataDir;
const realFetch = globalThis.fetch;

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}
const inProject = (route = '', id = ID) => `/api/projects/${id}${route}`;
const music = async (id = ID) => (await api('GET', inProject('/music', id))).data.music;
const preview = async () => (await api('POST', inProject('/music/preview'))).data;
const generate = (body) => api('POST', inProject('/music/generate'), body);
const draft = (patch) => api('PATCH', inProject('/music/draft'), patch);
const calls = (name) => fake.callsTo(name).length;
async function waitFor(read, predicate, label) {
  const deadline = Date.now() + 15_000;
  let last;
  while (Date.now() < deadline) {
    last = await read();
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(`Menunggu "${label}" habis waktu. Terakhir: ${JSON.stringify(last?.job ?? last)}`);
}
async function uploadVoice(assetId, bytes) {
  const response = await realFetch(`${BASE}${inProject(`/assets/${assetId}/voice/audio`)}?name=afris-asli.wav`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: bytes });
  return { status: response.status, data: await response.json() };
}

before(async () => {
  fake = await startFakeTopview();
  fake.state.music = { uploads: 0, tasks: new Map([['music_task_resume', { polls: 0, outcome: 'success', outputs: 1 }]]), outputs: 2 };
  // Fake memperkirakan ai_music 0,2 kredit; angka asli S0 untuk Minimax 2.6 adalah 2.
  fake.state.estimateExtra = { estimatedCredits: 2, estimatedPayableCredits: 2 };
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-musik-gen-'));
  for (const [id, project] of [
    [ID, fixture],
    [RUNNING_ID, withJob(RUNNING_ID, { status: 'running', stage: null, model: 'Minimax Music 2.6', modelName: 'Minimax Music 2.6', fields: { model: 'Minimax Music 2.6', lyrics: '[Intro]\nla' }, reference: null, lyricsSha: null, startedAt: '2026-11-26T05:00:00.000Z', costEstimate: null, taskId: 'music_task_resume' })],
    [STUCK_ID, withJob(STUCK_ID, { status: 'submitting', stage: 'submit', model: 'Minimax Music 2.6', modelName: 'Minimax Music 2.6', fields: { model: 'Minimax Music 2.6' }, reference: null, lyricsSha: null, startedAt: '2026-11-26T05:00:00.000Z', costEstimate: null, taskId: null })],
  ]) {
    fs.mkdirSync(path.join(dataDir, 'projects', id), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'projects', id, 'project.json'), JSON.stringify(project, null, 2));
  }
  fs.writeFileSync(path.join(dataDir, 'auth.json'), AUTH);
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    if (url.startsWith(DOWNLOAD_HOST)) {
      // Sampul gambar ikut di jawaban tiruan; tautan audio dijawab nada WAV.
      const audio = /\.mp3\?/.test(url);
      return Promise.resolve(new Response(audio ? SONG : Buffer.from('bukan audio'), { status: 200, headers: { 'Content-Type': audio ? 'audio/mpeg' : 'image/jpeg' } }));
    }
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

test('saat server mulai: lagu yang berjalan dipantau sampai tersimpan, yang terhenti saat memesan ditandai gagal tanpa pesan ulang', async () => {
  const running = await waitFor(() => music(RUNNING_ID), (item) => item.tracks.length === 1, 'lagu lanjutan tersimpan');
  assert.equal(running.job, null);
  assert.equal(running.activeTrackId, running.tracks[0].id);
  const stuck = await music(STUCK_ID);
  assert.equal(stuck.job.status, 'failed');
  assert.match(stuck.job.error, /cek Board Topview dulu/);
  assert.equal(calls('topview_generate_music'), 0);
});

test('persiapan: lirik dengan penyanyi bagian, baris, dan "semua"; deskripsi suara tanpa nama', async () => {
  const sections = (await api('POST', inProject('/music/lyrics-from-scenes'))).data.sections;
  sections[0].singers = ['semua'];
  sections[1].singers = [afris.id];
  sections[1].lines[1].singers = [vinka.id];
  sections[1].lines[2].singers = [vinka.id];
  sections[2].singers = [afris.id, vinka.id, lila.id, fara.id, kay.id];
  assert.equal((await api('PUT', inProject('/music/lyrics'), { sections })).status, 200);
  const descriptions = {
    [afris.id]: 'suara perempuan hangat, alto rendah dan lembut',
    [vinka.id]: 'sopran terang, napas panjang, sedikit serak',
    [lila.id]: 'mezzo ceria dengan vibrato tipis di ujung frasa',
    [fara.id]: 'suara tenang, nada tengah, artikulasi jelas',
    [kay.id]: 'rap cepat, nada rendah, aksen tegas',
  };
  for (const [assetId, description] of Object.entries(descriptions)) {
    assert.equal((await api('PUT', inProject(`/assets/${assetId}/voice`), { description })).status, 200);
  }
});

test('pratinjau tidak memesan apa pun; lirik belum terkunci dan model belum dipilih menahan kirim', async () => {
  const plan = await preview();
  assert.ok(plan.problems.includes('Lirik belum dikunci. Kunci lirik sebelum membuat musik.'));
  assert.ok(plan.problems.includes('Model musik belum dipilih. Pilih model di Draf lagu.'));
  const refused = await generate({ confirm: true, planSha: plan.planSha });
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /Lirik belum dikunci/);
  assert.equal(calls('topview_generate_music') + calls('ta_upload_credential'), 0);
});

test('penanda penyanyi: per baris saat penyanyi berganti, "semua" disebut, gabungan dibatasi 120, nama tidak pernah terkirim', async () => {
  assert.equal((await api('POST', inProject('/music/lyrics/lock'))).status, 200);
  await draft({ model: 'Minimax Music 2.6' });
  const plan = await preview();
  assert.deepEqual(plan.problems, []);
  const text = plan.fields.lyrics;
  const [intro, verse, prechorus] = text.split('\n\n');
  assert.ok(intro.startsWith('[Intro: semua bernyanyi bersama]\n'));
  const verseLines = verse.split('\n');
  assert.equal(verseLines[0], '[Verse 1: suara perempuan hangat, alto rendah dan lembut]');
  // Baris 2 dan 3 dinyanyikan Vinka: satu penanda di atas baris 2, lalu suara bagian kembali di atas baris 4.
  assert.equal(verseLines[2], '[sopran terang, napas panjang, sedikit serak]');
  assert.equal(verseLines[5], '[suara perempuan hangat, alto rendah dan lembut]');
  assert.equal(verseLines.filter((line) => line.startsWith('[')).length, 3);
  const prechorusTag = prechorus.split('\n')[0];
  assert.ok(prechorusTag.length - prechorus.split(':')[0].length - 3 <= 120, prechorusTag);
  assert.ok(plan.notes.some((note) => /dipersingkat ke 120 karakter di: Pre-Chorus/.test(note)));
  assert.doesNotMatch(text, NAMES);
  assert.equal(plan.chars, text.length);
  assert.ok(plan.chars <= plan.lyricsLimit);
  const compiled = (await api('GET', inProject('/music/lyrics/compiled'))).data;
  assert.equal(compiled.text, text, 'layar dan kiriman memakai teks yang sama');

  // Deskripsi yang memuat nama karakter menahan kirim; nama tetap tidak ditulis penyusun.
  await api('PUT', inProject(`/assets/${afris.id}/voice`), { description: 'alto, mirip kay' });
  const named = await preview();
  assert.ok(named.problems.some((problem) => /Penanda "Verse 1" memuat nama "Kay"/.test(problem)), named.problems.join(' | '));
  await api('PUT', inProject(`/assets/${afris.id}/voice`), { description: 'suara perempuan hangat, alto rendah dan lembut' });
});

test('kirim hanya dengan confirm dan planSha yang cocok; rencana berubah 409 tanpa pesanan', async () => {
  const plan = await preview();
  assert.equal(plan.estimate, 2);
  assert.equal(plan.costEstimate.unlimitedApplied, null);
  assert.equal((await generate({ planSha: plan.planSha })).status, 400);
  assert.equal((await generate({ confirm: 'ya', planSha: plan.planSha })).status, 400);
  assert.equal((await generate({ confirm: true, planSha: plan.planSha, model: 'x' })).status, 400);
  const wrong = await generate({ confirm: true, planSha: 'a'.repeat(64) });
  assert.equal(wrong.status, 409);
  assert.equal(wrong.data.code, 'plan-changed');
  assert.equal(wrong.data.plan.planSha, plan.planSha);
  await draft({ styles: 'K-pop, 124 BPM' });
  const changed = await generate({ confirm: true, planSha: plan.planSha });
  assert.equal(changed.status, 409);
  assert.equal(changed.data.code, 'plan-changed');
  assert.equal(calls('topview_generate_music'), 0);
});

test('suara acuan: hanya Karakter berizin, dicek batas model, diunggah hanya saat submit', async () => {
  const refused = await draft({ reference: { kind: 'karakter', assetId: afris.id } });
  assert.equal(refused.status, 400, 'tanpa rekaman berizin tidak bisa dipilih');
  await api('PUT', inProject(`/assets/${afris.id}/voice`), { consent: true });
  assert.equal((await uploadVoice(afris.id, wavBytes(8))).status, 200);
  assert.equal((await draft({ reference: { kind: 'karakter', assetId: afris.id } })).status, 200);

  await draft({ model: 'Topview Music' });
  const short = await preview();
  assert.ok(short.problems.includes('Terlalu pendek untuk Topview Music: 8 detik, paling sedikit 20 detik.'));
  assert.deepEqual(short.voiceOptions.map((item) => [item.assetId, item.problems.length]), [[afris.id, 1]]);
  assert.ok(short.voiceMissing.includes('Vinka'));

  await draft({ model: 'Minimax Music 2.6' });
  const plan = await preview();
  assert.deepEqual(plan.problems, []);
  assert.equal(plan.reference.assetId, afris.id);
  assert.ok(plan.notes.some((note) => /diunggah ke Topview saat Generate ditekan/.test(note)));
  assert.equal(calls('ta_upload_credential'), 0, 'pratinjau tidak mengunggah');

  // Izin dicabut sesudah pratinjau: rencana berubah, tidak ada unggah atau pesanan.
  await api('PUT', inProject(`/assets/${afris.id}/voice`), { consent: false });
  const revoked = await generate({ confirm: true, planSha: plan.planSha });
  assert.equal(revoked.status, 409);
  assert.equal(calls('ta_upload_credential') + calls('topview_generate_music'), 0);
});

test('"Please subscribe to generate." diteruskan apa adanya, sekali pesan, tanpa coba ulang; unggah terjadi saat submit', async () => {
  await api('PUT', inProject(`/assets/${afris.id}/voice`), { consent: true });
  await draft({ reference: { kind: 'karakter', assetId: afris.id } });
  fake.state.subscribed = false;
  const credit = fake.state.credit;
  const plan = await preview();
  const sent = await generate({ confirm: true, planSha: plan.planSha });
  assert.equal(sent.status, 200);
  assert.equal(sent.data.job.status, 'submitting');
  const failed = await waitFor(music, (item) => item.job?.status === 'failed', 'job gagal');
  assert.equal(failed.job.stage, 'submit');
  assert.equal(failed.job.error, 'Please subscribe to generate.');
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(calls('topview_generate_music'), 1);
  assert.equal(calls('ta_upload_credential'), 1);
  assert.equal(calls('ta_upload_check_file'), 1);
  const [submitted] = fake.callsTo('topview_generate_music');
  assert.ok(submitted.args.req.referenceAudio.fileId);
  assert.deepEqual(Object.keys(submitted.args.req.referenceAudio), ['fileId'], 'nama berkas asli tidak dikirim');
  assert.doesNotMatch(JSON.stringify(submitted.args), NAMES);
  assert.equal(fake.state.credit, credit);
  assert.equal((await api('POST', inProject('/music/resume'))).status, 400, 'penolakan bayar tidak bisa "Cek lagi"');
  fake.state.subscribed = true;
});

test('penolakan bayar lain (kredit habis) juga diteruskan tanpa coba ulang', async () => {
  await draft({ reference: null });
  fake.state.music.reject = 'Insufficient credits';
  const before = calls('topview_generate_music');
  const plan = await preview();
  assert.equal((await generate({ confirm: true, planSha: plan.planSha })).status, 200);
  const failed = await waitFor(music, (item) => item.job?.status === 'failed' && item.job.error === 'Insufficient credits', 'job gagal');
  assert.equal(failed.job.errorCode, '4002');
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(calls('topview_generate_music'), before + 1);
  delete fake.state.music.reject;
});

test('sukses: tekan ulang tidak memesan dua kali, semua keluaran jadi versi, versi pertama aktif karena belum ada lagu aktif', async () => {
  const before = calls('topview_generate_music');
  const plan = await preview();
  const [first, second] = await Promise.all([generate({ confirm: true, planSha: plan.planSha }), generate({ confirm: true, planSha: plan.planSha })]);
  assert.deepEqual([first.status, second.status].sort(), [200, 409]);
  assert.equal([first, second].find((item) => item.status === 409).data.code, 'music-busy');
  const done = await waitFor(music, (item) => item.tracks.length === 2 && !item.job, 'dua versi tersimpan');
  assert.equal(calls('topview_generate_music'), before + 1);
  const [track, other] = done.tracks;
  assert.equal(done.activeTrackId, track.id);
  assert.deepEqual([track.source, track.outputIndex, other.outputIndex, track.taskId], ['topview', 0, 1, other.taskId]);
  assert.match(track.title, /^Lagu 1 \(hasil 1 dari 2\)$/);
  assert.equal(track.request.model, 'Minimax Music 2.6');
  assert.equal(track.request.lyrics, plan.fields.lyrics);
  assert.equal(track.request.styles, 'K-pop, 124 BPM');
  assert.equal(track.lyricsSha, done.lyrics.sha);
  assert.equal(track.estimate, 2);
  assert.equal(track.actualCredits, 2);
  assert.equal(track.durationSec, 4);
  const files = fs.readdirSync(path.join(dataDir, 'projects', ID, 'music'));
  assert.deepEqual(files.sort(), [track.file, other.file].sort());
  const served = await realFetch(`${BASE}/music-files/${ID}/${track.file}`);
  assert.equal(served.status, 200);
  assert.doesNotMatch(JSON.stringify(done), /X-Amz-Signature/);
});

test('generate berikutnya menambah versi tanpa mengganti lagu aktif; gagal di Topview tersimpan sebagai galat', async () => {
  const active = (await music()).activeTrackId;
  fake.state.music.outputs = 1;
  const plan = await preview();
  assert.equal((await generate({ confirm: true, planSha: plan.planSha })).status, 200);
  const done = await waitFor(music, (item) => item.tracks.length === 3 && !item.job, 'versi ketiga');
  assert.equal(done.activeTrackId, active);
  assert.equal(done.tracks[2].title, 'Lagu 3');
});

test('readMusicTask: status dan tautan audio dibaca longgar, gambar dilewati', async () => {
  // Diimpor sesudah env diisi di before(): config.mjs membaca port dan folder data saat dimuat.
  const { readMusicTask } = await import('../server/music-topview.mjs');
  const read = readMusicTask({ taskStatus: 'SUCCEEDED', data: [{ songUrl: 'https://cdn.test/a?x=1', cover: 'https://cdn.test/a.jpg' }, { url: 'https://cdn.test/b.wav' }], other: 'http://cdn.test/c.mp3' });
  assert.equal(read.status, 'success');
  assert.deepEqual(read.urls, ['https://cdn.test/a?x=1', 'https://cdn.test/b.wav']);
  assert.equal(readMusicTask({ status: 'processing' }).status, 'running');
  assert.deepEqual(readMusicTask({ status: 'failed', errorMsg: 'x' }), { status: 'fail', errorMessage: 'x', urls: [] });
});

test('tema dan tag: draf lama terbaca kosong, tag dirapikan, isian buruk ditolak', async () => {
  const old = (await music(STUCK_ID)).draft;
  assert.equal('theme' in old || 'tags' in old, false, 'draf lama tidak ditulis ulang saat dimuat');
  const { stylesToSend } = await import('../server/music-topview.mjs');
  assert.equal(stylesToSend(old), '');
  assert.equal(stylesToSend({ ...old, styles: '  K-pop  ' }), 'K-pop');

  const cleaned = await api('PATCH', inProject('/music/draft', STUCK_ID), { tags: ['  k-pop ', 'K-POP', '', 'senam   pagi', 'upbeat'] });
  assert.equal(cleaned.status, 200);
  assert.deepEqual(cleaned.data.draft.tags, ['k-pop', 'senam pagi', 'upbeat']);
  assert.equal(cleaned.data.draft.theme, undefined, 'isian yang tidak dikirim tidak ditambahkan');

  for (const [patch, pesan] of [
    [{ tags: 'k-pop' }, /Tag harus daftar teks/],
    [{ tags: ['a', 3] }, /Tag harus daftar teks/],
    [{ tags: ['pop, rock'] }, /memuat koma/],
    [{ tags: ['x'.repeat(41)] }, /maksimal 40/],
    [{ tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }, /Maksimal 20 tag/],
    [{ theme: 'x'.repeat(301) }, /maksimal 300/],
    [{ theme: 5 }, /harus berupa teks/],
  ]) {
    const refused = await api('PATCH', inProject('/music/draft', STUCK_ID), patch);
    assert.equal(refused.status, 400, JSON.stringify(patch).slice(0, 60));
    assert.match(refused.data.error, pesan);
  }
  assert.deepEqual((await music(STUCK_ID)).draft.tags, ['k-pop', 'senam pagi', 'upbeat'], 'penolakan tidak mengubah draf');
});

test('tema dan tag ikut teks style: dialog, planSha, batas model, dan generate ulang jadi versi baru', async () => {
  const before = await preview();
  assert.equal(before.fields.styles, 'K-pop, 124 BPM');

  await draft({ theme: ' Great To Grow:\n goal setting, terus berkembang ' });
  const withTheme = await preview();
  assert.equal(withTheme.fields.styles, 'K-pop, 124 BPM\nTheme: Great To Grow: goal setting, terus berkembang');
  assert.notEqual(withTheme.planSha, before.planSha);

  await draft({ tags: ['k-pop', 'senam', 'upbeat'] });
  const plan = await preview();
  const expected = 'K-pop, 124 BPM\nTheme: Great To Grow: goal setting, terus berkembang\nTags: k-pop, senam, upbeat';
  assert.equal(plan.fields.styles, expected);
  assert.notEqual(plan.planSha, withTheme.planSha);
  assert.deepEqual(plan.problems, []);
  const { styleText } = await import('../public/js/musik.js');
  assert.equal(styleText((await music()).draft), expected, 'penghitung di layar memakai teks yang sama');

  // Batas model menghitung teks gabungan: Style sendiri muat, gabungannya tidak.
  const limit = plan.stylesLimit;
  await draft({ styles: 'p'.repeat(limit - 10) });
  const over = await preview();
  assert.ok(over.problems.some((problem) => problem.startsWith(`Style beserta tema dan tag ${(over.fields.styles.length).toLocaleString('id-ID')} karakter`)), over.problems.join(' | '));
  assert.equal((await generate({ confirm: true, planSha: over.planSha })).status, 400);

  await draft({ styles: 'K-pop, 124 BPM' });
  const ready = await preview();
  const count = (await music()).tracks.length;
  const orders = calls('topview_generate_music');
  assert.equal((await generate({ confirm: true, planSha: ready.planSha })).status, 200);
  const done = await waitFor(music, (item) => item.tracks.length === count + 1 && !item.job, 'versi baru dengan tema dan tag');
  assert.equal(calls('topview_generate_music'), orders + 1);
  assert.equal(fake.callsTo('topview_generate_music').at(-1).args.req.styles, expected);
  assert.equal(done.tracks.at(-1).request.styles, expected);
});
