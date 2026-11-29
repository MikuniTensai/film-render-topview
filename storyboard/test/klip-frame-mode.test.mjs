// Ganti frame di editor klip: klip "Dari gambar panel" yang frame awalnya pindah ke panel berkarakter ikut pindah ke
// "Edit dengan acuan" (kontrak-video.md butir 14, satu arah). Modul klien dimuat langsung di Node, server diganti fetch
// tiruan yang mencatat PATCH (pola hapus-urungkan.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const vendor = pathToFileURL(path.resolve(import.meta.dirname, '../node_modules/htm/preact/standalone.module.js')).href;
register(`data:text/javascript,export function resolve(s, c, next) { return next(s === '/vendor/preact-htm.js' ? ${JSON.stringify(vendor)} : s, c); }`);
const store = await import('../public/js/store.js');
const videoView = await import('../public/js/video-view.js');

const role = { role: 'reference_image', max: 4 };
const models = (roles = [role]) => [
  {
    model: 'm1',
    displayName: 'Model Uji',
    tasks: {
      image_to_video: { roles: [{ role: 'start_frame', max: 1 }], enums: { duration: [5, 10], resolution: ['720', '1080'] }, defaults: {} },
      video_edit: { roles, enums: { duration: [4, 8], resolution: ['720'] }, defaults: {} },
    },
  },
];
const image = (id, storyboard = undefined) => ({ id, file: `${id}.png`, storyboard });
const panel = (id, assetIds = [], extra = {}) => ({ id, title: id, prompt: '', images: [image(`${id}-g`)], activeImageId: `${id}-g`, job: null, assetIds, ...extra });
const frame = (id) => ({ panelId: id, imageId: `${id}-g` });

let patches;
let serial = 0;

async function open(t, clipPatch = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  serial += 1;
  const project = {
    id: `pr_${serial}`,
    title: 'Uji',
    settings: {},
    assets: [{ id: 'as_vinka', kind: 'character', name: 'Vinka' }, { id: 'as_lobi', kind: 'location', name: 'Lobi' }],
    scenes: [
      {
        id: 'S',
        title: 'Scene',
        panels: [
          panel('kosong', ['as_lobi']),
          panel('vinka', ['as_vinka']),
          panel('lembar', [], { images: [image('lembar-g', { frames: 1, panelIds: ['sub'] })] }),
          panel('sub', ['as_vinka'], { parentId: 'lembar' }),
        ],
        clips: [
          {
            id: 'k1',
            title: 'Klip 01',
            mode: 'image_to_video',
            purpose: 'produksi',
            model: null,
            prompt: '',
            startFrame: frame('kosong'),
            endFrame: frame('kosong'),
            params: { duration: 10, resolution: '720' },
            videos: [],
            activeVideoId: null,
            job: null,
            ...clipPatch,
          },
        ],
      },
    ],
  };
  patches = [];
  globalThis.fetch = async (url, { method, body } = {}) => {
    if (method === 'PATCH') patches.push({ url, body: JSON.parse(body) });
    const data = method === 'GET' && url === `/api/projects/${project.id}` ? structuredClone(project) : method === 'GET' && url.endsWith('/log') ? [] : {};
    return { ok: true, status: 200, json: async () => data };
  };
  store.setState({ route: { name: 'project', projectId: project.id, tab: 'video' }, notice: null, dialog: null });
  await store.openProject(project.id);
  return (list = models()) => {
    const { scene, clip } = store.findClip('k1');
    return { project: store.getState().project, scene, clip, list };
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));
async function saved(t) {
  t.mock.timers.tick(1000);
  await settle();
  return patches.map((item) => item.body);
}

test('frame awal pindah ke panel berkarakter: mode jadi Edit dengan acuan dalam satu PATCH, Ay diberi tahu', async (t) => {
  const ctx = await open(t);
  videoView.pickStartFrame(ctx(), frame('vinka'));
  const { clip } = store.findClip('k1');
  assert.equal(clip.mode, 'video_edit');
  assert.deepEqual(clip.startFrame, frame('vinka'));
  assert.deepEqual(clip.endFrame, frame('kosong'), 'frame akhir tetap tersimpan (butir 14)');
  assert.deepEqual(store.getState().notice, { kind: 'info', text: videoView.FRAME_MODE_NOTICE, action: null });
  assert.match(videoView.FRAME_MODE_NOTICE, /^Mode klip pindah ke "Edit dengan acuan"/);
  assert.doesNotMatch(videoView.FRAME_MODE_NOTICE, /—/);
  // Durasi 10 detik tidak ada di mode baru, jadi dibuang supaya klip tidak tertahan; resolusi yang masih sah ikut.
  assert.deepEqual(await saved(t), [{ mode: 'video_edit', params: { resolution: '720' }, startFrame: frame('vinka') }]);
  assert.match(patches[0].url, /\/clips\/k1$/);
});

test('frame lembar yang sub-nya berkarakter juga memindahkan mode', async (t) => {
  const ctx = await open(t);
  videoView.pickStartFrame(ctx(), frame('lembar'));
  assert.equal(store.findClip('k1').clip.mode, 'video_edit');
  // Simpanan yang tertunda dikirim di sini, supaya tidak terbawa ke proyek tes berikutnya.
  assert.equal((await saved(t))[0].mode, 'video_edit');
});

test('tidak pindah: panel tanpa Karakter, atau model video_edit tidak menerima gambar acuan', async (t) => {
  const ctx = await open(t, { startFrame: frame('vinka') });
  videoView.pickStartFrame(ctx(), frame('kosong'));
  videoView.pickStartFrame(ctx(models([])), frame('vinka'));
  assert.equal(store.findClip('k1').clip.mode, 'image_to_video');
  assert.equal(store.getState().notice, null);
  assert.deepEqual(await saved(t), [{ startFrame: frame('vinka') }]);
});

test('satu arah: klip Edit dengan acuan yang frame-nya pindah ke panel tanpa Karakter tetap Edit dengan acuan', async (t) => {
  const ctx = await open(t, { mode: 'video_edit', startFrame: frame('vinka'), params: {} });
  videoView.pickStartFrame(ctx(), frame('kosong'));
  assert.equal(store.findClip('k1').clip.mode, 'video_edit');
  assert.equal(store.getState().notice, null);
  assert.deepEqual(await saved(t), [{ startFrame: frame('kosong') }]);
});
