// Dialog Generate klip edit dengan acuan (kontrak-video.md butir 10) di layar 360 px dan dengan keyboard: baris acuan
// wajah otomatis dan prompt panjang tidak meluber, "Lihat prompt yang dikirim" bisa dibuka dengan keyboard. Proyek seed
// "Uji Klip Tag Wajah", Topview tiruan di browser (helpers/klip-wajah.ts). Ditulis Vinka.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { fakeVideoTopview, sentPrompts } from '../../helpers/klip-wajah.ts';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

// Diubah Tia 29 Nov 2026 (kontrak-video.md butir 14): gambar wajah aset jadi acuan utama, kartu jadi acuan busana. Seed
// belum mencatat shortCode wajah, jadi wajah pertama diunggah saat dikirim dan detail wajah kedua Vinka ikut.
const FACES = 'Acuan wajah otomatis: Wajah aset Vinka (+1 detail wajah, kartu busana), Wajah aset Afris (kartu busana).';

async function openEditClip(app: any, screen: any, browser: any) {
  const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.klipWajah);
  await fakeVideoTopview(browser, app.baseUrl, projectId);
  await app.open(projectPath(projectId));
  // Desktop: daftar scene di kiri ("Klip edit rencana"); 360 px: tombol pindah "Klip 02" di atas penampil.
  const narrow = (await browser.evaluate(() => window.innerWidth)) < 600;
  await screen.getByRole('button', narrow ? { name: 'Klip 02', exact: true } : { name: /^Klip edit / }).tap();
  await screen.getByLabel('Prompt gerak').waitFor();
}

describe('dialog klip dengan acuan wajah di layar sempit dan keyboard', { tags: ['rilis'] }, () => {
  test('di 360 px baris acuan wajah dan prompt yang dikirim tidak meluber', async ({ app, screen, browser }) => {
    await browser.setViewport({ width: 360, height: 780 });
    await openEditClip(app, screen, browser);
    await screen.getByRole('button', { name: 'Generate klip', exact: true }).tap();
    const dialog = screen.getByRole('dialog', 'Generate klip');

    await dialog.getByText('Lihat prompt yang dikirim').tap();

    await expect(dialog.getByText(FACES)).toBeVisible();
    await expect.poll(async () => (await sentPrompts(browser)).length).toBe(1);
    const size = await browser.evaluate(() => {
      const box = document.querySelector('dialog[open]')!.getBoundingClientRect();
      const pre = document.querySelector<HTMLElement>('dialog[open] pre.plan-prompt')!;
      const faces = [...document.querySelectorAll<HTMLElement>('dialog[open] .plan-item p')].find((node) => node.textContent!.startsWith('Acuan wajah otomatis'))!;
      const summary = document.querySelector('dialog[open] .plan-item summary')!.getBoundingClientRect();
      return {
        page: document.documentElement.scrollWidth,
        screen: document.documentElement.clientWidth,
        dialogInside: box.left >= 0 && box.right <= window.innerWidth,
        preOverflow: pre.scrollWidth - pre.clientWidth,
        facesOverflow: faces.scrollWidth - faces.clientWidth,
        summaryHeight: Math.round(summary.height),
      };
    });
    expect(size.page, 'lebar halaman').toBeLessThanOrEqual(size.screen);
    expect(size.dialogInside, 'dialog di dalam layar').toBe(true);
    expect(size.preOverflow, 'prompt yang dikirim meluber ke samping').toBeLessThanOrEqual(0);
    expect(size.facesOverflow, 'baris acuan wajah meluber').toBeLessThanOrEqual(0);
    expect(size.summaryHeight, 'tinggi target "Lihat prompt yang dikirim"').toBeGreaterThanOrEqual(44);
  });

  test('Lihat prompt yang dikirim dibuka dengan Tab dan Enter, cincin fokus terlihat', async ({ app, screen, browser }) => {
    await openEditClip(app, screen, browser);
    await screen.getByRole('button', { name: 'Generate klip', exact: true }).tap();
    const dialog = screen.getByRole('dialog', 'Generate klip');
    await expect(dialog.getByText(FACES)).toBeVisible();
    await dialog.getByRole('button', { name: 'Tutup' }).focus();

    let focused = '';
    for (let step = 0; step < 6 && focused !== 'SUMMARY'; step += 1) {
      await browser.keyboard.press('Tab');
      focused = await browser.evaluate(() => document.activeElement?.tagName || '');
    }
    const ring = await browser.evaluate(() => {
      const node = document.activeElement as HTMLElement;
      const style = getComputedStyle(node);
      return { focusVisible: node.matches(':focus-visible'), outline: style.outlineStyle !== 'none' && style.outlineWidth !== '0px' };
    });
    await browser.keyboard.press('Enter');

    expect(focused, 'Tab sampai ke "Lihat prompt yang dikirim"').toBe('SUMMARY');
    expect(ring).toEqual({ focusVisible: true, outline: true });
    await expect.poll(async () => (await sentPrompts(browser))[0]?.includes('Face lock')).toBe(true);
    await expect.poll(() => browser.evaluate(() => (document.querySelector('dialog[open] .plan-item details') as HTMLDetailsElement)?.open)).toBe(true);
  });
});
