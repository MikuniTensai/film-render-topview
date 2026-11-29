// Skenario rilis tanpa model: tata letak layar sempit dan pemilihan panel di HP, dengan data seed biasa.
// Viewport disetel di tiap tes, jadi berjalan di target mana pun (dipakai dengan --target desktop).
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

const TABS = { scene: 'Scene', galeri: 'Galeri', aset: 'Aset', musik: 'Musik', pengaturan: 'Pengaturan', log: 'Log' };

describe('layar sempit', { tags: ['rilis'] }, () => {
  test.for([390, 360])('tab proyek tidak bergeser ke samping di layar %i px', async (width, { app, screen, browser }) => {
    const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.bugbash);
    await browser.setViewport({ width, height: 800 });
    const wide: string[] = [];

    for (const [tab, label] of Object.entries(TABS)) {
      await app.open(projectPath(projectId, tab));
      // Diukur sesudah tab itu benar-benar aktif, bukan saat kerangka proyek baru tampil.
      const link = screen.getByRole('navigation', 'Bagian proyek').getByRole('link', { name: new RegExp(`^${label}\\b`) });
      await expect(link).toHaveAttribute('aria-current', 'page');
      const size = await browser.evaluate(() => ({ page: document.documentElement.scrollWidth, screen: document.documentElement.clientWidth }));
      if (size.page > size.screen) wide.push(`${tab}: ${size.page} px`);
    }

    expect(wide, `tab yang lebih lebar dari ${width} px`).toEqual([]);
    await expect(screen.getByRole('link', { name: `${SEED.bugbash}, Ganti proyek` })).toBeVisible();
  });

  test('di layar 390 px sub adegan dipilih dari deretan tombol Panel', async ({ app, screen, browser }) => {
    const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.lembarSusun);
    await browser.setViewport({ width: 390, height: 844 });
    await app.open(projectPath(projectId));
    const switcher = screen.getByRole('group', 'Pilih panel atau klip');

    await switcher.getByRole('button', 'Panel 01.2').tap();

    await expect(screen.getByRole('heading', 'Sub dua', { level: 2 })).toBeVisible();
    await expect(switcher.getByRole('button', 'Panel 01.2')).toHaveAttribute('aria-pressed', 'true');
  });
});
