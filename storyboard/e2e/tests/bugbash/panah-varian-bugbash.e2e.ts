// Repro bug bash dialog Gambar (Vinka, 29 Nov 2026, putaran 9). Data seed: seedRound9. Tes ini gagal selama bug ada.
// B6: sesudah "Jadikan gambar aktif", tombolnya hilang (isActive) dan fokus jatuh ke <body> (temuan Tia, sudah ada di
//     HEAD). Dialog Gambar dari bingkai Scene selalu menampilkan gambar aktif, jadi tombol itu hanya muncul untuk varian.
// B7: dua panah kanan beruntun tanpa jeda hanya maju satu varian. Dugaan sebab: pendengar keydown di document memegang
//     `nav` lama sampai useEffect berjalan lagi sesudah render, jadi tekanan kedua memanggil go(nav.next) yang sama.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

const thumb = (screen: any, name: string) => screen.getByRole('region', 'Varian lembar storyboard').getByRole('button', `${name}. Buka ukuran penuh.`);

describe('bug bash: dialog Gambar varian', { tags: ['bugbash'] }, () => {
  test('B6: sesudah Jadikan gambar aktif dengan keyboard, fokus tetap di dalam dialog', async ({ app, screen, browser }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.panahFokusAktif);
    const variant1 = (await api.panelByTitle(projectId, 'Induk panah')).images.find((image) => image.variantOf?.index === 1 && image.variantOf.directed)!;
    await app.open(projectPath(projectId));
    await thumb(screen, 'Varian 1 dari 4').tap();
    const dialog = screen.getByRole('dialog', 'Scene Panah / Induk panah');
    await dialog.getByRole('button', 'Jadikan gambar aktif').focus();

    await browser.keyboard.press('Enter');
    await expect(dialog.getByText('Gambar aktif panel ini')).toBeVisible();

    expect((await api.panelByTitle(projectId, 'Induk panah')).activeImageId).toBe(variant1.id);
    // Fokus dipindah useEffect sesudah render, beberapa milidetik sesudah teks status tampil; selama itu fokus memang di
    // BODY (diukur Vinka 29 Nov: 4 sampai 9 ms, juga di HEAD). Satu kali baca langsung sesudah toBeVisible membuat tes
    // ini gagal acak saat mesin sibuk, jadi dibaca berulang. Fokus yang tetap di BODY masih gagal setelah batas waktu.
    await expect
      .poll(
        () =>
          browser.evaluate(() => {
            const node = document.activeElement as HTMLElement;
            return { tag: node.tagName, insideDialog: Boolean(node.closest('dialog[open]')) };
          }),
        { message: 'elemen yang fokus sesudah Jadikan gambar aktif' },
      )
      .toEqual({ tag: 'DD', insideDialog: true });
  });

  test('B7: dua panah kanan beruntun dari varian 1 sampai ke varian 4', async ({ app, screen, browser }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.panahLihat);
    const variant4 = (await api.panelByTitle(projectId, 'Induk panah')).images.find((image) => image.variantOf?.index === 4)!;
    await app.open(projectPath(projectId));
    await thumb(screen, 'Varian 1 dari 4').tap();
    await screen.getByRole('dialog', 'Scene Panah / Induk panah').getByTestId('varian-nav').waitFor();
    await browser.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 50))));

    // Dua tekanan berturut seperti tombol panah yang ditekan cepat atau ditahan (auto-repeat).
    await browser.keyboard.press('ArrowRight');
    await browser.keyboard.press('ArrowRight');
    await browser.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 100))));

    const file = await browser.evaluate(() => document.querySelector('dialog[open] .lightbox-image img')!.getAttribute('src')!.split('/').pop());
    expect(file, 'berkas yang tampil sesudah dua panah kanan').toBe(variant4.file);
  });
});
