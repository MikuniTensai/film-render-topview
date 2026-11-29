// V2, V4, V6: klip video lewat server storyboard sungguhan melawan MCP Topview tiruan.
// Tidak ada panggilan ke Topview asli dan tidak ada kredit asli.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
// Awal berkas MP4 yang sah (kotak ftyp), cukup untuk cek byte awal.
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(12), Buffer.from('mdat-isi-video')]);
// Klip yang berjalan saat aplikasi ditutup (V4 butir 7): ditulis ke disk sebelum server mulai.
const RESUME_ID = 'pr_777777777777';
const RESUME_CLIP = 'vc_777777777777';

let fake;
let app;
let dataDir;
let projectId;
let sceneId;
let fakeVideoBody = MP4;
const realFetch = globalThis.fetch;

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json().catch(() => null), response };
}
const inProject = (route, id = projectId) => `/api/projects/${id}${route}`;
const project = async (id = projectId) => (await api('GET', inProject('', id))).data;
const clipOf = async (clipId, id = projectId) => (await project(id)).scenes.flatMap((scene) => scene.clips).find((item) => item.id === clipId);
async function waitFor(read, predicate, label) {
  const deadline = Date.now() + 15_000;
  let last;
  while (Date.now() < deadline) {
    last = await read();
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`Menunggu "${label}" habis waktu. Terakhir: ${JSON.stringify(last?.job ?? last)}`);
}
const submits = () => fake.callsTo('submit_topview_canvas_generation_task').filter((call) => call.args.mediaType === 'video');

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-video-'));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));

  // Pesanan klip yang sudah diterima Topview sebelum aplikasi ditutup.
  fake.state.nodes.push({ id: 'node_resume', type: 'video', x: 0, y: 0, width: 480, height: 270 });
  fake.state.tasks.set('task_resume', { nodeId: 'node_resume', polls: 0, outcome: 'success', video: true, durationMs: 6000 });
  const resumeDir = path.join(dataDir, 'projects', RESUME_ID);
  fs.mkdirSync(resumeDir, { recursive: true });
  fs.writeFileSync(
    path.join(resumeDir, 'project.json'),
    JSON.stringify({
      id: RESUME_ID,
      version: 5,
      title: 'Dilanjutkan',
      createdAt: '2026-11-25T00:00:00.000Z',
      updatedAt: '2026-11-25T00:00:00.000Z',
      brief: null,
      assets: [],
      settings: { canvasId: 'canvas_lama', canvasName: 'Canvas lama', model: 'seedream-5.5', aspectRatio: '16:9', resolution: '1K', quality: null, stylePrompt: '', songDurationSec: null, videoModel: null },
      scenes: [
        {
          id: 'sc_777777777777', title: 'Intro', concept: '', lyrics: '', note: '', styleOverride: '', draft: null, panels: [],
          clips: [{
            id: RESUME_CLIP, title: 'Klip 01', mode: 'text_to_video', purpose: 'produksi', model: null, prompt: 'x', startFrame: null, endFrame: null,
            references: [], params: {}, videos: [], activeVideoId: null,
            job: { status: 'running', canvasId: 'canvas_lama', model: 'seedance-2.5', modelName: 'Seedance 2.5', taskType: 'text_to_video', parameters: { duration: 6, resolution: 720 }, prompt: 'x', inputs: [], nodeId: 'node_resume', taskId: 'task_resume' },
          }],
        },
      ],
    }),
  );

  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    if (url.startsWith(DOWNLOAD_HOST)) {
      const video = /\.mp4\?/.test(url);
      return Promise.resolve(new Response(video ? fakeVideoBody : PNG, { status: 200, headers: { 'Content-Type': video ? 'video/mp4' : 'image/png' } }));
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

test('klip yang berjalan saat aplikasi ditutup dilanjutkan saat server mulai, tanpa submit baru', async () => {
  const clip = await waitFor(() => clipOf(RESUME_CLIP, RESUME_ID), (item) => item.videos.length === 1, 'klip lanjutan tersimpan');
  assert.equal(clip.job, null);
  assert.equal(clip.videos[0].durationSec, 6);
  assert.equal(submits().length, 0);
});

test('persiapan: proyek, canvas, dan satu gambar panel di canvas yang sama', async () => {
  projectId = (await api('POST', '/api/projects', { title: 'MV', template: 'great-to-grow' })).data.projectId;
  await api('PATCH', inProject('/settings'), { canvasId: 'canvas_lama', canvasName: 'Canvas lama' });
  const scene = (await project()).scenes[4];
  sceneId = scene.id;
  const panelIds = scene.panels.map((item) => item.id);
  assert.equal((await api('POST', inProject('/generate'), { panelIds })).status, 200);
  await waitFor(project, (data) => data.scenes[4].panels.every((item) => item.images.length && !item.job), 'gambar panel jadi');
});

test('daftar model video dibaca dari capabilities hidup per canvas', async () => {
  const { status, data } = await api('GET', inProject('/video-models'));
  assert.equal(status, 200);
  assert.match(data.capabilityVersion, /^sha256:/);
  const seedance = data.models.find((item) => item.model === 'seedance-2.5');
  assert.deepEqual(Object.keys(seedance.tasks).sort(), ['image_to_video', 'text_to_video', 'video_edit']);
  assert.equal(seedance.preferred.image_to_video, true);
  const call = fake.callsTo('get_topview_canvas_generation_capabilities').find((item) => item.args.mediaType === 'video');
  assert.deepEqual(call.args.taskTypes, ['image_to_video', 'text_to_video', 'video_edit']);
});

let clipId;

test('tambah klip lewat API: frame awal gambar aktif panel pertama', async () => {
  const { status, data } = await api('POST', inProject(`/scenes/${sceneId}/clips`), {});
  assert.equal(status, 200);
  clipId = data.clipId;
  const clip = data.project.scenes[4].clips[0];
  assert.equal(clip.mode, 'image_to_video');
  assert.ok(clip.startFrame);
});

test('pratinjau: model, parameter, input, perkiraan per klip, total, saldo; tanpa submit', async () => {
  await api('PATCH', inProject(`/clips/${clipId}`), { prompt: 'She turns.', params: { duration: 4, resolution: 480 } });
  const { status, data } = await api('POST', inProject('/video/preview'), { clipIds: [clipId] });
  assert.equal(status, 200);
  const [item] = data.items;
  assert.deepEqual(item.problems, []);
  assert.equal(item.modelName, 'Seedance 2.5');
  assert.deepEqual(item.parameters, { duration: 4, resolution: 480, nativeAudio: false });
  assert.equal(item.inputs[0].role, 'start_frame');
  assert.match(item.inputs[0].mention.shortCode, /^img_/);
  assert.equal(item.estimate, 2.8);
  assert.equal(data.total, 2.8);
  assert.equal(data.balance, fake.state.credit);
  assert.match(data.previewId, /^pv_[0-9a-f]{16}$/);
  const estimate = fake.callsTo('topview_estimate_task_credits').at(-1).args.req;
  assert.deepEqual(estimate, { count: 1, taskType: 'image_to_video', model: 'seedance-2.5', duration: 4, resolution: 480, sound: 'off' });
  assert.equal(submits().length, 0);
});

test('perkiraan tidak tersedia menahan klip dan tidak dihitung nol', async () => {
  fake.state.estimateMissing = true;
  const { data } = await api('POST', inProject('/video/preview'), { clipIds: [clipId] });
  fake.state.estimateMissing = false;
  assert.equal(data.items[0].estimate, null);
  assert.match(data.items[0].problems.join(), /Perkiraan biaya dari Topview tidak tersedia/);
  assert.equal(data.readyCount, 0);
  assert.equal(data.total, 0);
  const refused = await api('POST', inProject('/video/generate'), { clipIds: [clipId], previewId: data.previewId });
  assert.equal(refused.status, 409);
  assert.equal(submits().length, 0);
});

test('kirim tanpa pratinjau, dengan daftar berbeda, atau setelah klip diubah: 409 preview-stale, tanpa submit', async () => {
  assert.equal((await api('POST', inProject('/video/generate'), { clipIds: [clipId] })).data.code, 'preview-stale');
  const { data } = await api('POST', inProject('/video/preview'), { clipIds: [clipId] });
  const other = (await api('POST', inProject(`/scenes/${sceneId}/clips`), {})).data.clipId;
  assert.equal((await api('POST', inProject('/video/generate'), { clipIds: [clipId, other], previewId: data.previewId })).status, 409);
  await api('DELETE', inProject(`/clips/${other}`));
  await api('PATCH', inProject(`/clips/${clipId}`), { params: { duration: 5, resolution: 480 } });
  const changed = await api('POST', inProject('/video/generate'), { clipIds: [clipId], previewId: data.previewId });
  assert.equal(changed.status, 409);
  assert.match(changed.data.error, /rencana berubah sejak pratinjau/);
  assert.equal(submits().length, 0);
});

test('akun belum berlangganan: klip gagal dengan pesan asli, tanpa coba ulang, kredit utuh', async () => {
  fake.state.subscribed = false;
  const credit = fake.state.credit;
  const { data } = await api('POST', inProject('/video/preview'), { clipIds: [clipId] });
  assert.equal((await api('POST', inProject('/video/generate'), { clipIds: [clipId], previewId: data.previewId })).status, 200);
  const clip = await waitFor(() => clipOf(clipId), (item) => item.job?.status === 'failed', 'klip ditolak');
  fake.state.subscribed = true;
  assert.equal(clip.job.stage, 'submit');
  assert.equal(clip.job.error, 'Please subscribe to generate.');
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(submits().length, 1);
  assert.equal(fake.state.credit, credit);
  assert.equal((await api('POST', inProject('/video/generate'), { clipIds: [clipId], previewId: data.previewId })).status, 409);
});

test('kirim yang dikonfirmasi: submit video V2, berjalan, lalu unduh ke videos/ dengan rekaman lengkap', async () => {
  const { data } = await api('POST', inProject('/video/preview'), { clipIds: [clipId] });
  const before = submits().length;
  assert.equal((await api('POST', inProject('/video/generate'), { clipIds: [clipId], previewId: data.previewId })).status, 200);
  // previewId hanya sekali pakai.
  assert.equal((await api('POST', inProject('/video/generate'), { clipIds: [clipId], previewId: data.previewId })).status, 409);
  const clip = await waitFor(() => clipOf(clipId), (item) => item.videos.length === 1, 'video tersimpan');
  assert.equal(submits().length, before + 1);
  const sent = submits().at(-1).args;
  assert.equal(sent.mediaType, 'video');
  assert.equal(sent.taskType, 'image_to_video');
  assert.deepEqual(sent.parameters, { duration: 5, resolution: 480, nativeAudio: false });
  assert.match(sent.commandId, /^cmd_vid_[0-9a-f]{12}$/);
  assert.equal(sent.capabilityVersion, fake.state.capabilityVersion);
  const [video] = clip.videos;
  assert.equal(clip.activeVideoId, video.id);
  assert.match(video.file, /^vid_[0-9a-f]{12}\.mp4$/);
  assert.equal(video.mime, 'video/mp4');
  assert.equal(video.durationSec, 5);
  for (const key of ['canvasId', 'nodeId', 'taskId', 'model', 'taskType', 'params', 'capabilityVersion']) assert.ok(video[key], key);
  assert.ok(!JSON.stringify(clip).includes('X-Amz-Signature'));
  assert.deepEqual(fs.readFileSync(path.join(dataDir, 'projects', projectId, 'videos', video.file)), MP4);

  const served = await realFetch(`${BASE}/videos/${projectId}/${video.file}`, { headers: { Range: 'bytes=4-11' } });
  assert.equal(served.status, 206);
  assert.equal(Buffer.from(await served.arrayBuffer()).toString(), 'ftypisom');
  assert.equal((await realFetch(`${BASE}/videos/${projectId}/..%2Fproject.json`)).status, 404);
});

test('capabilityVersion kedaluwarsa saat kirim: baca ulang, rencana masih sah, commandId baru', async () => {
  const { data } = await api('POST', inProject('/video/preview'), { clipIds: [clipId] });
  fake.state.capabilityVersion = `sha256:${'c'.repeat(64)}`;
  const before = submits().length;
  assert.equal((await api('POST', inProject('/video/generate'), { clipIds: [clipId], previewId: data.previewId })).status, 200);
  await waitFor(() => clipOf(clipId), (item) => item.videos.length === 2, 'video kedua');
  const [first, second] = submits().slice(before);
  assert.notEqual(first.args.commandId, second.args.commandId);
  assert.equal(second.args.capabilityVersion, fake.state.capabilityVersion);
});

test('berkas palsu dari Topview ditolak, klip gagal di tahap unduh dan bisa dicek lagi tanpa kredit', async () => {
  fakeVideoBody = PNG;
  const { data } = await api('POST', inProject('/video/preview'), { clipIds: [clipId] });
  await api('POST', inProject('/video/generate'), { clipIds: [clipId], previewId: data.previewId });
  const failed = await waitFor(() => clipOf(clipId), (item) => item.job?.status === 'failed', 'unduh gagal');
  assert.equal(failed.job.stage, 'download');
  assert.match(failed.job.error, /bukan video/);
  assert.equal(fs.readdirSync(path.join(dataDir, 'projects', projectId, 'videos')).filter((name) => name.endsWith('.part')).length, 0);
  fakeVideoBody = MP4;
  const before = submits().length;
  assert.equal((await api('POST', inProject(`/clips/${clipId}/resume`))).status, 200);
  await waitFor(() => clipOf(clipId), (item) => item.videos.length === 3 && !item.job, 'dilanjutkan');
  assert.equal(submits().length, before);
});

test('uji lip sync: audio dari canvas, video_edit dengan omniReferenceTaskType auto, suara nyala', async () => {
  fake.state.nodes.push({ id: 'node_audio_1', type: 'audio', title: 'potongan-lagu-1', shortCode: 'aud_1', durationMs: 12_000, x: 0, y: 2000, width: 320, height: 80 });
  const audio = await api('GET', inProject('/audio-nodes'));
  assert.deepEqual(audio.data.nodes, [{ nodeId: 'node_audio_1', type: 'audio', title: 'potongan-lagu-1', shortCode: 'aud_1', durationMs: 12_000 }]);
  const added = (await api('POST', inProject(`/scenes/${sceneId}/clips`), { mode: 'video_edit', purpose: 'uji-lipsync' })).data.clipId;
  await api('PATCH', inProject(`/clips/${added}`), {
    prompt: 'She sings the line.',
    params: { duration: 4, resolution: 480 },
    references: [{ role: 'reference_audio', nodeId: 'node_audio_1', title: 'potongan-lagu-1' }],
  });
  const { data } = await api('POST', inProject('/video/preview'), { clipIds: [added] });
  const [item] = data.items;
  assert.deepEqual(item.problems, []);
  assert.equal(item.purpose, 'uji-lipsync');
  assert.deepEqual(item.parameters, { duration: 4, resolution: 480, aspectRatio: 'adaptive', nativeAudio: true, omniReferenceTaskType: 'auto' });
  assert.equal(fake.callsTo('topview_estimate_task_credits').at(-1).args.req.taskType, 'omni_reference');
  await api('POST', inProject('/video/generate'), { clipIds: [added], previewId: data.previewId });
  await waitFor(() => clipOf(added), (clip) => clip.videos.length === 1, 'klip uji jadi');
  const sent = submits().at(-1).args;
  assert.equal(sent.taskType, 'video_edit');
  assert.deepEqual(sent.inputs.map((input) => input.role), ['reference_image', 'reference_audio']);
  assert.match(sent.prompt, /Audio reference <<@aud_1>>\./);
});

test('edit dengan acuan: kartu Karakter panel frame ikut sebagai acuan wajah setelah Topview selesai memproses kartunya', async () => {
  const created = (await api('POST', inProject('/assets'), { kind: 'character', name: 'Vinka', description: 'Short black hair.' })).data.asset;
  await realFetch(`${BASE}${inProject(`/assets/${created.id}/images`)}?name=vinka.png`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: PNG });
  fake.state.assetProjection = 'pending_projection';
  const mounted = await api('POST', inProject(`/assets/${created.id}/topview`));
  assert.equal(mounted.status, 200, JSON.stringify(mounted.data));
  const mapping = mounted.data.asset.topview.canvas_lama;
  fake.state.assetProjection = 'projected';
  const panel = (await project()).scenes[4].panels[0];
  await api('PATCH', inProject(`/panels/${panel.id}`), { assetIds: [created.id], prompt: `@{${created.id}} dances in the hall.` });
  const added = (await api('POST', inProject(`/scenes/${sceneId}/clips`), { mode: 'video_edit' })).data.clipId;
  await api('PATCH', inProject(`/clips/${added}`), {
    prompt: 'She spins once.',
    params: { duration: 4, resolution: 480 },
    startFrame: { panelId: panel.id, imageId: panel.activeImageId },
  });

  const waiting = (await api('POST', inProject('/video/preview'), { clipIds: [added] })).data.items[0];
  assert.deepEqual(waiting.problems, []);
  assert.match(waiting.notes.join(' '), /Acuan wajah tidak ikut: Aset "Vinka" menunggu Topview selesai memproses kartunya\./);
  assert.match(waiting.prompt, /Vinka dances in the hall\./);

  // Topview selesai memproyeksikan: pratinjau berikutnya membaca status kartu lewat node details (baca saja).
  const node = fake.state.nodes.find((item) => item.id === mapping.nodeId);
  Object.assign(node, { consistencyStatus: 'projected', shortCode: node.code });
  const { data } = await api('POST', inProject('/video/preview'), { clipIds: [added] });
  const [item] = data.items;
  assert.deepEqual(item.problems, []);
  assert.deepEqual(item.inputDetails.filter((input) => input.face).map((input) => input.title), ['Wajah Vinka']);
  assert.match(item.prompt, new RegExp(`<<@${node.code}>> dances in the hall\\.`));
  assert.doesNotMatch(item.prompt, /@\{/);
  assert.match(item.prompt, /in every frame of the video/);
  await api('POST', inProject('/video/generate'), { clipIds: [added], previewId: data.previewId });
  await waitFor(() => clipOf(added), (clip) => clip.videos.length === 1, 'klip acuan wajah jadi');
  const sent = submits().at(-1).args;
  // Acuan wajah di depan sejak 29 Nov 2026 (kontrak-video.md butir 14); aset tanpa gambar wajah: kartunya acuan utama.
  assert.deepEqual(sent.inputs[0], { role: 'reference_image', source: { kind: 'canvas_node', nodeId: mapping.nodeId, selection: 'primary' }, mention: { shortCode: node.code } });
  assert.equal(sent.prompt, item.prompt);
});

test('job aktif mengunci klip; menghapus klip tidak pernah menghapus node di canvas Topview', async () => {
  fake.state.pollsUntilDone = 100_000;
  const { data } = await api('POST', inProject('/video/preview'), { clipIds: [clipId] });
  await api('POST', inProject('/video/generate'), { clipIds: [clipId], previewId: data.previewId });
  await waitFor(() => clipOf(clipId), (item) => item.job?.status === 'running', 'berjalan');
  assert.equal((await api('PATCH', inProject(`/clips/${clipId}`), { prompt: 'ganti' })).status, 400);
  assert.equal((await api('DELETE', inProject(`/clips/${clipId}`))).status, 400);
  fake.state.pollsUntilDone = 2;
  await waitFor(() => clipOf(clipId), (item) => !item.job, 'selesai');
  assert.equal((await api('DELETE', inProject(`/clips/${clipId}`))).status, 200);
  assert.equal(fake.callsTo('delete_topview_canvas_nodes').length, 0);
});
