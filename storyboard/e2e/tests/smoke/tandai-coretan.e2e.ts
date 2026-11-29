// Tandai coretan (kontrak-tandai.md bagian 14): menggores dengan mouse, Urungkan, Hapus coretan, penghapus, dan
// pratinjau rencana. Data seed "Uji Tandai Coretan" (scripts/seed.mjs, seedTandaiCoretan): panel 640 x 360 dan Karakter
// Rani berdetail wajah. Codex tidak terpasang di server uji, jadi kirim ditahan; yang diuji layar dan pratinjau server.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

const STAGE = '[data-testid="tandai-panggung"]';

/** Buka mode Tandai di panel coretan, pindah ke Coretan, dan tunggu gambarnya termuat. */
async function openBrush(app: any, screen: any, browser: any) {
  const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.tandaiCoretan);
  await app.open(projectPath(projectId));
  await screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: /Panel coretan/ }).tap();
  await screen.getByRole('button', 'Tandai bagian').tap();
  await screen.getByRole('group', 'Cara menandai').getByRole('button', 'Coretan').tap();
  await expect(screen.getByLabel('Ukuran kuas')).toBeVisible();
}

/** Satu goresan mouse dari titik ke titik, dalam bagian lebar dan tinggi gambar (0 sampai 1). */
async function stroke(browser: any, points: [number, number][]) {
  const rect = await browser.evaluate((selector: string) => {
    const box = document.querySelector(selector)!.getBoundingClientRect();
    return { left: box.left, top: box.top, width: box.width, height: box.height };
  }, STAGE);
  const at = ([x, y]: [number, number]) => [rect.left + x * rect.width, rect.top + y * rect.height] as const;
  await browser.mouse.move(...at(points[0]));
  await browser.mouse.down();
  for (const point of points.slice(1)) await browser.mouse.move(...at(point));
  await browser.mouse.up();
}

const strokes = (browser: any) => browser.locator(`${STAGE} .mask-overlay polyline, ${STAGE} .mask-overlay circle`);

describe('Tandai coretan', { tags: ['smoke'] }, () => {
  test('goresan mouse menjadi coretan di gambar, di kartu tanda, dan kotak pelingkup tipis', async ({ app, screen, browser }) => {
    await openBrush(app, screen, browser);
    await expect(screen.getByText(/Belum ada coretan\. Coret di atas gambar/)).toBeVisible();

    await stroke(browser, [[0.4, 0.45], [0.45, 0.44], [0.5, 0.45], [0.55, 0.46]]);

    await expect(strokes(browser)).toHaveCount(1);
    await expect(browser.locator(`${STAGE} .mark.is-brush`)).toHaveCount(1);
    await expect(browser.locator('.mark-card .mark-thumb .mask-overlay')).toHaveCount(1);
    await expect(screen.getByText('Tanda 1 · coretan')).toBeVisible();
    await expect(screen.getByText(/Kotak pelingkup dihitung dari coretan: \d+ × \d+ px\./)).toBeVisible();
    await expect(screen.getByRole('status').filter({ hasText: 'Goresan ditambahkan. Coretan berisi 1 goresan.' })).toHaveCount(1);
    // Tepi dua warna dari token (kontras Vinka 29 Nov): gelap --color-matte, terang --color-text-on-matte.
    const floods = await browser.evaluate((selector: string) => {
      const style = (name: string) => getComputedStyle(document.querySelector(`${selector} .mask-overlay .${name}`)!).floodColor;
      const root = getComputedStyle(document.documentElement);
      const probe = (token: string) => {
        const element = document.createElement('i');
        element.style.color = root.getPropertyValue(token);
        document.body.append(element);
        const color = getComputedStyle(element).color;
        element.remove();
        return color;
      };
      return { dark: style('mask-edge-dark') === probe('--color-matte'), light: style('mask-edge-light') === probe('--color-text-on-matte') };
    }, STAGE);
    expect(floods).toEqual({ dark: true, light: true });
    await app.screenshot('coretan dengan tepi dua warna');
  });

  test('Urungkan goresan membuang goresan terakhir, Hapus coretan mengosongkan, Urungkan mengembalikan', async ({ app, screen, browser }) => {
    await openBrush(app, screen, browser);
    await stroke(browser, [[0.4, 0.45], [0.5, 0.45]]);
    await stroke(browser, [[0.45, 0.6], [0.5, 0.62]]);
    await expect(strokes(browser)).toHaveCount(2);

    await screen.getByRole('button', 'Urungkan goresan').tap();
    await expect(strokes(browser)).toHaveCount(1);

    await screen.getByRole('button', 'Hapus coretan').tap();
    await expect(strokes(browser)).toHaveCount(0);
    await expect(screen.getByRole('button', 'Hapus coretan')).toBeDisabled();
    await expect(screen.getByText('Coret dulu bagian yang mau diubah di gambar.')).toBeVisible();

    await screen.getByRole('button', 'Urungkan goresan').tap();
    await expect(strokes(browser)).toHaveCount(1);
  });

  test('penghapus menambah goresan hitam di mask coretan', async ({ app, screen, browser }) => {
    await openBrush(app, screen, browser);
    await stroke(browser, [[0.4, 0.45], [0.55, 0.45]]);
    await screen.getByRole('group', 'Alat coretan').getByRole('button', 'Penghapus').tap();

    await stroke(browser, [[0.47, 0.4], [0.47, 0.5]]);

    await expect(screen.getByRole('group', 'Alat coretan').getByRole('button', 'Penghapus')).toHaveAttribute('aria-pressed', 'true');
    await expect(browser.locator(`${STAGE} .mask-overlay [stroke="black"]`)).toHaveCount(1);
    await expect(browser.locator(`${STAGE} .mask-overlay [stroke="white"]`)).toHaveCount(1);
  });

  test('pratinjau rencana memakai coretan: kalimat area coretan dan petunjuk area untuk Codex', async ({ app, screen, browser }) => {
    await openBrush(app, screen, browser);
    await stroke(browser, [[0.4, 0.45], [0.55, 0.45]]);
    await screen.getByRole('radio', 'Rani').tap();

    await screen.getByText('Lihat prompt yang dikirim').tap();

    const prompt = browser.locator('.plan-prompt');
    await expect(prompt).toContainText('Only the brushed part of attachment 1 may change');
    await expect(prompt).toContainText('3. Edit area guide: a black-and-white mask of attachment 1');
    // Codex tidak terpasang di server uji: kirim ditahan dengan alasan dari server, bukan karena coretan.
    await expect(screen.getByRole('button', 'Buat ulang 1 bagian')).toBeDisabled();
  });
});
