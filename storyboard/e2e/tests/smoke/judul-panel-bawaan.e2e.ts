// Tes regresi B3 (bug bash 28 Nov 2026, charter lembar dan ekstrem): judul bawaan panel utama baru dulu dihitung dari
// jumlah semua panel scene termasuk sub, jadi panel utama 02 sesudah induk bersub dua berjudul "Panel 4". Diperbaiki
// Tia 28 Nov 2026 (server/store.mjs): judul bawaan dari letak akhir panel, panel utama ke-n "Panel n", sub ke-n "Sub n".
// Kelompok smoke: tambah panel adalah alur inti tab Scene dan tesnya cepat.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { namaUnik, nitemovie, projectPath } from '../../helpers/nitemovie.ts';

describe('judul bawaan panel', { tags: ['smoke'] }, () => {
  test('panel utama baru sesudah sub adegan berjudul sesuai nomornya', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.newProject(namaUnik('BB judul'));
    const sceneId = await api.newScene(projectId, { title: 'Scene Judul' });
    const parentId = await api.newPanel(projectId, sceneId);
    await api.newPanel(projectId, sceneId, {}, parentId);
    await api.newPanel(projectId, sceneId, {}, parentId);
    await app.open(projectPath(projectId));
    await screen.getByRole('list', 'Panel dan klip scene Scene Judul').getByRole('button', { name: /^01\.2(?![.\d])/ }).waitFor();

    await screen.getByRole('button', 'Tambah panel', { visible: true }).tap();
    await screen.getByText('Panel 02', { exact: true, visible: true }).waitFor();

    await expect(screen.getByLabel('Judul panel')).toHaveValue('Panel 2');
  });
});
