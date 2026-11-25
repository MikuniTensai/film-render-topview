// Data uji untuk melihat semua keadaan galeri dan scene tanpa akun Topview:
// satu proyek Great To Grow (10 scene, 12 panel) dengan gambar placeholder,
// panel berversi, panel gagal berlangganan, dan panel kosong.
//
//   STORYBOARD_DATA_DIR=<folder> node scripts/data-uji.mjs           isi folder
//   STORYBOARD_DATA_DIR=<folder> node scripts/data-uji.mjs --serve   isi bila kosong, lalu jalankan
//                                                                   server + MCP tiruan
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REAL_DATA = path.join(ROOT, 'data');
const TEST_TOKEN = 'token-uji';
const serve = process.argv.includes('--serve');

function refuse(message) {
  console.error(`data-uji: ${message}`);
  process.exit(1);
}

// ---------- Pengaman: data asli dan auth.json tidak pernah tersentuh ----------

if (!process.env.STORYBOARD_DATA_DIR) {
  refuse('STORYBOARD_DATA_DIR kosong. Arahkan ke folder sementara, bukan storyboard/data.');
}
const dataDir = path.resolve(process.env.STORYBOARD_DATA_DIR);
const insideReal = path.relative(REAL_DATA, dataDir);
if (!insideReal || (!insideReal.startsWith('..') && !path.isAbsolute(insideReal))) {
  refuse(`${dataDir} adalah storyboard/data atau berada di dalamnya. Pakai folder lain.`);
}
const port = Number(process.env.STORYBOARD_PORT || 4318);
if (serve && port === 4317) refuse('Port 4317 milik aplikasi asli. Pakai STORYBOARD_PORT lain.');

const isEmpty = !fs.existsSync(dataDir) || fs.readdirSync(dataDir).length === 0;
if (!isEmpty) {
  if (!serve) refuse(`${dataDir} tidak kosong. Data uji hanya diisi ke folder kosong atau yang belum ada.`);
  let token = null;
  try {
    token = JSON.parse(fs.readFileSync(path.join(dataDir, 'auth.json'), 'utf8')).tokens?.access_token;
  } catch {
    // ditangani di bawah: folder tanpa auth.json uji bukan buatan skrip ini
  }
  if (token !== TEST_TOKEN) refuse(`${dataDir} bukan folder data uji (auth.json uji tidak ada). Pakai folder kosong.`);
}

// config.mjs membaca variabel ini saat diimpor, jadi semuanya diset sebelum impor server.
process.env.STORYBOARD_DATA_DIR = dataDir;
process.env.STORYBOARD_PORT = String(port);

let fake;
if (serve) {
  const { startFakeTopview } = await import('../test/fake-topview.mjs');
  fake = await startFakeTopview();
  // Supaya keadaan "sedang dibuat" sempat terlihat: sekitar 8 x STORYBOARD_POLL_MS (bawaan 4 detik).
  fake.state.pollsUntilDone = 8;
  process.env.STORYBOARD_MCP_URL = fake.url;
}

// ---------- Isi data ----------

const PANELS = {
  empty: 'Satu sorot', // tanpa gambar, tanpa job
  failed: 'Pose Box', // gagal di tahap kirim, pesan asli Topview
  versions: 'Segi lima dari atas', // 3 versi, yang aktif versi 2
};
const PARAMETERS = { aspectRatio: '16:9', resolution: '1K' };
const pad2 = (n) => String(n).padStart(2, '0');
const escapeXml = (text) => text.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);

