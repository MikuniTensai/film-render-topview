// Klip dengan frame lembar gabungan (dibuat di PC ini) dan suara bawaan nyala, lewat server sungguhan melawan MCP
// Topview tiruan (laporan Ay 29 Nov 2026, kontrak-video.md butir 8 dan 12). Tidak ada Topview asli, tidak ada kredit.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DOWNLOAD_HOST, UPLOAD_HOST, startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { RGBA } from './fixtures/png-uji.mjs';

const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const realFetch = globalThis.fetch;

let fake;
let app;
let dataDir;
let projectId;
let sceneId;
let sheetId;
let subIds;

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json().catch(() => null) };
}
const inProject = (route) => `/api/projects/${projectId}${route}`;
const project = async () => (await api('GET', inProject(''))).data;
const panelOf = async (id) => (await project()).scenes.flatMap((scene) => scene.panels).find((item) => item.id === id);
const clipOf = async (id) => (await project()).scenes.flatMap((scene) => scene.clips).find((item) => item.id === id);
const count = (name) => fake.callsTo(name).length;
async function waitFor(read, predicate, label) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const value = await read();
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`Menunggu "${label}" habis waktu.`);
}

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-klip-frame-suara-'));
  // Token tiruan untuk MCP tiruan, bukan auth.json asli.
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_POLL_MS = '30';
  // PNG asli yang bisa dibaca penyusun lembar.
  const png = RGBA;
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(UPLOAD_HOST)) return Promise.resolve(fake.handlePut(url, init));
    if (url.startsWith(DOWNLOAD_HOST)) return Promise.resolve(new Response(png, { status: 200, headers: { 'Content-Type': 'image/png' } }));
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

test('persiapan: panel induk dengan dua sub bergambar, lembar disusun dari gambar sub', async () => {
  projectId = (await api('POST', '/api/projects', { title: 'MV', template: 'great-to-grow' })).data.projectId;
  await api('PATCH', inProject('/settings'), { canvasId: 'canvas_lama', canvasName: 'Canvas lama' });
  sceneId = (await project()).scenes[0].id;
  sheetId = (await api('POST', inProject(`/scenes/${sceneId}/panels`), {})).data.panelId;
  await api('PATCH', inProject(`/panels/${sheetId}`), { title: 'Kedatangan: pria dari Pajero' });
  subIds = [];
  for (const title of ['Pajero berhenti', 'Pintu lab']) {
    const id = (await api('POST', inProject(`/scenes/${sceneId}/panels`), { parentId: sheetId })).data.panelId;
    await api('PATCH', inProject(`/panels/${id}`), { title, prompt: title === 'Pajero berhenti' ? 'A man steps out and says "Kita sampai."' : 'A lab door.' });
    subIds.push(id);
  }
  assert.equal((await api('POST', inProject('/generate'), { panelIds: subIds })).status, 200);
  await waitFor(project, (data) => subIds.every((id) => data.scenes[0].panels.find((item) => item.id === id)?.images.length), 'gambar sub jadi');
  const composed = await api('POST', inProject(`/panels/${sheetId}/sub-sheets`));
  assert.equal(composed.status, 200, JSON.stringify(composed.data));
  const sheet = (await panelOf(sheetId)).images.at(-1);
  assert.equal(sheet.taskType, 'compose');
  assert.equal(sheet.nodeId, null);
});

test('klip baru memilih gambar sub, bukan lembar induk', async () => {
  const { data } = await api('POST', inProject(`/scenes/${sceneId}/clips`), {});
  const clip = await clipOf(data.clipId);
  assert.notEqual(clip.startFrame.panelId, sheetId);
  assert.ok(subIds.includes(clip.startFrame.panelId) || clip.startFrame.panelId !== sheetId);
});

test('lembar sebagai frame awal Dari gambar panel ditahan dengan jalan keluar Buat klip per sub', async () => {
  const sheet = (await panelOf(sheetId)).images.at(-1);
  const id = (await api('POST', inProject(`/scenes/${sceneId}/clips`), {})).data.clipId;
  await api('PATCH', inProject(`/clips/${id}`), { mode: 'image_to_video', prompt: 'The car door opens.', startFrame: { panelId: sheetId, imageId: sheet.id }, params: { duration: 4 } });
  const uploads = count('prepare_topview_canvas_media_upload');
  const preview = await api('POST', inProject('/video/preview'), { clipIds: [id] });
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  assert.deepEqual(preview.data.items[0].problems, [
    'Frame awal "Kedatangan: pria dari Pajero" adalah lembar storyboard 2 frame, jadi video akan mulai dari gambar grid itu. Pakai "Buat klip per sub" (satu klip per sub adegan), atau pilih gambar sub sebagai frame, misalnya "Pajero berhenti".',
  ]);
  const sent = await api('POST', inProject('/video/generate'), { clipIds: [id], previewId: preview.data.previewId });
  assert.notEqual(sent.status, 200, 'klip bermasalah tidak dikirim');
  assert.equal(count('prepare_topview_canvas_media_upload'), uploads, 'tidak ada unggahan');
  await api('DELETE', inProject(`/clips/${id}`));
});

