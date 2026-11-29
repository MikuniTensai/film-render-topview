// Deretan versi gambar panel (data seed: tiga gambar sintetis, versi 3 aktif).
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

describe('deretan versi gambar', { tags: ['smoke'] }, () => {
  test('versi yang dipilih jadi gambar aktif dan bertahan sesudah muat ulang', async ({ app, screen, browser }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.versiPilih);
    const before = await api.panelByTitle(projectId, 'Panel tiga versi');
    await app.open(projectPath(projectId));
    const versions = screen.getByRole('group', 'Versi gambar panel ini');
    await expect(versions.getByRole('button', 'Versi 3')).toHaveAttribute('aria-pressed', 'true');

    await versions.getByRole('button', 'Versi 1').tap();
    await expect.poll(async () => (await api.panelByTitle(projectId, 'Panel tiga versi')).activeImageId).toBe(before.images[0].id);
    await browser.reload();

    await expect(versions.getByRole('button', 'Versi 1')).toHaveAttribute('aria-pressed', 'true');
    await expect(versions.getByRole('button', 'Versi 3')).toHaveAttribute('aria-pressed', 'false');
  });

  test('menghapus versi aktif lewat dialog Gambar menyisakan dua versi', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.versiHapus);
    const before = await api.panelByTitle(projectId, 'Panel tiga versi');
    await app.open(projectPath(projectId));
    await screen.getByRole('button', { name: /Buka ukuran penuh\.$/ }).tap();
    await screen.getByRole('dialog', 'Scene Versi / Panel tiga versi').getByRole('button', 'Hapus').tap();

    await screen.getByRole('dialog', 'Hapus gambar ini?').getByRole('button', 'Hapus gambar').tap();

    await expect(screen.getByRole('group', 'Versi gambar panel ini').getByRole('button')).toHaveCount(2);
    const after = await api.panelByTitle(projectId, 'Panel tiga versi');
    expect(after.images.map((image) => image.id)).toEqual(before.images.slice(0, 2).map((image) => image.id));
    expect(after.activeImageId).toBe(before.images[1].id);
  });
});
