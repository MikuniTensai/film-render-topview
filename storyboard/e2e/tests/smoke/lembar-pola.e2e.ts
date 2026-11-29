// Pola tata letak lembar Codex dan potongan berasio frame (perubahan Tia 29 Nov 2026, kontrak-aset.md 10.10). Rencana
// Codex dihitung server tanpa menjalankan Codex, jadi dialog Generate bisa diuji sampai rencana walau Codex tidak
// terpasang di lab. Aset bergambar dibuat lewat rute unggah aplikasi dengan PNG sintetis kecil.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import pngjs from 'pngjs';
import { namaUnik, nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

// Aturan putaran 9 Tia (putusan Ay 29 Nov 2026: wajah lebih penting): pola hanya mengisi tempat yang tidak terpakai
// acuan aset dan tidak pernah menggeser detail wajah.
const MAX = 5;
const guideIn = (slot: number) => `Pola grid 16:9 ikut sebagai lampiran ${slot} dari ${MAX}, di tempat yang tidak terpakai acuan aset.`;
const GUIDE_OUT = `Pola grid 16:9 tidak ikut karena ${MAX} lampiran terpakai untuk acuan aset; potongan tetap diambil 16:9 dari tengah sel.`;
const GUIDE_LINE = (slot: number) =>
  `<<@image${slot}>> is the layout guide for this sheet, not a picture to draw: each grey box marks where one frame goes, numbered left to right and top to bottom. Draw every frame exactly inside its box, at the box's shape and size, and keep everything outside the boxes plain white. Do not copy the guide's grey fill or outlines.`;

/** PNG polos 8 x 8 berwarna `shade`, cukup untuk lolos cek unggah (PNG atau JPEG). */
function png(shade: number) {
  const image = new pngjs.PNG({ width: 8, height: 8 });
  image.data.fill(shade);
  for (let at = 3; at < image.data.length; at += 4) image.data[at] = 255;
  return pngjs.PNG.sync.write(image);
}

async function upload(baseUrl: string, projectId: string, assetId: string, kind: 'images' | 'faces', shade: number) {
  const res = await fetch(`${baseUrl}/api/projects/${projectId}/assets/${assetId}/${kind}?name=uji-${shade}.png`, {
    method: 'POST',
    headers: { 'content-type': 'image/png' },
    body: png(shade),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`unggah ${kind} -> ${res.status}: ${data.error}`);
  return data.asset;
}

/**
 * Proyek 16:9 dengan induk lembar Codex berempat sub. `props`: jumlah aset prop bergambar; `faces`: jumlah detail wajah
 * satu Karakter bergambar (null tanpa Karakter). Semua aset dipilih sub pertama, jadi ikut acuan lembar.
 */
async function guideProject(baseUrl: string, { props = 0, faces = null as number | null } = {}) {
  const api = nitemovie(baseUrl);
  const projectId = await api.newProject(namaUnik('Proyek pola lembar'));
  const sceneId = await api.newScene(projectId, { title: 'Scene Pola' });
  const parentId = await api.newPanel(projectId, sceneId, { title: 'Induk pola', prompt: 'Empat shot penari.', storyboardSheet: true, model: 'codex' });
  const subIds: string[] = [];
  for (const n of [1, 2, 3, 4]) subIds.push(await api.newPanel(projectId, sceneId, { title: `Shot pola ${n}`, prompt: `Shot ${n} penari.` }, parentId));
  const assetIds: string[] = [];
  let faceIds: string[] = [];
  if (faces !== null) {
    const id = await api.newAsset(projectId, { kind: 'character', name: 'Rani Pola', description: 'Penari berkerudung biru.' });
    await upload(baseUrl, projectId, id, 'images', 40);
    for (let n = 0; n < faces; n += 1) faceIds = (await upload(baseUrl, projectId, id, 'faces', 80 + n * 30)).faceImages.map((face: any) => face.id);
    assetIds.push(id);
  }
  for (let n = 0; n < props; n += 1) {
    const id = await api.newAsset(projectId, { kind: 'prop', name: `Prop pola ${n + 1}`, description: `Benda uji ${n + 1}.` });
    await upload(baseUrl, projectId, id, 'images', 200 - n * 20);
    assetIds.push(id);
  }
  if (assetIds.length) await api.call('PATCH', `/projects/${projectId}/panels/${subIds[0]}`, { assetIds });
  return { api, projectId, parentId, faceIds };
}

async function openSheetDialog(app: any, screen: any, projectId: string) {
  await app.open(projectPath(projectId));
  await screen.getByRole('button', 'Generate lembar storyboard').tap();
  return screen.getByRole('dialog', 'Generate lembar storyboard');
}

/** Ukuran PNG dari header IHDR. */
const pngSize = (bytes: Buffer) => ({ width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) });

describe('pola tata letak lembar Codex', { tags: ['smoke'] }, () => {
  test.for([
    ['tanpa aset', 0, 1],
    ['empat gambar utama', 4, 5],
  ] as [string, number, number][])('%s: dialog menyebut pola ikut sebagai lampiran terakhir', async ([, props, slot], { app, screen }) => {
    const { api, projectId, parentId } = await guideProject(app.baseUrl, { props });

    const dialog = await openSheetDialog(app, screen, projectId);

    await expect(dialog.getByText(guideIn(slot), { exact: true })).toBeVisible();
    await expect(dialog.getByText(GUIDE_OUT)).toHaveCount(0);
    const { items } = await api.preview(projectId, [parentId]);
    expect(items[0].inputs.length).toBe(slot);
    expect(items[0].inputs.at(-1).text).toBe(GUIDE_LINE(slot));
    expect(items[0].notes).toContain(guideIn(slot));
  });

  test('Karakter dengan 3 detail wajah: semua detail wajah dikirim dan pola mengisi tempat kelima yang kosong', async ({ app, screen }) => {
    const { api, projectId, parentId, faceIds } = await guideProject(app.baseUrl, { faces: 3 });
    expect(faceIds).toHaveLength(3);

    const dialog = await openSheetDialog(app, screen, projectId);

    await expect(dialog.getByText(guideIn(5), { exact: true })).toBeVisible();
    const row = dialog.getByRole('list', 'Aset panel Induk pola').getByRole('listitem').filter({ hasText: 'Rani Pola' });
    await expect(row).toContainText('Gambar utama dan 3 detail wajah, deskripsi');
    for (const n of [1, 2, 3]) await expect(row.getByRole('img', `Detail wajah ${n} Rani Pola`)).toBeVisible();
    await expect(dialog.getByText('detail wajah tidak dikirim', { exact: false })).toHaveCount(0);
    // Ringkasan menghitung gambar aset saja (4), bukan lampiran termasuk pola (5).
    await expect(dialog.getByText('4 gambar acuan dari 1 aset ikut dikirim: Rani Pola.', { exact: true })).toBeVisible();
    const { items } = await api.preview(projectId, [parentId]);
    expect(items[0].references[0].faceNodeIds).toEqual(faceIds);
    expect(items[0].droppedFaces).toBe(0);
    expect(items[0].inputs.length).toBe(5);
    expect(items[0].inputs.at(-1).text).toBe(GUIDE_LINE(5));
  });

  test('Karakter dengan 4 detail wajah: keempatnya dikirim dan pola tidak ikut', async ({ app, screen }) => {
    const { api, projectId, parentId, faceIds } = await guideProject(app.baseUrl, { faces: 4 });
    expect(faceIds).toHaveLength(4);

    const dialog = await openSheetDialog(app, screen, projectId);

    await expect(dialog.getByText(GUIDE_OUT, { exact: true })).toBeVisible();
    await expect(dialog.getByText('ikut sebagai lampiran', { exact: false })).toHaveCount(0);
    const row = dialog.getByRole('list', 'Aset panel Induk pola').getByRole('listitem').filter({ hasText: 'Rani Pola' });
    await expect(row).toContainText('Gambar utama dan 4 detail wajah, deskripsi');
    for (const n of [1, 2, 3, 4]) await expect(row.getByRole('img', `Detail wajah ${n} Rani Pola`)).toBeVisible();
    await expect(dialog.getByText('detail wajah tidak dikirim', { exact: false })).toHaveCount(0);
    await expect(dialog.getByText('5 gambar acuan dari 1 aset ikut dikirim: Rani Pola.', { exact: true })).toBeVisible();
    const { items } = await api.preview(projectId, [parentId]);
    expect(items[0].references[0].faceNodeIds).toEqual(faceIds);
    expect(items[0].droppedFaces).toBe(0);
    expect(items[0].inputs.length).toBe(5);
    expect(items[0].inputs.some((input: any) => input.layout || input.text.includes('layout guide'))).toBe(false);
  });

  test('lima gambar utama: pola tidak ikut dan dialog menjelaskan sebabnya', async ({ app, screen }) => {
    // Empat prop dan satu Karakter berdetail wajah: gambar utama mengisi kelima tempat, detail wajahnya juga tidak ikut.
    const { api, projectId, parentId } = await guideProject(app.baseUrl, { props: 4, faces: 1 });

    const dialog = await openSheetDialog(app, screen, projectId);

    await expect(dialog.getByText(GUIDE_OUT, { exact: true })).toBeVisible();
    await expect(dialog.getByText('ikut sebagai lampiran', { exact: false })).toHaveCount(0);
    const { items } = await api.preview(projectId, [parentId]);
    expect(items[0].inputs.length).toBe(5);
    expect(items[0].inputs.some((input: any) => input.text.includes('layout guide'))).toBe(false);
    expect(items[0].droppedFaces).toBe(1);
  });

  test.for([
    [1, 3],
    [4, null],
  ] as [number, number | null][])('Karakter %i detail wajah: Lihat prompt akhir di induk lembar Codex sama dengan prompt rencana server', async ([faces, slot], { app, screen, browser }) => {
    // Salinan klien (codexMentions di public/js/aset.js) harus mengikuti aturan pola yang sama dengan server.
    const { api, projectId, parentId } = await guideProject(app.baseUrl, { faces });
    const { items } = await api.preview(projectId, [parentId]);
    if (slot) expect(items[0].composedPrompt).toContain(`${slot}. ${GUIDE_LINE(slot)}`);
    else {
      expect(items[0].composedPrompt).not.toContain('layout guide');
      expect(items[0].composedPrompt).toContain(`5. <<@image5>> is a face close-up of Rani Pola`);
    }
    await app.open(projectPath(projectId));
    const region = screen.getByRole('region', 'Aset di panel ini');

    await region.getByText('Lihat prompt akhir').tap();

    await expect
      .poll(() => browser.evaluate(() => [...document.querySelectorAll('section.panel-assets pre.plan-prompt')].map((node) => node.textContent || '')))
      .toEqual([items[0].composedPrompt]);
  });
});

describe('potongan lembar berasio frame', { tags: ['smoke'] }, () => {
  test('lembar bersel 3:2 di proyek 16:9 dipotong ke frame 16:9 di tengah sel', async ({ app }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.potongRasio);
    const parent = await api.panelByTitle(projectId, 'Induk potong rasio');

    const { panelIds } = await api.call('POST', `/projects/${projectId}/panels/${parent.id}/images/${parent.images[0].id}/crops`);

    expect(panelIds).toHaveLength(4);
    const sizes = [];
    for (const n of [1, 2, 3, 4]) {
      const sub = await api.panelByTitle(projectId, `Frame rasio ${n}`);
      const crop = sub.images.find((image) => image.cropOf?.imageId === parent.images[0].id)!;
      sizes.push(pngSize((await api.imageFile(projectId, crop.unboxedFile || crop.file)).bytes!));
    }
    // Sel 300 x 200: kotak 16:9 terbesar 300 x 169 (bukan 300 x 200 seperti sebelum perubahan).
    expect(sizes).toEqual(Array.from({ length: 4 }, () => ({ width: 300, height: 169 })));
  });
});
