// Tombol "Hapus versi ini" di sebelah Tandai (kontrak-sub-adegan.md bagian 12, installer 28 Nov 2026 22:29).
// Data seed (scripts/seed.mjs, seedRound5): "Uji Hapus Versi" berisi Panel hapus dan Panel sibuk (tiga versi, versi 2
// aktif), Panel batal (tiga versi, versi 3 aktif), dan Panel tandai menunggu (versi 2 hasil Tandai yang belum
// diputuskan); "Uji Hapus Lembar Sub" berisi Induk dialog dan Induk hapus, masing-masing satu lembar 2 x 2 yang sudah
// dipotong ke empat sub.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { injectPanelJob, nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

const DELETE = 'Hapus versi ini';
const TRASH = 'Berkasnya dipindah ke folder trash proyek, jadi masih bisa diambil lagi secara manual.';

describe('hapus versi di sebelah Tandai', { tags: ['smoke'] }, () => {
  test('dialog konfirmasi menyebut jenis dan nomor versi yang sedang tampil', async ({ app, screen }) => {
    const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.hapusVersi);
    await app.open(projectPath(projectId));
    await screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: /Panel sibuk/ }).tap();

    await screen.getByRole('button', DELETE).tap();

    await expect(screen.getByRole('dialog', 'Hapus gambar ini?')).toContainText(
      `Gambar panel ini (versi 2) dikeluarkan dari panel. ${TRASH} Versi terakhir yang tersisa menjadi gambar aktif panel ini.`,
    );
  });

  test('Batal di dialog tidak menghapus versi apa pun', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.hapusVersi);
    const before = await api.panelByTitle(projectId, 'Panel batal');
    await app.open(projectPath(projectId));
    await screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: /Panel batal/ }).tap();
    await screen.getByRole('button', DELETE).tap();

    await screen.getByRole('dialog', 'Hapus gambar ini?').getByRole('button', 'Batal').tap();

    await expect(screen.getByRole('dialog', 'Hapus gambar ini?')).toHaveCount(0);
    await expect(screen.getByRole('group', 'Versi gambar panel ini').getByRole('button')).toHaveCount(3);
    const after = await api.panelByTitle(projectId, 'Panel batal');
    expect(after.images.map((image) => image.id)).toEqual(before.images.map((image) => image.id));
    expect(after.activeImageId).toBe(before.activeImageId);
  });

  test('Hapus gambar membuang versi yang tampil ke trash dan versi terakhir yang tersisa jadi aktif', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.hapusVersi);
    const before = await api.panelByTitle(projectId, 'Panel hapus');
    await app.open(projectPath(projectId));
    await screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: /Panel hapus/ }).tap();
    await screen.getByRole('button', DELETE).tap();

    await screen.getByRole('dialog', 'Hapus gambar ini?').getByRole('button', 'Hapus gambar').tap();

    const versions = screen.getByRole('group', 'Versi gambar panel ini');
    await expect(versions.getByRole('button')).toHaveCount(2);
    await expect(versions.getByRole('button', 'Versi 2')).toHaveAttribute('aria-pressed', 'true');
    const after = await api.panelByTitle(projectId, 'Panel hapus');
    expect(after.images.map((image) => image.id)).toEqual([before.images[0].id, before.images[2].id]);
    expect(after.activeImageId).toBe(before.images[2].id);
    expect((await api.imageFile(projectId, before.images[1].file)).status).toBe(404);
  });

  test('tombol Hapus versi ini mati selama panel membuat gambar', async ({ app, screen, browser }) => {
    const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.hapusVersi);
    await injectPanelJob(browser, app.baseUrl, projectId, 'Panel sibuk', () => ({
      status: 'running',
      engine: 'topview',
      model: 'seed-uji',
      modelName: 'Seed uji',
      startedAt: new Date().toISOString(),
      nodeId: 'node-uji',
      taskId: 'task-uji',
    }));
    await app.open(projectPath(projectId));

    await screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: /Panel sibuk/ }).tap();

    await expect(screen.getByRole('button', DELETE)).toBeDisabled();
    await expect(
      screen.getByText('Panel ini sedang membuat gambar. Tandai dan Hapus bisa dipakai lagi sesudah gambarnya jadi atau pembuatannya dihentikan.'),
    ).toBeVisible();
  });

  test('tombol Hapus versi ini mati selama Tandai berjalan', async ({ app, screen, browser }) => {
    const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.hapusVersi);
    await injectPanelJob(browser, app.baseUrl, projectId, 'Panel sibuk', (panel) => ({
      kind: 'mark',
      engine: 'codex',
      status: 'running',
      model: 'codex',
      modelName: 'Codex',
      startedAt: new Date().toISOString(),
      fromImageId: panel.activeImageId,
      marks: [{ id: 'mk_uji', box: { x: 112, y: 42, side: 96 }, scope: 'face', instruction: 'Rapikan wajah penari.' }],
    }));
    await app.open(projectPath(projectId));

    await screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: /Panel sibuk/ }).tap();

    await expect(screen.getByText('Tandai: bagian bertanda sedang dibuat Codex di PC ini')).toBeVisible();
    await expect(screen.getByRole('button', DELETE)).toBeDisabled();
  });

  test('tombol Hapus versi ini tidak tampil selagi hasil Tandai menunggu keputusan', async ({ app, screen }) => {
    const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.hapusVersi);
    await app.open(projectPath(projectId));

    await screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: /Panel tandai menunggu/ }).tap();

    await expect(screen.getByRole('status').filter({ hasText: 'Versi 2 jadi.' })).toContainText('Belum dipakai: gambar aktif masih versi 1.');
    await expect(screen.getByRole('button', DELETE)).toHaveCount(0);
  });

  test('dialog untuk lembar dari sub adegan menyebut potongannya di sub tidak ikut terhapus', async ({ app, screen }) => {
    const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.hapusLembar);
    await app.open(projectPath(projectId));
    await screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: /Induk dialog/ }).tap();

    await screen.getByRole('button', DELETE).tap();

    await expect(screen.getByRole('dialog', 'Hapus gambar ini?')).toContainText(
      `Lembar storyboard ini (versi 1) dikeluarkan dari panel. ${TRASH} Potongannya di sub adegan tidak ikut terhapus. Panel ini jadi tanpa gambar.`,
    );
  });

  test('menghapus lembar dari sub adegan menyisakan potongannya di keempat sub', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.hapusLembar);
    const parent = await api.panelByTitle(projectId, 'Induk hapus');
    const sheet = parent.images[0];
    const subsBefore = await Promise.all([1, 2, 3, 4].map((n) => api.panelByTitle(projectId, `Frame hapus ${n}`)));
    await app.open(projectPath(projectId));
    await screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: /Induk hapus/ }).tap();
    await screen.getByRole('button', DELETE).tap();

    await screen.getByRole('dialog', 'Hapus gambar ini?').getByRole('button', 'Hapus gambar').tap();

    await expect(screen.getByRole('button', DELETE)).toHaveCount(0);
    const after = await api.panelByTitle(projectId, 'Induk hapus');
    expect(after.images).toEqual([]);
    expect(after.activeImageId).toBeNull();
    const subsAfter = await Promise.all([1, 2, 3, 4].map((n) => api.panelByTitle(projectId, `Frame hapus ${n}`)));
    expect(subsAfter.map((sub) => sub.images.filter((image) => image.cropOf?.imageId === sheet.id).length)).toEqual([1, 1, 1, 1]);
    expect(subsAfter.map((sub) => sub.activeImageId)).toEqual(subsBefore.map((sub) => sub.activeImageId));
    expect((await api.imageFile(projectId, sheet.file)).status).toBe(404);
  });
});
