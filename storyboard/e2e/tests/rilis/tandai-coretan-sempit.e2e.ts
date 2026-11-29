// Tandai coretan (kontrak-tandai.md bagian 14.4) di layar 360 px, dengan keyboard, dan untuk sentuh. Data seed "Uji
// Tandai Coretan" (scripts/seed.mjs). Runner tidak punya masukan sentuh: yang diperiksa touch-action panggung, yang
// membuat goresan jari tidak menggulir halaman.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

const STAGE = '[data-testid="tandai-panggung"]';

/** Di 360 px daftar scene tidak tampil sebagai navigasi; panel satu-satunya di proyek seed sudah terbuka. */
async function openTandai(app: any, screen: any, narrow = false) {
  const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.tandaiCoretan);
  await app.open(projectPath(projectId));
  if (!narrow) await screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: /Panel coretan/ }).tap();
  await screen.getByRole('button', 'Tandai bagian').tap();
}

describe('Tandai coretan di layar sempit, keyboard, dan sentuh', { tags: ['rilis'] }, () => {
  test('di 360 px alat coretan tidak meluber dan semua tombolnya setinggi 44 px', async ({ app, screen, browser }) => {
    await browser.setViewport({ width: 360, height: 780 });
    await openTandai(app, screen, true);
    await screen.getByRole('group', 'Cara menandai').getByRole('button', 'Coretan').tap();
    await expect(screen.getByLabel('Ukuran kuas')).toBeVisible();

    const size = await browser.evaluate(() => {
      const names = ['Kotak', 'Coretan', 'Kuas', 'Penghapus', 'Urungkan goresan', 'Hapus coretan', 'Pindah ke Kotak'];
      const buttons = [...document.querySelectorAll<HTMLElement>('.tandai-tools button')].filter((item) => names.includes(item.textContent!.trim()));
      const slider = document.querySelector<HTMLElement>('#tandai-kuas')!.getBoundingClientRect();
      return {
        page: document.documentElement.scrollWidth,
        screen: document.documentElement.clientWidth,
        found: buttons.map((item) => item.textContent!.trim()).sort(),
        short: buttons.filter((item) => item.getBoundingClientRect().height < 44).map((item) => item.textContent!.trim()),
        outside: buttons.filter((item) => item.getBoundingClientRect().right > window.innerWidth).map((item) => item.textContent!.trim()),
        slider: [Math.round(slider.height), slider.right <= window.innerWidth],
      };
    });
    expect(size.page, 'lebar halaman').toBeLessThanOrEqual(size.screen);
    expect(size.found).toEqual(['Coretan', 'Hapus coretan', 'Kotak', 'Kuas', 'Penghapus', 'Pindah ke Kotak', 'Urungkan goresan']);
    expect(size.short, 'tombol lebih pendek dari 44 px').toEqual([]);
    expect(size.outside, 'tombol keluar layar').toEqual([]);
    expect(size.slider[0], 'tinggi penggeser kuas').toBeGreaterThanOrEqual(44);
    expect(size.slider[1], 'penggeser di dalam layar').toBe(true);
  });

  test('keyboard: dari mode Coretan, Pindah ke Kotak lalu Tambah tanda membuat tanda tanpa mouse', async ({ app, screen, browser }) => {
    await openTandai(app, screen);
    await screen.getByRole('group', 'Cara menandai').getByRole('button', 'Coretan').tap();
    await expect(screen.getByText('Memakai keyboard? Mode Kotak bisa dipakai sepenuhnya tanpa mouse.')).toBeVisible();

    await screen.getByRole('button', 'Pindah ke Kotak').focus();
    await browser.keyboard.press('Enter');
    await screen.getByRole('button', 'Tambah tanda').focus();
    await browser.keyboard.press('Enter');

    await expect(screen.getByRole('group', 'Cara menandai').getByRole('button', 'Kotak')).toHaveAttribute('aria-pressed', 'true');
    await expect(screen.getByRole('button', { name: /^Tanda 1, belum pilih karakter, \d+ × \d+ px/ })).toBeFocused();
    const outline = await browser.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
    expect(outline, 'fokus terlihat').not.toBe('none');
  });

  test('sentuh: panggung mode Coretan menahan gulir (touch-action none) dan kuas tidak memakai kursor biasa', async ({ app, screen, browser }) => {
    await openTandai(app, screen);
    await screen.getByRole('group', 'Cara menandai').getByRole('button', 'Coretan').tap();
    await expect(screen.getByLabel('Ukuran kuas')).toBeVisible();

    const style = await browser.evaluate((selector: string) => {
      const stage = getComputedStyle(document.querySelector(selector)!);
      return { touch: stage.touchAction, cursor: stage.cursor };
    }, STAGE);

    expect(style).toEqual({ touch: 'none', cursor: 'none' });
  });
});
