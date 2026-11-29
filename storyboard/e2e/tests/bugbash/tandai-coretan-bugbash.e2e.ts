// Bug bash Vinka 29 Nov 2026: Tandai coretan (kontrak-tandai.md bagian 14). Pindah mode Kotak/Coretan dan isi pratinjau
// yang dikirim, pointer keluar panggung saat menggambar, penghapus yang mengosongkan coretan, riwayat Urungkan beberapa
// langkah sesudah Hapus coretan, dan fokus keyboard "Pindah ke Kotak". Data seed "Uji Tandai Coretan"; tanpa kiriman.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

const STAGE = '[data-testid="tandai-panggung"]';

async function openBrush(app: any, screen: any, browser: any) {
  const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.tandaiCoretan);
  const bodies: any[] = [];
  await browser.route(`${app.baseUrl}/api/projects/${projectId}/panels/*/marks/preview`, async (route: any) => {
    bodies.push(JSON.parse(route.request.postData || '{}'));
    await route.continue();
  });
  await app.open(projectPath(projectId));
  await screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: /Panel coretan/ }).tap();
  await screen.getByRole('button', 'Tandai bagian').tap();
  await screen.getByRole('group', 'Cara menandai').getByRole('button', 'Coretan').tap();
  await expect(screen.getByLabel('Ukuran kuas')).toBeVisible();
  return { bodies };
}

/** Goresan mouse; titik dalam bagian lebar dan tinggi panggung, boleh di luar 0..1 (di luar panggung). */
async function stroke(browser: any, points: [number, number][]) {
  const rect = await browser.evaluate((selector: string) => {
    const box = document.querySelector(selector)!.getBoundingClientRect();
    return { left: box.left, top: box.top, width: box.width, height: box.height };
  }, STAGE);
  const at = ([x, y]: [number, number]) => [rect.left + x * rect.width, rect.top + y * rect.height] as const;
  await browser.mouse.move(...at(points[0]));
  await browser.mouse.down();
  for (const point of points.slice(1)) await browser.mouse.move(...at(point), { steps: 4 });
  await browser.mouse.up();
}

const strokes = (browser: any) => browser.locator(`${STAGE} .mask-overlay polyline, ${STAGE} .mask-overlay circle`);
const lastMark = (bodies: any[]) => bodies.at(-1)?.marks?.[0] ?? null;

describe('bug bash: Tandai coretan', { tags: ['bugbash'] }, () => {
  test('TB1 pindah ke Kotak mengirim kotak tanpa coretan; kembali ke Coretan, coretan masih ada dan dikirim tanpa box', async ({ app, screen, browser }) => {
    const { bodies } = await openBrush(app, screen, browser);
    await stroke(browser, [[0.4, 0.45], [0.5, 0.46]]);
    await screen.getByRole('radio', 'Rani').tap();
    await expect.poll(() => Boolean(lastMark(bodies)?.mask)).toBe(true);
    expect('box' in lastMark(bodies)).toBe(false);

    await screen.getByRole('group', 'Cara menandai').getByRole('button', 'Kotak').tap();
    await expect.poll(() => Boolean(lastMark(bodies)?.box)).toBe(true);
    expect('mask' in lastMark(bodies), JSON.stringify(lastMark(bodies))).toBe(false);

    await screen.getByRole('group', 'Cara menandai').getByRole('button', 'Coretan').tap();
    await expect(strokes(browser)).toHaveCount(1);
    await expect.poll(() => Boolean(lastMark(bodies)?.mask)).toBe(true);
    expect('box' in lastMark(bodies)).toBe(false);
  });

  test('TB2 pointer keluar panggung saat menggambar: goresan tetap tersimpan dan titiknya dijepit ke gambar', async ({ app, screen, browser }) => {
    await openBrush(app, screen, browser);
    await stroke(browser, [[0.8, 0.5], [0.95, 0.5], [1.3, 0.5], [1.6, 1.4]]);
    await expect(strokes(browser)).toHaveCount(1);
    await expect(screen.getByRole('status').filter({ hasText: 'Goresan ditambahkan. Coretan berisi 1 goresan.' })).toHaveCount(1);
    const last = await browser.evaluate((selector: string) => {
      const shape = document.querySelector(`${selector} .mask-overlay polyline`)!;
      return shape.getAttribute('points')!.trim().split(' ').at(-1)!.split(',').map(Number);
    }, STAGE);
    // Gambar seed 640 x 360: titik terakhir dijepit ke (639, 359), digambar di pusat piksel (+0,5).
    expect(last).toEqual([639.5, 359.5]);
  });

  test('TB3 penghapus menghapus seluruh coretan: pesan kosong tampil dan kirim tertahan', async ({ app, screen, browser }) => {
    await openBrush(app, screen, browser);
    await stroke(browser, [[0.45, 0.45], [0.5, 0.45]]);
    await screen.getByRole('radio', 'Rani').tap();
    await screen.getByRole('group', 'Alat coretan').getByRole('button', 'Penghapus').tap();
    await screen.getByLabel('Ukuran kuas').focus();
    await browser.keyboard.press('End');
    await stroke(browser, [[0.47, 0.45], [0.48, 0.45]]);
    await expect(strokes(browser)).toHaveCount(2);
    await expect(screen.getByText(/Coretan tanda kosong: semua goresan kuas sudah terhapus/).first()).toBeVisible();
    await expect(screen.getByRole('button', { name: /^Buat ulang/ })).toBeDisabled();
  });

  test('TB4 Urungkan beberapa langkah sesudah Hapus coretan: 2 goresan kembali, lalu 1, lalu kosong', async ({ app, screen, browser }) => {
    await openBrush(app, screen, browser);
    await stroke(browser, [[0.4, 0.45], [0.5, 0.45]]);
    await stroke(browser, [[0.45, 0.6], [0.5, 0.62]]);
    await screen.getByRole('button', 'Hapus coretan').tap();
    await expect(strokes(browser)).toHaveCount(0);
    const undo = screen.getByRole('button', 'Urungkan goresan');
    await undo.tap();
    await expect(strokes(browser)).toHaveCount(2);
    await undo.tap();
    await expect(strokes(browser)).toHaveCount(1);
    await undo.tap();
    await expect(strokes(browser)).toHaveCount(0);
    await expect(undo).toBeDisabled();
  });

  test('TB5 keyboard: Enter di "Pindah ke Kotak" pindah ke mode Kotak dan fokus tidak jatuh ke body', async ({ app, screen, browser }) => {
    await openBrush(app, screen, browser);
    await screen.getByRole('button', 'Pindah ke Kotak').focus();
    await browser.keyboard.press('Enter');
    await expect(screen.getByRole('group', 'Cara menandai').getByRole('button', 'Kotak')).toHaveAttribute('aria-pressed', 'true');
    const focused = await browser.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      return el === document.body ? 'BODY' : (el.textContent || el.getAttribute('aria-label') || el.tagName).trim();
    });
    expect(focused, 'elemen yang fokus sesudah pindah mode').not.toBe('BODY');
  });
});
