// Panah varian di dialog Gambar dan sakelar kunci wajah di layar 360 px (fitur Tia 29 Nov 2026). Masuk rilis, bukan
// smoke: tata letak sempit jarang berubah, cukup dicek sebelum build installer. Data seed: seedRound9.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { namaUnik, nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

describe('panah varian dan kunci wajah di layar 360 px', { tags: ['rilis'] }, () => {
  test('dialog varian di 360 px tidak meluber, tombol varian paling sedikit 44 px, dan ketukan Varian berikutnya melewati varian gagal', async ({ app, screen, browser }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.panahLihat);
    const variant3 = (await api.panelByTitle(projectId, 'Induk panah')).images.find((image) => image.variantOf?.index === 3 && image.variantOf.directed)!;
    await browser.setViewport({ width: 360, height: 780 });
    await app.open(projectPath(projectId));
    await screen.getByRole('region', 'Varian lembar storyboard').getByRole('button', 'Varian 1 dari 4. Buka ukuran penuh.').tap();
    const dialog = screen.getByRole('dialog', 'Scene Panah / Induk panah');
    await dialog.getByTestId('varian-nav').waitFor();

    const size = await browser.evaluate(() => {
      const box = document.querySelector('dialog[open] [data-testid="varian-nav"]')!;
      const small = [...box.querySelectorAll('button')]
        .map((node) => ({ label: node.textContent!.trim(), rect: node.getBoundingClientRect() }))
        .filter(({ rect }) => rect.height < 44 || rect.width < 44)
        .map(({ label, rect }) => `${label}: ${Math.round(rect.width)}x${Math.round(rect.height)}`);
      const wide = [...document.querySelectorAll('dialog[open] *')]
        .filter((node) => node.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5)
        .map((node) => `${node.tagName}.${node.className}`);
      return { page: document.documentElement.scrollWidth, small, wide };
    });
    await dialog.getByRole('button', 'Varian berikutnya').tap();

    await expect.poll(() => browser.evaluate(() => document.querySelector('dialog[open] .lightbox-image img')!.getAttribute('src')!.split('/').pop())).toBe(variant3.file);
    expect(size).toEqual({ page: 360, small: [], wide: [] });
  });

  test('sakelar kunci wajah di 360 px: target paling sedikit 44 px, tanpa luber, dan ketukan menyimpan', async ({ app, screen, browser }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.newProject(namaUnik('Proyek kunci sempit'));
    await browser.setViewport({ width: 360, height: 780 });
    await app.open(projectPath(projectId, 'pengaturan'));
    const toggle = screen.getByRole('switch', 'Jangan ubah wajah karakter dari acuannya');
    await toggle.waitFor();

    const size = await browser.evaluate(() => {
      const label = document.querySelector('[aria-labelledby="set-face-lock"] label.checkbox')!.getBoundingClientRect();
      return { page: document.documentElement.scrollWidth, height: Math.round(label.height) >= 44, right: label.right <= document.documentElement.clientWidth };
    });
    await toggle.tap();

    await expect.poll(async () => (await api.project(projectId)).settings.faceLock, { timeout: 5000 }).toBe(false);
    expect(size).toEqual({ page: 360, height: true, right: true });
  });
});
