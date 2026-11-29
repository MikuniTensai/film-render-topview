// Tes regresi B1 (bug bash 28 Nov 2026, charter muat-ulang): isian dikirim ke server 500 ms sesudah ketikan terakhir
// (SAVE_DELAY di public/js/store.js), dan dulu ketikan yang langsung diikuti muat ulang hilang. Diperbaiki Tia
// 28 Nov 2026: ketikan tertunda dikirim dengan fetch keepalive saat pagehide atau visibilitychange ke hidden.
// Hanya jalur browser (muat ulang); penutupan jendela NiteMovie, logoff, dan shutdown Windows tidak tercakup e2e.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { namaUnik, nitemovie, projectPath } from '../../helpers/nitemovie.ts';

describe('isian panel dan muat ulang', { tags: ['smoke'] }, () => {
  test('judul panel yang diketik tepat sebelum muat ulang tetap tersimpan', async ({ app, screen, browser }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.newProject(namaUnik('BB ketikan'));
    const sceneId = await api.newScene(projectId, { title: 'Scene Ketikan' });
    await api.newPanel(projectId, sceneId, { title: 'Judul awal' });
    await app.open(projectPath(projectId));
    await expect(screen.getByLabel('Judul panel')).toHaveValue('Judul awal');

    await screen.getByLabel('Judul panel').fill('Judul baru sebelum muat ulang');
    await browser.reload();

    await expect(screen.getByLabel('Judul panel')).toHaveValue('Judul baru sebelum muat ulang');
  });
});
