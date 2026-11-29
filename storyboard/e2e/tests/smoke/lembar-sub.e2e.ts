// "Perbarui lembar dari gambar sub" (kontrak-sub-adegan.md bagian 10), dengan data seed: induk berisi tiga sub,
// dua bergambar dan satu belum. Sengaja tidak menegaskan sub mana yang gambarnya dipakai: aturan gambar aktif sub
// sedang diubah Tia.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

const REFRESH = 'Perbarui lembar dari gambar sub';

describe('lembar dari gambar sub', { tags: ['smoke'] }, () => {
  test('tombol Perbarui lembar tampil hanya di panel yang punya sub', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.lembarSusun);
    await app.open(projectPath(projectId));
    const tree = screen.getByRole('navigation', 'Daftar scene');
    await tree.getByRole('button', { name: /Induk lembar/ }).tap();
    await screen.getByRole('button', REFRESH).waitFor();

    await tree.getByRole('button', { name: /Panel tanpa sub/ }).tap();

    await expect(screen.getByRole('heading', 'Panel tanpa sub', { level: 2 })).toBeVisible();
    await expect(screen.getByRole('button', REFRESH)).toHaveCount(0);
  });

  test('Perbarui lembar membuat versi lembar baru yang jadi gambar aktif induk', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.lembarSusun);
    await app.open(projectPath(projectId));
    await screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: /Induk lembar/ }).tap();

    await screen.getByRole('button', REFRESH).tap();

    await expect(screen.getByRole('status').filter({ hasText: 'Lembar Panel 01 diperbarui dari gambar 2 sub adegan.' })).toBeVisible();
    await expect(screen.getByText(/disusun dari gambar sub adegan/)).toBeVisible();
    const parent = await api.panelByTitle(projectId, 'Induk lembar');
    expect(parent.images).toHaveLength(1);
    expect(parent.activeImageId).toBe(parent.images[0].id);
    expect(parent.images[0].composedOf).toBeTruthy();
  });

  test('menekan Perbarui lembar lagi tanpa perubahan tidak membuat versi baru', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.lembarUlang);
    await app.open(projectPath(projectId));
    await screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: /Induk lembar/ }).tap();
    await screen.getByRole('button', REFRESH).tap();
    await screen.getByRole('status').filter({ hasText: 'diperbarui dari gambar' }).waitFor();
    await screen.getByRole('button', 'Tutup pesan').tap();

    await screen.getByRole('button', REFRESH).tap();

    await expect(
      screen.getByRole('status').filter({ hasText: 'Lembar Panel 01 sudah memakai gambar sub adegan yang sekarang. Tidak ada versi baru.' }),
    ).toBeVisible();
    expect((await api.panelByTitle(projectId, 'Induk lembar')).images).toHaveLength(1);
  });

  test('induk yang sub-nya belum bergambar menonaktifkan tombol dengan penjelasan', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.lembarKosong);

    await app.open(projectPath(projectId));

    const button = screen.getByRole('button', REFRESH);
    await expect(button).toBeDisabled();
    await expect(screen.getByText(/Belum bisa dipakai: belum ada sub adegan yang punya gambar\./)).toBeVisible();
  });
});
