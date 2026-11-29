// Tes regresi B4 (LAPORAN.md bagian 18.4, dulu repro bugbash). Ringkasan acuan di dialog Generate lembar Codex sempat
// menghitung pola tata letak sebagai gambar acuan milik aset: Karakter dengan satu gambar utama tanpa detail wajah
// tertulis "2 gambar acuan dari 1 aset ikut dikirim". Diperbaiki Tia putaran 9 (assetInputCount di public/js/aset.js).
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import pngjs from 'pngjs';
import { namaUnik, nitemovie, projectPath } from '../../helpers/nitemovie.ts';

function png(shade: number) {
  const image = new pngjs.PNG({ width: 8, height: 8 });
  image.data.fill(shade);
  for (let at = 3; at < image.data.length; at += 4) image.data[at] = 255;
  return pngjs.PNG.sync.write(image);
}

describe('ringkasan acuan lembar Codex tanpa pola', { tags: ['smoke'] }, () => {
  test('Karakter satu gambar tanpa detail wajah: ringkasan acuan menyebut 1 gambar dari aset, bukan 2', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.newProject(namaUnik('Proyek pola hitung'));
    const sceneId = await api.newScene(projectId, { title: 'Scene Pola Hitung' });
    const parentId = await api.newPanel(projectId, sceneId, { title: 'Induk pola hitung', prompt: 'Empat shot.', storyboardSheet: true, model: 'codex' });
    const subIds: string[] = [];
    for (const n of [1, 2, 3, 4]) subIds.push(await api.newPanel(projectId, sceneId, { title: `Shot hitung ${n}`, prompt: `Shot ${n}.` }, parentId));
    const assetId = await api.newAsset(projectId, { kind: 'character', name: 'Rani Hitung', description: 'Penari.' });
    const res = await fetch(`${app.baseUrl}/api/projects/${projectId}/assets/${assetId}/images?name=rani.png`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: png(60) });
    expect(res.status).toBe(200);
    await api.call('PATCH', `/projects/${projectId}/panels/${subIds[0]}`, { assetIds: [assetId] });
    const { items } = await api.preview(projectId, [parentId]);
    // Rencana server: 1 gambar aset + pola = 2 lampiran.
    expect(items[0].inputs.length).toBe(2);
    expect(items[0].references).toHaveLength(1);

    await app.open(projectPath(projectId));
    await screen.getByRole('button', 'Generate lembar storyboard').tap();
    const dialog = screen.getByRole('dialog', 'Generate lembar storyboard');
    await dialog.getByText('ikut sebagai lampiran 2 dari 5', { exact: false }).waitFor();

    // Yang dikirim dari aset hanya gambar utamanya; pola sudah dijelaskan di catatan tersendiri.
    await expect(dialog.getByText('2 gambar acuan dari 1 aset ikut dikirim', { exact: false })).toHaveCount(0);
    await expect(dialog.getByText('1 gambar acuan ikut dikirim: Rani Hitung.', { exact: true })).toBeVisible();
  });
});
