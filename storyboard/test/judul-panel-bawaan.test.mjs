// Judul bawaan panel baru (server/store.mjs defaultTitle): mengikuti letak akhirnya di pohon. Panel utama ke-n
// "Panel n" (sub adegan tidak ikut dihitung), sub ke-n "Sub n". Judul yang diisi dan judul panel lama tidak diubah.
// Tiga jalur pembuat panel: Tambah panel, Tambah adegan dengan Claude (items), dan panel-plan Perintah ke Claude.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let dataDir;
let store;
let projectId;
let panelCode;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-judul-panel-'));
  process.env.STORYBOARD_DATA_DIR = dataDir;
  // Dimuat sesudah folder data disetel: plan.mjs memuat config.mjs, yang membaca STORYBOARD_DATA_DIR sekali saat dimuat.
  // Impor statis membuat proyek uji tertulis ke folder data bawaan (storyboard/data) bila tes dijalankan tanpa variabel itu.
  ({ panelCode } = await import('../server/plan.mjs'));
  store = await import('../server/store.mjs');
  store.loadProjects();
  projectId = store.createProject({ title: 'Judul bawaan', template: 'kosong' }).id;
});

after(async () => {
  await store.flushWrites();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const newScene = () => store.addScene(projectId).id;
const scene = (sceneId) => store.getProject(projectId).scenes.find((item) => item.id === sceneId);
const tree = (sceneId) => scene(sceneId).panels.map((panel) => [panelCode(scene(sceneId).panels, panel), panel.title]);
const shot = (title = '') => ({ title, prompt: 'Penari di koridor, sudut lebar.' });

/** Induk 01 dengan dua sub, lalu panel utama 02, semuanya dari tombol Tambah panel. */
function withSubs() {
  const sceneId = newScene();
  const induk = store.addPanel(projectId, sceneId);
  const subs = [store.addPanel(projectId, sceneId, induk.id), store.addPanel(projectId, sceneId, induk.id)];
  const kedua = store.addPanel(projectId, sceneId);
  return { sceneId, induk, subs, kedua };
}

test('Tambah panel: panel utama sesudah sub adegan bernomor panel utama, sub tetap "Sub n"', () => {
  const { sceneId, induk } = withSubs();
  store.addPanel(projectId, sceneId, induk.id);
  store.addPanel(projectId, sceneId);
  assert.deepEqual(tree(sceneId), [
    ['01', 'Panel 1'],
    ['01.1', 'Sub 1'],
    ['01.2', 'Sub 2'],
    ['01.3', 'Sub 3'],
    ['02', 'Panel 2'],
    ['03', 'Panel 3'],
  ]);
});

test('Tambah adegan dengan Claude: adegan tanpa judul ikut nomornya, sebagai panel utama maupun sub; judul dari Claude tetap', () => {
  const { sceneId, induk } = withSubs();
  store.addPanels(projectId, sceneId, [shot(), shot('Dari Claude'), shot('  ')]);
  store.addPanels(projectId, sceneId, [shot(), shot('Sub dari Claude')], induk.id);
  assert.deepEqual(tree(sceneId), [
    ['01', 'Panel 1'],
    ['01.1', 'Sub 1'],
    ['01.2', 'Sub 2'],
    ['01.3', 'Sub 3'],
    ['01.4', 'Sub dari Claude'],
    ['02', 'Panel 2'],
    ['03', 'Panel 3'],
    ['04', 'Dari Claude'],
    ['05', 'Panel 5'],
  ]);
});

test('Perintah ke Claude (panel-plan): judul bawaan mengikuti letak akhir, judul panel lama tidak diubah', () => {
  const { sceneId, induk, subs } = withSubs();
  const made = store.applyPanelPlan(projectId, sceneId, {
    adds: [
      { ...shot(), after: induk.id }, // sesudah panel utama 01: panel utama 02
      { ...shot(), after: subs[0].id }, // sesudah sub 01.1: sub sejajar 01.2
      { ...shot(), after: null, parentId: induk.id }, // place "sub": sub terakhir induk
      { ...shot(), after: null }, // di akhir scene: panel utama terakhir
      { ...shot('Judul dari Claude'), after: null },
    ],
  });
  const codes = new Map(tree(sceneId).map(([code, title], index) => [scene(sceneId).panels[index].id, [code, title]]));
  assert.deepEqual(made.map((panel) => codes.get(panel.id)), [
    ['02', 'Panel 2'],
    ['01.2', 'Sub 2'],
    ['01.4', 'Sub 4'],
    ['04', 'Panel 4'],
    ['05', 'Judul dari Claude'],
  ]);
  // Panel lama yang bergeser nomornya tetap memakai judul lamanya.
  assert.deepEqual(tree(sceneId), [
    ['01', 'Panel 1'],
    ['01.1', 'Sub 1'],
    ['01.2', 'Sub 2'],
    ['01.3', 'Sub 2'],
    ['01.4', 'Sub 4'],
    ['02', 'Panel 2'],
    ['03', 'Panel 2'],
    ['04', 'Panel 4'],
    ['05', 'Judul dari Claude'],
  ]);
});