function placeholderSvg({ scene, panel, sceneTitle, panelTitle, version, versions }) {
  const label = `Scene ${pad2(scene)} · Panel ${panel}`;
  const sub = versions > 1 ? `${panelTitle} · versi ${version} dari ${versions}` : panelTitle;
  // Terang tiap versi berbeda supaya strip versi bisa dibedakan sekilas.
  const bg = ['#26292e', '#2f343a', '#383e45'][version - 1] || '#26292e';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
<title>DATA UJI ${escapeXml(label)}</title>
<rect width="1600" height="900" fill="${bg}"/>
<rect x="24" y="24" width="1552" height="852" fill="none" stroke="#8a929c" stroke-width="4" stroke-dasharray="24 16"/>
<g font-family="sans-serif" fill="#e6e8eb" text-anchor="middle">
<text x="800" y="360" font-size="140" font-weight="700" letter-spacing="12">DATA UJI</text>
<text x="800" y="490" font-size="72">${escapeXml(label)}</text>
<text x="800" y="580" font-size="48" fill="#b9bfc6">${escapeXml(sceneTitle)} / ${escapeXml(sub)}</text>
<text x="800" y="800" font-size="32" fill="#b9bfc6">Bukan hasil generate</text>
</g>
</svg>
`;
}

async function buildData() {
  fs.mkdirSync(dataDir, { recursive: true });
  // Pola pipeline.test.mjs: token palsu yang hanya dikenal server MCP tiruan.
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: TEST_TOKEN, token_type: 'Bearer' } }));

  const store = await import('../server/store.mjs');
  const { imagesDir } = await import('../server/config.mjs');
  const project = store.createProject({ title: 'Data uji galeri', template: 'great-to-grow' });
  // canvas_lama ada di server MCP tiruan, jadi Pengaturan langsung menampilkan canvas terpilih.
  Object.assign(project.settings, { canvasId: 'canvas_lama', canvasName: 'Canvas lama' });

  const style = project.settings.stylePrompt;
  let clock = Date.parse('2026-11-24T08:00:00Z');
  let node = 0;
  project.scenes.forEach((scene, s) => {
    scene.panels.forEach((panel, p) => {
      if (panel.title === PANELS.empty) return;
      if (panel.title === PANELS.failed) {
        clock += 60_000;
        panel.job = {
          status: 'failed',
          stage: 'submit',
          error: 'Please subscribe to generate.',
          queuedAt: new Date(clock).toISOString(),
          startedAt: new Date(clock + 1000).toISOString(),
          canvasId: 'canvas_lama',
          model: 'seedream-5.5',
          modelName: 'Seedream 5.5',
          parameters: PARAMETERS,
          prompt: `${style}\n\n${panel.prompt}`,
          commandId: store.newId('cmd_img'),
        };
        return;
      }
      const versions = panel.title === PANELS.versions ? 3 : 1;
      for (let v = 1; v <= versions; v += 1) {
        clock += 60_000;
        node += 1;
        const id = store.newId('img');
        const file = `${id}.svg`;
        const svg = placeholderSvg({ scene: s + 1, panel: p + 1, sceneTitle: scene.title, panelTitle: panel.title, version: v, versions });
        fs.writeFileSync(path.join(imagesDir(project.id), file), svg);
        panel.images.push({
          id,
          file,
          bytes: Buffer.byteLength(svg),
          model: 'seedream-5.5',
          modelName: 'Seedream 5.5',
          parameters: PARAMETERS,
          prompt: `${style}\n\n${panel.prompt}`,
          canvasId: 'canvas_lama',
          nodeId: `node_uji_${node}`,
          taskId: `task_uji_${node}`,
          createdAt: new Date(clock).toISOString(),
        });
      }
      // Versi aktif sengaja bukan yang terbaru, supaya saringan "hanya gambar aktif" teruji.
      panel.activeImageId = panel.images[versions === 3 ? 1 : 0].id;
    });
  });

  // Klip video (skema v5): selesai, rencana, ditolak langganan di Post-Chorus; berjalan di Chorus.
  const { videosDir } = await import('../server/config.mjs');
  const { VIDEO_UJI_MP4 } = await import('../test/fixtures/video-uji.mjs');
  const framed = (scene) => scene.panels.filter((panel) => panel.activeImageId);
  const clip = (scene, title, extra) => ({
    id: store.newId('vc'),
    title,
    mode: 'image_to_video',
    purpose: 'produksi',
    model: null,
    prompt: 'The woman holds a hero pose, then turns her wrist. Slow push-in, steady camera.',
    startFrame: { panelId: framed(scene)[0].id, imageId: framed(scene)[0].activeImageId },
    endFrame: null,
    references: [],
    params: {},
    videos: [],
    activeVideoId: null,
    job: null,
    ...extra,
  });
  const post = project.scenes.find((scene) => scene.title === 'Post-Chorus') || project.scenes[4];
  const videoId = store.newId('vid');
  fs.mkdirSync(videosDir(project.id), { recursive: true });
  fs.writeFileSync(path.join(videosDir(project.id), `${videoId}.mp4`), VIDEO_UJI_MP4);
  post.clips.push(
    clip(post, 'Pose Hero ke Pose Key', {
      params: { duration: 15, resolution: 720 },
      videos: [{
        id: videoId, file: `${videoId}.mp4`, mime: 'video/mp4', bytes: VIDEO_UJI_MP4.length, durationSec: 15, canvasId: 'canvas_lama',
        nodeId: 'node_uji_video_1', taskId: 'task_uji_video_1', model: 'seedance-2.5', modelName: 'Seedance 2.5', taskType: 'image_to_video',
        params: { duration: 15, resolution: 720, nativeAudio: false }, prompt: 'DATA UJI', capabilityVersion: null, createdAt: new Date(clock).toISOString(),
      }],
      activeVideoId: videoId,
    }),
    clip(post, 'Pose Hero ke Pose Box', { params: { duration: 10 } }),
    clip(post, 'Ditolak langganan', {
      job: { status: 'failed', stage: 'submit', error: 'Please subscribe to generate.', canvasId: 'canvas_lama', model: 'seedance-2.5', modelName: 'Seedance 2.5', taskType: 'image_to_video', parameters: { duration: 10, resolution: 720 } },
    }),
  );
  const chorus = project.scenes.find((scene) => scene.title === 'Chorus') || project.scenes[3];
  chorus.clips.push(
    clip(chorus, 'Sedang dibuat', {
      job: {
        status: 'running', startedAt: new Date(clock).toISOString(), canvasId: 'canvas_lama', model: 'seedance-2.5', modelName: 'Seedance 2.5',
        taskType: 'image_to_video', parameters: { duration: 4, resolution: 480, nativeAudio: false }, prompt: 'DATA UJI', inputs: [],
        nodeId: 'node_uji_running', taskId: 'task_uji_running',
      },
    }),
  );

  store.updateProjectTitle(project.id, project.title); // memicu simpan project.json
  await store.flushWrites();
  return project;
}

const built = isEmpty ? await buildData() : null;
if (built) {
  const panels = built.scenes.flatMap((scene) => scene.panels);
  console.log(`data-uji: proyek ${built.id} di ${dataDir}`);
  console.log(
    `data-uji: ${built.scenes.length} scene, ${panels.length} panel, ` +
      `${panels.reduce((n, panel) => n + panel.images.length, 0)} gambar placeholder (SVG).`,
  );
}

if (!serve) process.exit(0);

// ---------- Server uji ----------

// Unduhan hasil generate memakai alamat HTTPS dari Topview. Di sini alamat
// tiruan itu dijawab lokal dengan PNG 1x1, sama seperti pipeline.test.mjs.
const { DOWNLOAD_HOST } = await import('../test/fake-topview.mjs');
const { VIDEO_UJI_MP4 } = await import('../test/fixtures/video-uji.mjs');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith(DOWNLOAD_HOST)) {
    const video = /\.mp4\?/.test(url);
    return Promise.resolve(new Response(video ? VIDEO_UJI_MP4 : PNG, { status: 200, headers: { 'Content-Type': video ? 'video/mp4' : 'image/png' } }));
  }
  return realFetch(input, init);
};

// Node gambar data uji dan satu potongan lagu dikenal canvas tiruan, supaya pratinjau klip dan pemilih audio
// bisa dicoba. Klip "Sedang dibuat" punya task di tiruan supaya pemantauannya tidak gagal. Proyek dibaca
// langsung dari disk karena server belum memuatnya di titik ini.
{
  const { PROJECTS_DIR } = await import('../server/config.mjs');
  const listProjects = () => fs.readdirSync(PROJECTS_DIR).map((id) => ({ id }));
  const getProject = (id) => JSON.parse(fs.readFileSync(path.join(PROJECTS_DIR, id, 'project.json'), 'utf8'));
  for (const summary of listProjects()) {
    for (const scene of getProject(summary.id).scenes) {
      for (const image of scene.panels.flatMap((panel) => panel.images)) {
        if (image.nodeId && !fake.state.nodes.some((node) => node.id === image.nodeId)) {
          fake.state.nodes.push({ id: image.nodeId, type: 'image', shortCode: image.nodeId.replace('node_uji_', 'img_'), x: -5000, y: 0, width: 480, height: 270 });
        }
      }
    }
  }
  fake.state.nodes.push({ id: 'node_uji_audio_1', type: 'audio', title: 'potongan-lagu-chorus.mp3', shortCode: 'aud_1', durationMs: 14_500, x: -5000, y: 600, width: 320, height: 80 });
  fake.state.nodes.push({ id: 'node_uji_running', type: 'video', x: -5000, y: 900, width: 480, height: 270 });
  // Hitungan poll sangat negatif: klip ini tetap "sedang dibuat" selama server uji hidup, supaya keadaannya bisa dilihat.
  fake.state.tasks.set('task_uji_running', { nodeId: 'node_uji_running', polls: -1e9, outcome: 'success', video: true, durationMs: 4000 });
}

const app = await import('../server/index.mjs');
await app.ready;
// Log hanya hidup di memori server, jadi catatan kegagalan dibuat ulang tiap kali server uji mulai.
const { log } = await import('../server/bus.mjs');
const { listProjects } = await import('../server/store.mjs');
for (const project of listProjects()) {
  log('info', 'Server uji: MCP tiruan, saldo 10 kredit, tanpa kredit asli.', { projectId: project.id });
  log('error', `Post-Chorus / ${PANELS.failed}: gagal (submit). Please subscribe to generate.`, { projectId: project.id });
}
console.log(`data-uji: MCP tiruan di ${fake.url}. Hentikan dengan Ctrl+C.`);