// Sejak butir 15 lembar sebagai frame awal i2v ditahan, jadi unggah lembar diuji lewat gambar acuan video_edit.
test('lembar sebagai gambar acuan dan suara bawaan nyala: unggah sekali saat dikirim, nativeAudio dan Audio sampai ke submit', async () => {
  const sheet = (await panelOf(sheetId)).images.at(-1);
  const newClip = async () => {
    const id = (await api('POST', inProject(`/scenes/${sceneId}/clips`), {})).data.clipId;
    const patched = await api('PATCH', inProject(`/clips/${id}`), {
      mode: 'video_edit',
      prompt: 'The car door opens.',
      startFrame: { panelId: sheetId, imageId: sheet.id },
      params: { duration: 4, resolution: 480, nativeAudio: true },
    });
    assert.equal(patched.status, 200, JSON.stringify(patched.data));
    return id;
  };
  const clipId = await newClip();
  assert.equal((await clipOf(clipId)).params.nativeAudio, true, 'centang tersimpan di params');
  const uploads = count('prepare_topview_canvas_media_upload');

  const preview = await api('POST', inProject('/video/preview'), { clipIds: [clipId] });
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  const [item] = preview.data.items;
  assert.deepEqual(item.problems, []);
  assert.deepEqual(item.inputs[0], { role: 'reference_image', source: { kind: 'codex_upload', panelId: sheetId, imageId: sheet.id } });
  assert.ok(item.notes.some((note) => /lembar gabungan diunggah ke canvas Topview saat klip dikirim \(dibuat di PC ini, tanpa kredit\)/.test(note)), item.notes.join('\n'));
  assert.ok(item.notes.some((note) => /lembar storyboard 2 frame; dikirim sebagai satu gambar acuan, dan grid-nya bisa muncul di video\. Untuk adegan per sub, pakai "Buat klip per sub"\./.test(note)), item.notes.join('\n'));
  assert.equal(item.parameters.nativeAudio, true);
  // Keputusan Ay: dialog sub lembar ikut, urutan shot dari judul sub (penutur dengan token diuji di klip-frame-suara.test.mjs).
  assert.ok(item.prompt.startsWith('Storyboard grid frames, in order: 1. Pajero berhenti; 2. Pintu lab.\n\n'), item.prompt);
  assert.match(item.prompt, /\n\nAudio: native sound on\. Dialogue, lips in sync with each speaker: "Kita sampai\." Scene lyrics or dialogue: B! P! A! \(hey!\)/);
  assert.equal(fake.callsTo('topview_estimate_task_credits').at(-1).args.req.sound, 'on');
  assert.equal(count('prepare_topview_canvas_media_upload'), uploads, 'pratinjau tidak mengunggah');

  const sent = await api('POST', inProject('/video/generate'), { clipIds: [clipId], previewId: preview.data.previewId });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const stored = (await panelOf(sheetId)).images.find((image) => image.id === sheet.id);
  assert.equal(stored.canvasId, 'canvas_lama');
  assert.match(stored.nodeId, /^node_media_/);
  assert.equal(count('prepare_topview_canvas_media_upload'), uploads + 1);
  const submit = await waitFor(
    () => fake.callsTo('submit_topview_canvas_generation_task').filter((call) => call.args.mediaType === 'video').at(-1),
    Boolean,
    'submit video',
  );
  assert.equal(submit.args.parameters.nativeAudio, true);
  assert.match(submit.args.prompt, /Audio: native sound on\./);
  assert.deepEqual(submit.args.inputs[0].source, { kind: 'canvas_node', nodeId: stored.nodeId });

  // Klip kedua memakai node tersimpan: tanpa unggah ulang.
  const second = await newClip();
  const again = await api('POST', inProject('/video/preview'), { clipIds: [second] });
  assert.deepEqual(again.data.items[0].inputs[0].source, { kind: 'canvas_node', nodeId: stored.nodeId });
  const sentAgain = await api('POST', inProject('/video/generate'), { clipIds: [second], previewId: again.data.previewId });
  assert.equal(sentAgain.status, 200, JSON.stringify(sentAgain.data));
  assert.equal(count('prepare_topview_canvas_media_upload'), uploads + 1, 'tidak diunggah ulang');
});
