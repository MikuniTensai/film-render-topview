// "Pilih frame per sub" (kontrak-sub-adegan.md 13.6) dengan keyboard saja dan di layar 360 px. Masuk rilis, bukan smoke:
// urutan Tab dan tata letak sempit jarang berubah, cukup dicek sebelum build installer. Data seed: seedRound8.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { PICK_SUBS, SEED } from '../../scripts/seed.mjs';

const region = (screen: any) => screen.getByRole('region', 'Varian lembar storyboard');
const summary = (screen: any) => region(screen).getByText('Pilih frame per sub', { exact: true });
const cell = (screen: any, sub: number, variant: number) =>
  region(screen)
    .getByRole('group', `Frame untuk Sub 01.${sub}`)
    .getByRole('button', { name: new RegExp(`^Varian ${variant}, frame ${sub}(, sedang dipakai)?$`) });

describe('pilih frame per sub: keyboard dan layar sempit', { tags: ['rilis'] }, () => {
  test('dibuka dan dipilih dengan keyboard saja; cincin fokus terlihat di sel', async ({ app, screen, browser }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.pilihKeyboard);
    const variant2 = (await api.panelByTitle(projectId, 'Induk pilih frame')).images.find((image) => image.variantOf?.index === 2)!;
    await app.open(projectPath(projectId));
    await summary(screen).focus();
    await browser.keyboard.press('Enter');
    await expect(cell(screen, 1, 1)).toBeEnabled();
    await browser.keyboard.press('Tab');
    await expect(cell(screen, 1, 1)).toBeFocused();
    await browser.keyboard.press('Tab');
    await expect(cell(screen, 1, 2)).toBeFocused();
    const ring = await browser.evaluate(() => {
      const node = document.activeElement as HTMLElement;
      const style = getComputedStyle(node);
      return { focusVisible: node.matches(':focus-visible'), outline: `${style.outlineStyle} ${style.outlineWidth}` };
    });

    await browser.keyboard.press('Enter');

    await expect(cell(screen, 1, 2)).toHaveAttribute('aria-pressed', 'true');
    expect(ring).toEqual({ focusVisible: true, outline: 'solid 2px' });
    const sub = await api.panelByTitle(projectId, PICK_SUBS[0]);
    expect(sub.images.find((image) => image.id === sub.activeImageId)?.cropOf).toMatchObject({ imageId: variant2.id, frame: 1 });
  });

  test('di layar 360 px bagian pilih frame tidak meluber dan semua target sentuh paling sedikit 44 px', async ({ app, screen, browser }) => {
    const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.pilihTampil);
    await browser.setViewport({ width: 360, height: 780 });
    await app.open(projectPath(projectId));

    await summary(screen).tap();
    await expect(cell(screen, 4, 4)).toBeEnabled();

    const size = await browser.evaluate(() => {
      const root = document.querySelector('.frame-pilih')!;
      const targets = [root.querySelector('summary')!, ...root.querySelectorAll('button')];
      const small = targets
        .map((node) => ({ label: node.getAttribute('aria-label') || node.textContent!.trim(), box: node.getBoundingClientRect() }))
        .filter(({ box }) => box.width < 44 || box.height < 44)
        .map(({ label, box }) => `${label}: ${Math.round(box.width)}x${Math.round(box.height)}`);
      // Gambar lembar di dalam .frame-crop memang lebih lebar dari selnya (digeser dan dipotong overflow: hidden).
      const wide = [...root.querySelectorAll('*')]
        .filter((node) => !node.matches('.frame-crop img') && node.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5)
        .map((node) => `${node.tagName}.${node.className}`);
      return { page: document.documentElement.scrollWidth, screen: document.documentElement.clientWidth, cells: root.querySelectorAll('.frame-sel').length, small, wide };
    });
    expect(size).toEqual({ page: 360, screen: 360, cells: 16, small: [], wide: [] });
  });
});
