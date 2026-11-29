// Repro B5 (Vinka, 29 Nov 2026): sesudah sel "Pilih frame per sub" dipilih dengan Enter, fokus keyboard jatuh ke <body>.
// Dugaan sebab: selama permintaan pilih berjalan semua sel `disabled` (FrameCell, `busy`), dan tombol yang sedang fokus
// lalu dimatikan kehilangan fokusnya. Tab berikutnya masih ke sel sesudahnya (titik mulai navigasi Chrome), tetapi tidak
// ada cincin fokus dan pembaca layar tidak lagi berada di sel yang baru dipilih. Tes ini gagal selama bug ada.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

describe('bug bash: pilih frame per sub', { tags: ['bugbash'] }, () => {
  test('B5: sesudah memilih sel dengan Enter, fokus tetap di sel itu', async ({ app, screen, browser }) => {
    const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.pilihKeyboard);
    await app.open(projectPath(projectId));
    const region = screen.getByRole('region', 'Varian lembar storyboard');
    await region.getByText('Pilih frame per sub', { exact: true }).tap();
    const row = region.getByRole('group', 'Frame untuk Sub 01.2');
    const cell = row.getByRole('button', { name: /^Varian 1, frame 2(, sedang dipakai)?$/ });
    await expect(cell).toBeEnabled();
    await cell.focus();

    await browser.keyboard.press('Enter');
    await expect(cell).toHaveAttribute('aria-pressed', 'true');

    const focused = await browser.evaluate(() => (document.activeElement as HTMLElement).getAttribute('aria-label') ?? document.activeElement!.tagName);
    expect(focused, 'elemen yang fokus sesudah memilih').toBe('Varian 1, frame 2, sedang dipakai');
  });
});
