// Aturan "terbaru, kecuali Tandai" untuk "Perbarui lembar dari gambar sub" (kontrak-sub-adegan.md bagian 11.1,
// newestCrop dan composeSubSheet di server/store.mjs). Data seed (scripts/seed.mjs, cropProject): induk 01 dengan
// lembar lama (27 Nov) dan lembar baru (28 Nov) yang sama-sama sudah dipotong ke empat sub lewat cropSheetImage.
// Sebelum ditekan: 01.1 dan 01.3 aktif di potongan lama (versi 1), 01.2 di potongan baru (versi 2), 01.4 di gambar
// buatannya sendiri (versi 3). Tes ini tidak berlaku untuk snapshot 15:51: aturan dan `moved` baru ada sejak 16:48.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { CROP_SUBS, SEED } from '../../scripts/seed.mjs';

const REFRESH = 'Perbarui lembar dari gambar sub';

/** Id potongan lembar (yang masih ada atau sudah dihapus) per sub, dan gambar buatan sub 01.4. */
async function cropState(baseUrl: string, title: string) {
  const api = nitemovie(baseUrl);
  const projectId = await api.projectIdByTitle(title);
  const parent = await api.panelByTitle(projectId, 'Induk potongan');
  const newSheet = parent.images.find((image) => image.storyboard && !image.composedOf && image.createdAt === '2026-11-28T09:00:00.000Z')!;
  const subs = await Promise.all(CROP_SUBS.map((name) => api.panelByTitle(projectId, name)));
  const newCrop = (index: number) => subs[index].images.find((image: any) => image.cropOf?.imageId === newSheet.id)!.id;
  return { api, projectId, newCrop, ownImage: subs[3].images.find((image: any) => !image.cropOf)!.id };
}

const activeOf = async (state: Awaited<ReturnType<typeof cropState>>, index: number) =>
  (await state.api.panelByTitle(state.projectId, CROP_SUBS[index])).activeImageId;

describe('lembar dari potongan lembar', { tags: ['smoke'] }, () => {
  test('sub yang aktif di potongan lama pindah ke potongan lembar terbaru dan pesannya menyebut jumlahnya', async ({ app, screen }) => {
    const state = await cropState(app.baseUrl, SEED.lembarPotongan);
    await app.open(projectPath(state.projectId));
    const tree = screen.getByRole('navigation', 'Daftar scene');
    await tree.getByRole('button', { name: /Induk potongan/ }).tap();

    await screen.getByRole('button', REFRESH).tap();
    const notice = screen.getByRole('status').filter({ hasText: 'Lembar Panel 01' });
    await notice.waitFor();
    await tree.getByRole('button', { name: /Potongan satu/ }).tap();

    await expect(notice).toContainText('Lembar Panel 01 diperbarui dari gambar 4 sub adegan. Gambar aktif 2 sub adegan dipindah ke yang terbaru.');
    const versions = screen.getByRole('group', 'Versi gambar panel ini');
    await expect(versions.getByRole('button', 'Versi 2, potongan lembar induk')).toHaveAttribute('aria-pressed', 'true');
    await expect(versions.getByRole('button', 'Versi 1, potongan lembar induk')).toHaveAttribute('aria-pressed', 'false');
    expect(await activeOf(state, 0)).toBe(state.newCrop(0));
    expect(await activeOf(state, 1)).toBe(state.newCrop(1));
    expect(await activeOf(state, 2)).toBe(state.newCrop(2));
  });

  test('sub yang memakai gambar buatannya sendiri tidak dipindah', async ({ app, screen }) => {
    const state = await cropState(app.baseUrl, SEED.lembarPotongan);
    await app.open(projectPath(state.projectId));
    const tree = screen.getByRole('navigation', 'Daftar scene');
    await tree.getByRole('button', { name: /Induk potongan/ }).tap();

    await screen.getByRole('button', REFRESH).tap();
    await screen.getByRole('status').filter({ hasText: 'Lembar Panel 01' }).waitFor();
    await tree.getByRole('button', { name: /Potongan empat/ }).tap();

    const versions = screen.getByRole('group', 'Versi gambar panel ini');
    await expect(versions.getByRole('button', 'Versi 3')).toHaveAttribute('aria-pressed', 'true');
    await expect(versions.getByRole('button', 'Versi 2, potongan lembar induk')).toHaveAttribute('aria-pressed', 'false');
    expect(await activeOf(state, 3)).toBe(state.ownImage);
  });

  test('lembar susunan jadi gambar aktif induk', async ({ app, screen }) => {
    const state = await cropState(app.baseUrl, SEED.lembarPotongan);
    await app.open(projectPath(state.projectId));
    await screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: /Induk potongan/ }).tap();

    await screen.getByRole('button', REFRESH).tap();
    await screen.getByRole('status').filter({ hasText: 'Lembar Panel 01' }).waitFor();

    await expect(screen.getByText(/lembar storyboard 4 frame, disusun dari gambar sub adegan/)).toBeVisible();
    const parent = await state.api.panelByTitle(state.projectId, 'Induk potongan');
    const active = parent.images.find((image) => image.id === parent.activeImageId);
    expect(active?.composedOf).toBeTruthy();
    expect(parent.images.filter((image) => image.composedOf)).toHaveLength(1);
  });

  test('menekan Perbarui lembar lagi tidak membuat versi baru dan tidak memindah sub', async ({ app, screen }) => {
    const state = await cropState(app.baseUrl, SEED.lembarPotonganUlang);
    await app.open(projectPath(state.projectId));
    await screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: /Induk potongan/ }).tap();
    await screen.getByRole('button', REFRESH).tap();
    await screen.getByRole('status').filter({ hasText: 'diperbarui dari gambar 4 sub adegan' }).waitFor();
    await screen.getByRole('button', 'Tutup pesan').tap();

    await screen.getByRole('button', REFRESH).tap();

    const notice = screen.getByRole('status').filter({ hasText: 'Lembar Panel 01' });
    await expect(notice).toContainText('Lembar Panel 01 sudah memakai gambar sub adegan yang sekarang. Tidak ada versi baru.');
    await expect(notice).not.toContainText('dipindah');
    const parent = await state.api.panelByTitle(state.projectId, 'Induk potongan');
    expect(parent.images.filter((image) => image.composedOf)).toHaveLength(1);
    expect(parent.images).toHaveLength(3);
  });

  test('sub yang potongannya dari lembar yang sudah dihapus tetap pindah ke potongan lembar terbaru', async ({ app, screen }) => {
    const state = await cropState(app.baseUrl, SEED.lembarTerhapus);
    await app.open(projectPath(state.projectId));
    await screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: /Induk potongan/ }).tap();

    await screen.getByRole('button', REFRESH).tap();

    await expect(screen.getByRole('status').filter({ hasText: 'Lembar Panel 01' })).toContainText(
      'Lembar Panel 01 diperbarui dari gambar 4 sub adegan. Gambar aktif 2 sub adegan dipindah ke yang terbaru.',
    );
    expect(await activeOf(state, 0)).toBe(state.newCrop(0));
    expect(await activeOf(state, 2)).toBe(state.newCrop(2));
    expect(await activeOf(state, 3)).toBe(state.ownImage);
  });
});
