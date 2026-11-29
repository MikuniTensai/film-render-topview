// Peringatan wajah aset dan tombol "Pakai acuan wajah aset" di layar 360 px dan dengan keyboard (kontrak-video.md
// butir 14). Proyek seed dengan Topview tiruan; PATCH klip dijawab di browser supaya proyek seed tidak berubah.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { fakeVideoTopview } from '../../helpers/klip-wajah.ts';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

const BUTTON = 'Pakai acuan wajah aset';

async function ready(app: any, screen: any, browser: any) {
  const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.klipWajah);
  await fakeVideoTopview(browser, app.baseUrl, projectId);
  await browser.route(`${app.baseUrl}/api/projects/${projectId}/clips/*`, async (route: any) =>
    route.request.method === 'PATCH' ? route.fulfill({ json: { clip: {} } }) : route.continue(),
  );
  await app.open(projectPath(projectId));
  // Desktop: daftar scene di kiri ("Klip gambar ..."); 360 px: tombol pindah "Klip 01" di atas penampil.
  const narrow = (await browser.evaluate(() => window.innerWidth)) < 600;
  await screen.getByRole('button', narrow ? { name: 'Klip 01', exact: true } : { name: /^Klip gambar / }).tap();
  await screen.getByTestId('peringatan-wajah-aset').waitFor();
}

describe('peringatan wajah aset di layar sempit dan keyboard', { tags: ['rilis'] }, () => {
  test('360 px: peringatan tidak meluber, tombol setinggi minimal 44 px', async ({ app, screen, browser }) => {
    await browser.setViewport({ width: 360, height: 780 });
    await ready(app, screen, browser);
    const layout = await browser.evaluate((label: string) => {
      const note = document.querySelector('[data-testid="peringatan-wajah-aset"]')!.getBoundingClientRect();
      const button = [...document.querySelectorAll('button')].find((node) => node.textContent!.trim() === label)!.getBoundingClientRect();
      return { page: document.documentElement.scrollWidth, screen: document.documentElement.clientWidth, inside: note.left >= 0 && note.right <= window.innerWidth, button: Math.round(button.height) };
    }, BUTTON);
    expect(layout.page).toBeLessThanOrEqual(layout.screen);
    expect(layout.inside).toBe(true);
    expect(layout.button).toBeGreaterThanOrEqual(44);
  });

  test('keyboard: Tab dari pilihan mode sampai ke tombol dengan cincin fokus, Enter mengganti mode', async ({ app, screen, browser }) => {
    await ready(app, screen, browser);
    await screen.getByRole('radio', { name: /Dari gambar panel/ }).focus();
    await browser.keyboard.press('Tab');
    const ring = await browser.evaluate(() => {
      const node = document.activeElement as HTMLElement;
      return { text: node.textContent?.trim(), focusVisible: node.matches(':focus-visible') };
    });
    await browser.keyboard.press('Enter');
    expect(ring).toEqual({ text: BUTTON, focusVisible: true });
    await expect(screen.getByRole('radio', { name: /Edit dengan acuan/ })).toBeChecked();
  });
});
