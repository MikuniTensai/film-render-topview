// "Lihat prompt akhir" di panel tanpa aset dipakai dengan keyboard saja: Tab dari kontrol sebelumnya sampai ke summary,
// cincin fokus terlihat, Enter membuka isinya. Masuk rilis, bukan smoke: perilaku bawaan <details> dan urutan Tab jarang
// berubah, cukup dicek sebelum build installer.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { namaUnik, nitemovie, projectPath } from '../../helpers/nitemovie.ts';

describe('prompt akhir dengan keyboard', { tags: ['rilis'] }, () => {
  test.for([
    ['proyek tanpa aset', 'link', 'Buka tab Aset'],
    ['panel tanpa aset', 'button', 'Pilih aset'],
  ] as [string, 'link' | 'button', string][])('%s: Lihat prompt akhir dicapai dengan Tab dan dibuka dengan Enter', async ([state, role, before], { app, screen, browser }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.newProject(namaUnik('Proyek prompt keyboard'), { stylePrompt: 'Gaya uji keyboard.' });
    if (state === 'panel tanpa aset') await api.newAsset(projectId, { kind: 'prop', name: 'Kotak Keyboard', description: 'Kotak kayu.' });
    const sceneId = await api.newScene(projectId, { title: 'Scene Keyboard' });
    await api.newPanel(projectId, sceneId, { title: 'Panel keyboard', prompt: 'Penari menoleh ke kamera.' });
    await app.open(projectPath(projectId));
    const region = screen.getByRole('region', 'Aset di panel ini');
    await region.getByRole(role, before).focus();

    // Tombol dikirim ke elemen yang sedang fokus, tanpa memfokuskan summary lewat skrip.
    await browser.keyboard.press('Tab');
    const summary = region.getByText('Lihat prompt akhir');
    await expect(summary).toBeFocused();
    await browser.keyboard.press('Enter');

    await expect(region.getByRole('group')).toHaveAttribute('open');
    await expect(region.getByText(/Penari menoleh ke kamera\./)).toBeVisible();
    const ring = await browser.evaluate(() => {
      const node = document.activeElement as HTMLElement;
      const style = getComputedStyle(node);
      return { tag: node.tagName, focusVisible: node.matches(':focus-visible'), outline: `${style.outlineStyle} ${style.outlineWidth}` };
    });
    expect(ring).toEqual({ tag: 'SUMMARY', focusVisible: true, outline: 'solid 2px' });
  });
});
