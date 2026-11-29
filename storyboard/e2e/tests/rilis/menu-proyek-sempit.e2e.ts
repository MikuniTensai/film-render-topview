// Tes regresi B2 (bug bash 28 Nov 2026, charter hp390, hp360, ekstrem): judul proyek berisi kata panjang tanpa spasi
// dulu membuat menu proyek selebar 1113 px di layar 360 px, dan judul yang sama di dialog hapus proyek mendorong
// tombol Tutup keluar dialog. Diperbaiki Tia 28 Nov 2026: overflow-wrap: anywhere di .project-title
// (public/css/proyek.css) dan .dialog-head h2 (public/css/dialog.css).
// Kelompok rilis: pemeriksaan tata letak layar sempit, sama dengan layar-sempit.e2e.ts; NiteMovie dipakai di jendela
// desktop, jadi cukup dicek sebelum build installer.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { nitemovie } from '../../helpers/nitemovie.ts';

const longTitle = (label: string) => `${label}${'Panjang'.repeat(16)}`;

describe('menu proyek di layar sempit', { tags: ['rilis'] }, () => {
  test('menu proyek tidak bergeser ke samping di layar 360 px walau judul berisi kata panjang', async ({ app, screen, browser }) => {
    const title = longTitle('Proyek');
    await nitemovie(app.baseUrl).newProject(title);
    await browser.setViewport({ width: 360, height: 780 });

    await app.open('/');
    await screen.getByRole('link', { name: new RegExp(title) }).waitFor();

    const width = await browser.evaluate(() => ({ page: document.documentElement.scrollWidth, screen: document.documentElement.clientWidth }));
    expect(width.page, `halaman ${width.page} px, layar ${width.screen} px`).toBeLessThanOrEqual(width.screen);
  });

  test('dialog hapus proyek berjudul panjang menampilkan tombol Tutup di dalam dialog pada 360 px', async ({ app, screen, browser }) => {
    const title = longTitle('Hapus');
    await nitemovie(app.baseUrl).newProject(title);
    await browser.setViewport({ width: 360, height: 780 });
    await app.open('/');
    await screen.getByRole('link', { name: new RegExp(title) }).waitFor();

    await screen.getByRole('listitem').filter({ hasText: title }).getByRole('button', 'Hapus').tap();

    const dialog = screen.getByRole('dialog', `Hapus proyek "${title}"?`);
    const close = dialog.getByRole('button', 'Tutup');
    await expect(close).toBeVisible();
    await expect(close).toBeInViewport({ ratio: 1 });
    const box = (await dialog.boundingBox())!;
    const button = (await close.boundingBox())!;
    expect(button.x, `Tutup mulai di x ${button.x}, dialog ${box.x}`).toBeGreaterThanOrEqual(box.x);
    expect(button.x + button.width, `Tutup berakhir di x ${button.x + button.width}, dialog ${box.x + box.width}`).toBeLessThanOrEqual(box.x + box.width);
  });
});
