// Skenario panjang sebelum build installer: alur Ay dikerjakan agen ChatGPT lewat layar 390 px, tempat Daftar scene
// diganti pilihan scene dan deretan tombol panel. Hasilnya dipastikan lewat API dan locator, bukan kata-kata model.
// Langkah agen yang lulus disimpan di replay cache, jadi run berikutnya hampir tanpa panggilan model.
import { beforeEach, describe, test } from '@e2e-dev/web';
import { expect, unique } from 'e2e';
import { nitemovie } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

describe('alur panjang di layar sempit', { tags: ['rilis', 'agen'] }, () => {
  beforeEach(async ({ browser }) => {
    await browser.setViewport({ width: 390, height: 844 });
  });

  test('pengguna baru membuat proyek, scene, panel, dan Prompt visual pertama', async ({ app, agent, screen }) => {
    const api = nitemovie(app.baseUrl);
    const title = unique(`Proyek HP ${Date.now()}`);
    await app.open('/');

    await agent.act('Create a new project named {title}. Keep the default answers in every survey step, choose the empty starting content (Kosong), and open the project.', {
      params: { title },
    });
    await screen.getByRole('heading', 'Belum ada scene').waitFor();
    await agent.act('Add the first scene, then add the first panel in that scene.');
    await screen.getByRole('combobox', 'Prompt visual').waitFor();
    await agent.act('Type {prompt} into the "Prompt visual" field of the panel.', {
      params: { prompt: 'Lima penari berbaris di aula, sudut lebar.' },
    });

    await expect(screen.getByRole('combobox', 'Prompt visual')).toHaveValue('Lima penari berbaris di aula, sudut lebar.');
    await expect
      .poll(async () => {
        const { projects } = await api.call('GET', '/projects');
        const found = projects.find((item: { title: string }) => item.title === String(title));
        if (!found) return null;
        const project = await api.project(found.id);
        return project.scenes[0]?.panels[0]?.prompt ?? null;
      })
      .toBe('Lima penari berbaris di aula, sudut lebar.');
  });

  test('lembar induk diperbarui dari gambar sub lewat layar HP', async ({ app, agent, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.lembarUlang);
    await app.open(`/#/p/${projectId}/scene`);

    await agent.act('Select panel 01 "Induk lembar" (the main panel, not a sub-shot) and press the button "Perbarui lembar dari gambar sub".');

    await expect(screen.getByRole('status').filter({ hasText: 'Lembar Panel 01' })).toBeVisible({ timeout: 15_000 });
    const parent = await api.panelByTitle(projectId, 'Induk lembar');
    expect(parent.images.length).toBeGreaterThanOrEqual(1);
    expect(parent.activeImageId).toBe(parent.images.at(-1)?.id);
  });

  test('Galeri menampilkan gambar proyek dan membuka satu gambar', async ({ app, agent }) => {
    const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.bugbash);
    await app.open(`/#/p/${projectId}/scene`);

    await agent.act('Open the "Galeri" tab of this project and select the panel "Panel bergambar".');

    await agent.assert('The gallery shows the image of panel "Panel bergambar": a flat colored picture with white vertical stripes.');
  });
});
