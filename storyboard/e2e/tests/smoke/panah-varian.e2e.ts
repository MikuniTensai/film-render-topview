// Panah varian di dialog Gambar (fitur Tia 29 Nov 2026, kontrak-sub-adegan.md 13.4). Data seed: seedRound9. Induk
// lembar "Induk panah": lembar biasa aktif, kelompok lama B (2 varian, tanpa arahan), kelompok A berarahan 4 varian
// dengan varian 2 gagal. Gambar yang tampil dicek lewat berkas <img> di dialog, bukan hanya teks posisi.
//
// Tiap panah didahului `settle`: dua tekanan dalam satu frame membuat tekanan kedua hilang (B7, repro di
// tests/bugbash/panah-varian-bugbash.e2e.ts). Tes di sini menguji aturan urutan, bukan kecepatan mengetik.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

const DIALOG = 'Scene Panah / Induk panah';
const PLAIN_DIALOG = 'Scene Panah / Panel biasa panah';
const region = (screen: any) => screen.getByRole('region', 'Varian lembar storyboard');
const thumb = (screen: any, name: string) => region(screen).getByRole('button', `${name}. Buka ukuran penuh.`);
const dialog = (screen: any, title = DIALOG) => screen.getByRole('dialog', title);
const nav = (screen: any) => dialog(screen).getByTestId('varian-nav');
const prevButton = (screen: any) => dialog(screen).getByRole('button', 'Varian sebelumnya');
const nextButton = (screen: any) => dialog(screen).getByRole('button', 'Varian berikutnya');
const frameButton = (screen: any, panel: string) => screen.getByRole('button', { name: new RegExp(`^Gambar panel ${panel}.*Buka ukuran penuh\\.$`) });

/** Rekaman gambar induk per kelompok: A dan B per nomor varian, `plain` lembar biasa. */
async function arrowFiles(baseUrl: string, title: string) {
  const api = nitemovie(baseUrl);
  const projectId = await api.projectIdByTitle(title);
  const parent = await api.panelByTitle(projectId, 'Induk panah');
  const pick = (old: boolean) =>
    Object.fromEntries(
      parent.images.filter((image) => image.variantOf && (image.variantOf.batchId === 'vb_seed0000panahB') === old).map((image) => [image.variantOf!.index, image]),
    );
  return { api, projectId, parent, A: pick(false), B: pick(true), plain: parent.images.find((image) => !image.variantOf)! };
}

/** Berkas <img> di dialog yang terbuka dan jumlah dialog terbuka. */
const shown = (browser: any) =>
  browser.evaluate(() => {
    const open = [...document.querySelectorAll('dialog[open]')];
    const src = open[0]?.querySelector('.lightbox-image img')?.getAttribute('src') ?? '';
    return { open: open.length, file: src.split('/').pop() };
  });

const activeTag = (browser: any) =>
  browser.evaluate(() => {
    const node = document.activeElement as HTMLElement;
    if (node === document.body) return 'BODY';
    return node.getAttribute('aria-label') || node.textContent!.trim() || `${node.tagName}.${node.className}`;
  });

/** Menunggu efek Preact sesudah render (pendengar panah dipasang ulang di useEffect, sesudah paint). */
const settle = (browser: any) => browser.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 50))));

const arrow = async (browser: any, key: string) => {
  await settle(browser);
  await browser.keyboard.press(key);
  await settle(browser);
};

/**
 * Teks posisi seperti dibaca: spasi dirapatkan. Di DOM ada spasi antara <strong> dan pemisah tersembunyi ". ", jadi
 * textContent berbunyi "dibuka) . Arahan"; spasi sebelum titik itu dibuang di sini.
 */
const position = async (screen: any) => ((await nav(screen).getByRole('status').textContent()) as string).replace(/\s+/g, ' ').replace(' . ', '. ').trim();

