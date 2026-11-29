// Tolok ukur 1 rencana busana (RENCANA-BUSANA.md bagian 0, BS3 butir 1): proyek berbentuk data Ay tanpa setelan
// menghasilkan rencana generate panel yang sama persis dengan v7. Snapshot di fixtures/busana-v7-plan.json dibuat oleh
// tes ini sendiri saat dijalankan di kode v7 (8171de8) dengan BUSANA_SNAPSHOT_TULIS=1; tes ini hanya memakai rute v7.
// Diperbarui sengaja 27 Nov 2026 (kontrak-aset.md 10.7, laporan Ay wajah lembar bergeser): bagian Codex `inputs[].text`,
// `composedPrompt`, dan `prompt` memakai daftar acuan bernama; bagian Topview dan isian Codex lain sama persis dengan v7.
// Server sungguhan, Topview dan Codex tiruan: tanpa kredit, tanpa jatah Codex.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeTopview } from './fake-topview.mjs';
import { freePort } from './free-port.mjs';
import { greatToGrowFiles, greatToGrowV6 } from './fixtures/proyek-gtg.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SNAPSHOT = path.join(HERE, 'fixtures', 'busana-v7-plan.json');
const PORT = await freePort();
const BASE = `http://127.0.0.1:${PORT}`;
const ID = 'pr_b05a0a000001';

let fake;
let app;
let dataDir;
const realFetch = globalThis.fetch;

/** Data Ay 25 Nov: panel Intro model codex menyebut 5 Karakter dan aset Gaya; Chorus memakai model proyek (Topview). */
function ayLikeProject(id) {
  const project = greatToGrowV6(id);
  const intro = project.scenes.find((scene) => scene.title === 'Intro').panels[0];
  const [style] = project.assets.filter((asset) => asset.kind === 'style');
  const members = project.assets.filter((asset) => asset.kind === 'character');
  intro.model = 'codex';
  intro.prompt = `Lima member berjalan: ${members.map((asset) => `@{${asset.id}}`).join(', ')}. Gaya @{${style.id}}.`;
  intro.assetIds = [...members.map((asset) => asset.id), style.id];
  // Bar sinema (bawaan tercentang sejak 28 Nov 2026) dimatikan: dengan centang itu mati, rencana harus tetap sama persis
  // dengan v7. Kalimat dan isian `cinema` saat centangnya hidup diuji di bar-sinema.test.mjs.
  project.settings.cinemaBars = false;
  // Kunci wajah (bawaan menyala sejak 29 Nov 2026) dimatikan dengan alasan yang sama; diuji di kunci-wajah.test.mjs.
  project.settings.faceLock = false;
  return project;
}

async function api(method, route, body) {
  const response = await realFetch(`${BASE}${route}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

before(async () => {
  fake = await startFakeTopview();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-busana-snapshot-'));
  fs.writeFileSync(path.join(dataDir, 'auth.json'), JSON.stringify({ tokens: { access_token: 'token-uji', token_type: 'Bearer' } }));
  const dir = path.join(dataDir, 'projects', ID);
  const project = ayLikeProject(ID);
  for (const sub of ['images', 'assets', 'videos']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify(project, null, 2));
  for (const file of greatToGrowFiles(project)) fs.writeFileSync(path.join(dir, file), 'isi');
  process.env.STORYBOARD_DATA_DIR = dataDir;
  process.env.STORYBOARD_PORT = String(PORT);
  process.env.STORYBOARD_MCP_URL = fake.url;
  process.env.STORYBOARD_CODEX_BIN = path.join(HERE, 'fake-codex.mjs');
  process.env.CODEX_HOME = dataDir;
  app = await import('../server/index.mjs');
  await app.ready;
});

after(async () => {
  await app?.stop();
  await fake?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('rencana Codex (Intro) dan Topview (Chorus) tanpa setelan sama persis dengan snapshot v7', async () => {
  const scenes = (await api('GET', `/api/projects/${ID}`)).data.scenes;
  const panelOf = (title) => scenes.find((scene) => scene.title === title).panels[0].id;
  const codex = await api('POST', `/api/projects/${ID}/generate/preview`, { panelIds: [panelOf('Intro')] });
  const topview = await api('POST', `/api/projects/${ID}/generate/preview`, { panelIds: [panelOf('Chorus')] });
  assert.equal(codex.status, 200, JSON.stringify(codex.data));
  assert.equal(topview.status, 200, JSON.stringify(topview.data));
  // Waktu perkiraan berubah tiap jalan; selain itu semua isi rencana dibandingkan.
  const [item] = topview.data.items;
  const snapshot = { codex: codex.data, topview: { ...topview.data, items: [{ ...item, costEstimate: { ...item.costEstimate, at: null } }] } };
  if (process.env.BUSANA_SNAPSHOT_TULIS === '1') fs.writeFileSync(SNAPSHOT, `${JSON.stringify(snapshot, null, 2)}\n`);
  assert.deepEqual(snapshot, JSON.parse(fs.readFileSync(SNAPSHOT, 'utf8')));
  assert.equal(snapshot.codex.items[0].inputs.length, 5, 'Codex: 5 gambar utama, detail wajah tidak ikut');
  assert.equal(snapshot.codex.items[0].droppedFaces, 5);
  assert.equal(snapshot.topview.items[0].inputs.length, 10, 'Topview: 5 kartu + 5 detail wajah');
});
