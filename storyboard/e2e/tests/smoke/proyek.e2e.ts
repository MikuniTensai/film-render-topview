// Alur dasar Ay: menu proyek, scene, panel, sub adegan bernomor pohon, isian bertahan sesudah muat ulang.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { namaUnik, nitemovie, projectPath } from '../../helpers/nitemovie.ts';

describe('proyek dan pohon panel', { tags: ['smoke'] }, () => {
  test('membuat proyek kosong dari menu proyek membuka tab Scene', async ({ app, screen, browser }) => {
    const title = namaUnik('Proyek UI');
    await app.open('/');
    await screen.getByLabel('Nama proyek').fill(title);

    for (let step = 0; step < 3; step += 1) await screen.getByRole('button', 'Lanjut').tap();
    await screen.getByRole('button', 'Buat dan buka proyek').tap();

    await expect(screen.getByRole('heading', 'Belum ada scene')).toBeVisible();
    await expect(screen.getByRole('link', { name: `${title}, Ganti proyek` })).toBeVisible();
    await expect(browser).toHaveURL(/#\/p\/pr_[0-9a-f]{12}\/scene$/);
  });

  test('panel dan sub adegan baru bernomor 01, 01.1, 01.2, 02 di Daftar scene', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.newProject(namaUnik('Proyek pohon'));
    await api.newScene(projectId, { title: 'Scene Pohon' });
    await app.open(projectPath(projectId));
    const tree = screen.getByRole('list', 'Panel dan klip scene Scene Pohon');
    const addPanel = screen.getByRole('button', 'Tambah panel', { visible: true });

    await addPanel.tap();
    await tree.getByRole('button', { name: /^01(?![.\d])/ }).waitFor();
    await screen.getByRole('button', 'Tambah sub adegan kosong').tap();
    await tree.getByRole('button', { name: /^01\.1(?![.\d])/ }).waitFor();
    // Sub baru langsung terpilih; induk dipilih lagi supaya sub kedua jadi saudaranya, bukan cucunya.
    await tree.getByRole('button', { name: /^01(?![.\d])/ }).tap();
    await screen.getByRole('button', 'Tambah sub adegan kosong').tap();
    await tree.getByRole('button', { name: /^01\.2(?![.\d])/ }).waitFor();
    await addPanel.tap();

    await expect(tree.getByRole('button', { name: /^\d{2}(\.\d+)*(?![.\d])/ })).toHaveText([
      /^01(?![.\d])/,
      /^01\.1(?![.\d])/,
      /^01\.2(?![.\d])/,
      /^02(?![.\d])/,
    ]);
  });

  test('judul dan Prompt visual panel bertahan sesudah muat ulang', async ({ app, screen, browser }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.newProject(namaUnik('Proyek simpan'));
    const sceneId = await api.newScene(projectId, { title: 'Scene Simpan' });
    await api.newPanel(projectId, sceneId);
    await app.open(projectPath(projectId));

    await screen.getByLabel('Judul panel').fill('Judul tersimpan 🎬 uji');
    await screen.getByRole('combobox', 'Prompt visual').fill('Penari melompat di bawah lampu sorot.');
    await expect
      .poll(async () => (await api.panelByTitle(projectId, 'Judul tersimpan 🎬 uji'))?.prompt, { timeout: 5000 })
      .toBe('Penari melompat di bawah lampu sorot.');
    await browser.reload();

    await expect(screen.getByLabel('Judul panel')).toHaveValue('Judul tersimpan 🎬 uji');
    await expect(screen.getByRole('combobox', 'Prompt visual')).toHaveValue('Penari melompat di bawah lampu sorot.');
  });
});