describe('panah varian di dialog Gambar', { tags: ['smoke'] }, () => {
  test('panah kanan melewati varian gagal, berhenti di ujung, dan panah kiri kembali sampai varian 1', async ({ app, screen, browser }) => {
    const { projectId, A } = await arrowFiles(app.baseUrl, SEED.panahLihat);
    await app.open(projectPath(projectId));
    await thumb(screen, 'Varian 1 dari 4').tap();
    await expect.poll(() => position(screen)).toBe('Varian 1 dari 4 (3 yang sudah jadi bisa dibuka). Arahan: Prompt apa adanya');
    // Tekanan di ujung tidak mengubah apa pun. Bila ujungnya berputar, langkah sesudahnya yang gagal.
    const steps = [
      ['ArrowRight', 3],
      ['ArrowRight', 4],
      ['ArrowRight', 4],
      ['ArrowLeft', 3],
      ['ArrowLeft', 1],
      ['ArrowLeft', 1],
    ] as const;
    const seen: { open: number; file: string; text: string }[] = [];

    for (const [key, index] of steps) {
      await arrow(browser, key);
      await expect.poll(async () => (await shown(browser)).file, { message: `${key} ke varian ${index}` }).toBe(A[index].file);
      seen.push({ ...(await shown(browser)), text: await position(screen) });
    }

    expect(seen.every((item) => item.open === 1), 'tepat satu <dialog> terbuka di tiap langkah').toBe(true);
    expect(seen[0].text).toBe('Varian 3 dari 4 (3 yang sudah jadi bisa dibuka). Arahan: Ukuran shot dan lensa ditukar');
    expect(seen[1].text).toBe('Varian 4 dari 4 (3 yang sudah jadi bisa dibuka). Arahan: Blocking, pose, dan ekspresi baru');
    expect(seen[5].text).toBe('Varian 1 dari 4 (3 yang sudah jadi bisa dibuka). Arahan: Prompt apa adanya');
  });

  test('tombol nonaktif di kedua ujung, dan fokus pindah ke tombol lain saat tombol yang ditekan jadi nonaktif', async ({ app, screen, browser }) => {
    const { projectId, A } = await arrowFiles(app.baseUrl, SEED.panahLihat);
    await app.open(projectPath(projectId));
    await thumb(screen, 'Varian 1 dari 4').tap();
    await expect(prevButton(screen)).toBeDisabled();
    await expect(nextButton(screen)).toBeEnabled();
    await nextButton(screen).focus();

    await browser.keyboard.press('Enter');
    await expect.poll(async () => (await shown(browser)).file).toBe(A[3].file);
    await browser.keyboard.press('Enter');
    await expect.poll(async () => (await shown(browser)).file).toBe(A[4].file);

    await expect(nextButton(screen)).toBeDisabled();
    await expect(prevButton(screen)).toBeEnabled();
    await expect.poll(() => activeTag(browser)).toBe('Varian sebelumnya');
  });

  test('Escape sesudah berpindah varian menutup dialog dan fokus kembali ke ubin pembuka, bukan BODY', async ({ app, screen, browser }) => {
    const { projectId, A } = await arrowFiles(app.baseUrl, SEED.panahLihat);
    await app.open(projectPath(projectId));
    await thumb(screen, 'Varian 1 dari 4').focus();
    await browser.keyboard.press('Enter');
    await dialog(screen).waitFor();
    await arrow(browser, 'ArrowRight');
    await arrow(browser, 'ArrowRight');
    await expect.poll(async () => (await shown(browser)).file).toBe(A[4].file);

    await browser.keyboard.press('Escape');

    await expect(screen.getByRole('dialog')).toHaveCount(0);
    await expect.poll(() => activeTag(browser)).toBe('Varian 1 dari 4. Buka ukuran penuh.');
  });

  test('panah dari isian teks dan panah bersama Shift, Ctrl, atau Alt tidak memindah varian', async ({ app, screen, browser }) => {
    const { projectId, A } = await arrowFiles(app.baseUrl, SEED.panahLihat);
    await app.open(projectPath(projectId));
    await thumb(screen, 'Varian 1 dari 4').tap();
    await dialog(screen).waitFor();

    for (const key of ['Shift+ArrowRight', 'Control+ArrowRight', 'Alt+ArrowRight']) await arrow(browser, key);
    // Dialog modal: isian di halaman belakang tidak bisa difokus, jadi kejadian keydown dikirim dari isian itu langsung
    // (sama dengan yang dilihat pendengar di document). Juga dari input dan select sementara di dalam dialog.
    const fromFields = await browser.evaluate(() => {
      const fire = (node: Element) => node.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      const textarea = document.querySelector('textarea')!;
      const side = document.querySelector('dialog[open] .lightbox-side')!;
      const input = document.createElement('input');
      const select = document.createElement('select');
      side.append(input, select);
      const notPrevented = [fire(textarea), fire(input), fire(select)];
      input.remove();
      select.remove();
      return { textarea: textarea.tagName, notPrevented };
    });
    await settle(browser);

    expect((await shown(browser)).file).toBe(A[1].file);
    expect(await position(screen)).toContain('Varian 1 dari 4');
    expect(fromFields).toEqual({ textarea: 'TEXTAREA', notPrevented: [true, true, true] });
  });

  test('gambar biasa di dialog tidak punya navigasi varian dan panah tidak mengganti gambarnya', async ({ app, screen, browser }) => {
    const { api, projectId, plain } = await arrowFiles(app.baseUrl, SEED.panahLihat);
    const single = await api.panelByTitle(projectId, 'Panel biasa panah');
    await app.open(projectPath(projectId));
    // Lembar biasa (bukan varian) yang aktif di induk.
    await frameButton(screen, 'Induk panah').tap();
    await dialog(screen).waitFor();
    await arrow(browser, 'ArrowRight');
    const sheet = await shown(browser);
    const sheetNav = await dialog(screen).getByTestId('varian-nav').count();
    await dialog(screen).getByRole('button', 'Tutup').tap();
    await screen.getByRole('button', { name: /Panel biasa panah/ }).first().tap();
    await frameButton(screen, 'Panel biasa panah').tap();
    await dialog(screen, PLAIN_DIALOG).waitFor();

    await arrow(browser, 'ArrowLeft');
    await arrow(browser, 'ArrowRight');

    expect({ sheet, sheetNav }).toEqual({ sheet: { open: 1, file: plain.file }, sheetNav: 0 });
    await expect(dialog(screen, PLAIN_DIALOG).getByTestId('varian-nav')).toHaveCount(0);
    await expect(dialog(screen, PLAIN_DIALOG).getByRole('button', 'Varian berikutnya')).toHaveCount(0);
    expect(await shown(browser)).toEqual({ open: 1, file: single.images[1].file });
  });

  test('kelompok lama B: panah tidak menyeberang ke kelompok A, dan dari ujung A tidak masuk ke B', async ({ app, screen, browser }) => {
    const { projectId, A, B } = await arrowFiles(app.baseUrl, SEED.panahLihat);
    await app.open(projectPath(projectId));
    await thumb(screen, 'Varian 2 dari 2').tap();
    await expect.poll(() => position(screen)).toBe('Varian 2 dari 2');
    await arrow(browser, 'ArrowRight');
    const afterRight = await shown(browser);
    await arrow(browser, 'ArrowLeft');
    await expect.poll(async () => (await shown(browser)).file).toBe(B[1].file);
    await arrow(browser, 'ArrowLeft');
    const afterLeft = await shown(browser);
    await dialog(screen).getByRole('button', 'Tutup').tap();
    await thumb(screen, 'Varian 4 dari 4').tap();
    await dialog(screen).waitFor();

    await arrow(browser, 'ArrowRight');

    expect(afterRight.file).toBe(B[2].file);
    expect(afterLeft.file).toBe(B[1].file);
    expect(await position(screen)).toContain('Varian 4 dari 4');
    expect((await shown(browser)).file).toBe(A[4].file);
    await expect(prevButton(screen)).toBeEnabled();
  });

  test('Hapus di dialog menghapus varian yang sedang tampil sesudah berpindah dengan panah', async ({ app, screen, browser }) => {
    const { api, projectId, A, B, plain } = await arrowFiles(app.baseUrl, SEED.panahHapus);
    await app.open(projectPath(projectId));
    await thumb(screen, 'Varian 1 dari 4').tap();
    await dialog(screen).waitFor();
    await arrow(browser, 'ArrowRight');
    await expect.poll(async () => (await shown(browser)).file).toBe(A[3].file);
    await dialog(screen).getByRole('button', 'Hapus').tap();
    const confirm = screen.getByRole('dialog', 'Hapus gambar ini?');
    await expect(confirm).toContainText('Varian lembar storyboard ini');

    await confirm.getByRole('button', 'Hapus gambar').tap();

    await expect.poll(async () => (await api.panelByTitle(projectId, 'Induk panah')).images.map((image) => image.id).sort()).toEqual(
      [plain.id, B[1].id, B[2].id, A[1].id, A[4].id].sort(),
    );
  });

  test('Jadikan gambar aktif di dialog berlaku untuk varian yang sedang tampil', async ({ app, screen, browser }) => {
    const { api, projectId, A } = await arrowFiles(app.baseUrl, SEED.panahAktif);
    await app.open(projectPath(projectId));
    await thumb(screen, 'Varian 1 dari 4').tap();
    await dialog(screen).waitFor();
    await arrow(browser, 'ArrowRight');
    await arrow(browser, 'ArrowRight');
    await expect.poll(async () => (await shown(browser)).file).toBe(A[4].file);

    await dialog(screen).getByRole('button', 'Jadikan gambar aktif').tap();

    await expect.poll(async () => (await api.panelByTitle(projectId, 'Induk panah')).activeImageId).toBe(A[4].id);
    await expect(dialog(screen).getByText('Gambar aktif panel ini')).toBeVisible();
    await arrow(browser, 'ArrowLeft');
    await expect(dialog(screen).getByText('Versi lama, bukan gambar aktif')).toBeVisible();
    expect((await shown(browser)).file).toBe(A[3].file);
  });

  test('dialog Gambar dari bingkai Scene: tutup lalu buka panel lain menampilkan judul dan gambar panel itu', async ({ app, screen, browser }) => {
    const { api, projectId, plain } = await arrowFiles(app.baseUrl, SEED.panahLihat);
    const single = await api.panelByTitle(projectId, 'Panel biasa panah');
    await app.open(projectPath(projectId));
    await frameButton(screen, 'Induk panah').tap();
    await dialog(screen).waitFor();
    const first = await shown(browser);
    await browser.keyboard.press('Escape');
    await expect(screen.getByRole('dialog')).toHaveCount(0);
    const back = await activeTag(browser);
    await screen.getByRole('button', { name: /Panel biasa panah/ }).first().tap();

    await frameButton(screen, 'Panel biasa panah').tap();

    await expect(dialog(screen, PLAIN_DIALOG)).toBeVisible();
    expect(first).toEqual({ open: 1, file: plain.file });
    expect(back, 'fokus sesudah Escape: tombol bingkai pembuka').toBe('BUTTON.frame-open');
    expect(await shown(browser)).toEqual({ open: 1, file: single.images[1].file });
    await dialog(screen, PLAIN_DIALOG).getByRole('button', 'Tutup').tap();
    await expect(screen.getByRole('dialog')).toHaveCount(0);
  });

  test('Galeri tetap tanpa dialog Gambar, dan panah di strip Galeri tetap berpindah panel', async ({ app, screen, browser }) => {
    const { projectId } = await arrowFiles(app.baseUrl, SEED.panahLihat);
    await app.open(projectPath(projectId, 'galeri'));
    await expect.poll(() => browser.evaluate(() => document.querySelectorAll('.slot').length)).toBeGreaterThan(1);
    const title = () => browser.evaluate(() => document.querySelector('#galeri-penampil-judul')?.textContent?.trim() ?? '');
    const before = await title();
    await browser.evaluate(() => (document.querySelector('.slot[aria-pressed="true"], .slot[aria-current="true"], .slot') as HTMLElement).focus());

    await arrow(browser, 'ArrowRight');

    await expect.poll(title).not.toBe(before);
    expect(await browser.evaluate(() => document.querySelectorAll('.frame-open').length)).toBe(0);
    await expect(screen.getByRole('dialog')).toHaveCount(0);
  });
});
