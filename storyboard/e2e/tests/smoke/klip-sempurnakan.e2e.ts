// "Sempurnakan dengan Claude" di editor klip (fitur Tia 29 Nov 2026, kontrak-claude.md bagian 4.8, kontrak-video.md
// butir 11). Claude dan Topview tiruan di browser (helpers/klip-claude.ts, helpers/klip-wajah.ts); "Pakai" dan ketikan
// Prompt gerak tersimpan ke server uji sungguhan. Tiap tes membuat proyeknya sendiri. Ditulis Vinka.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { clipProject, draft, fakeClaudeClip, finishJob, lostToken, motionValue, openClip, storedPrompt } from '../../helpers/klip-claude.ts';
import { fakeVideoTopview } from '../../helpers/klip-wajah.ts';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';

const START = 'Sempurnakan dengan Claude';
const NOT_READY = 'Hubungkan Topview dan pilih canvas dulu di Pengaturan. Jatah karakter dan acuan wajah karakter dibaca dari canvas.';

async function ready(app: any, screen: any, browser: any, options = {}) {
  const setup = await clipProject(app.baseUrl, options);
  await fakeVideoTopview(browser, app.baseUrl, setup.projectId);
  const claude = await fakeClaudeClip(browser, app.baseUrl, setup.projectId);
  await app.open(projectPath(setup.projectId));
  await openClip(screen, browser);
  return { ...setup, claude };
}

async function drafted(app: any, screen: any, browser: any) {
  const setup = await ready(app, screen, browser);
  await screen.getByRole('button', START).tap();
  await screen.getByRole('button', 'Batalkan penulisan').waitFor();
  const prompt = `@{${setup.ids[0]}} slowly turns toward the camera, static medium shot, ends with a small smile.`;
  await finishJob(browser, setup.claude.last(), draft(prompt, ['Catatan Claude: Periksa sudut wajah di detik terakhir.']));
  await screen.getByRole('heading', 'Tulisan Claude, periksa dulu').waitFor();
  return { ...setup, prompt };
}

describe('sempurnakan Prompt gerak klip dengan Claude', { tags: ['smoke'] }, () => {
  test('tombol ada di bawah Prompt gerak dan mengirim clipId', async ({ app, screen, browser }) => {
    const { clipId, claude } = await ready(app, screen, browser);
    const below = await browser.evaluate((label: string) => {
      const area = document.querySelector('textarea[id^="clip-prompt-"]')!.getBoundingClientRect();
      const button = [...document.querySelectorAll('button')].find((node) => node.textContent!.trim() === label)!.getBoundingClientRect();
      return button.top >= area.bottom;
    }, START);

    await screen.getByRole('button', START).tap();

    await expect(screen.getByRole('button', 'Batalkan penulisan')).toBeVisible();
    await expect(screen.getByText('Claude sedang menyempurnakan prompt gerak')).toBeVisible();
    expect(below, 'tombol di bawah Prompt gerak').toBe(true);
    expect(claude.calls).toEqual([{ clipId }]);
  });

  test('Batalkan penulisan membatalkan job dan Prompt gerak tetap', async ({ app, screen, browser }) => {
    const { projectId, clipId, ids, claude } = await ready(app, screen, browser);
    await screen.getByRole('button', START).tap();

    await screen.getByRole('button', 'Batalkan penulisan').tap();

    await expect(screen.getByText('Penulisan dibatalkan. Prompt gerak tidak berubah.')).toBeVisible();
    expect(claude.cancels).toEqual([claude.last().id]);
    expect(await storedPrompt(app.baseUrl, projectId, clipId)).toBe(`@{${ids[0]}} turns.`);
  });

  test('selesai: sebelum dan sesudah tampil dengan @Nama, jumlah karakter, dan catatan', async ({ app, screen, browser }) => {
    await drafted(app, screen, browser);

    const texts = await browser.evaluate(() => [...document.querySelectorAll('.diff-box .diff-text')].map((node) => node.textContent!.replace(/\s+/g, ' ').trim()));
    expect(texts).toEqual(['@Vinka turns.', '@Vinka slowly turns toward the camera, static medium shot, ends with a small smile.']);
    await expect(screen.getByText('Prompt akhir ke Topview dengan tulisan ini: 1.234 dari 4.000 karakter.')).toBeVisible();
    await expect(screen.getByText('Catatan Claude: Periksa sudut wajah di detik terakhir.')).toBeVisible();
    await expect(screen.getByRole('button', 'Tulis ulang dengan Claude')).toBeVisible();
  });

  test('Pakai tulisan Claude menyimpan token ke server dan menampilkan @Nama', async ({ app, screen, browser }) => {
    const { projectId, clipId, prompt } = await drafted(app, screen, browser);

    await screen.getByRole('button', 'Pakai tulisan Claude').tap();

    await expect.poll(() => storedPrompt(app.baseUrl, projectId, clipId)).toBe(prompt);
    await expect.poll(() => motionValue(browser)).toBe('@Vinka slowly turns toward the camera, static medium shot, ends with a small smile.');
    await expect(screen.getByRole('heading', 'Tulisan Claude, periksa dulu')).toBeHidden();
  });

  test('Buang draf tidak menyimpan apa pun', async ({ app, screen, browser }) => {
    const { projectId, clipId, ids } = await drafted(app, screen, browser);

    await screen.getByRole('button', 'Buang draf').tap();

    await expect(screen.getByRole('heading', 'Tulisan Claude, periksa dulu')).toBeHidden();
    await expect(screen.getByRole('button', START)).toBeVisible();
    expect(await motionValue(browser)).toBe('@Vinka turns.');
    expect(await storedPrompt(app.baseUrl, projectId, clipId)).toBe(`@{${ids[0]}} turns.`);
  });

  test('gagal: galat dengan Coba lagi dan Tutup, Coba lagi memulai job baru', async ({ app, screen, browser }) => {
    const { claude, clipId } = await ready(app, screen, browser);
    await screen.getByRole('button', START).tap();
    await screen.getByRole('button', 'Batalkan penulisan').waitFor();
    await finishJob(browser, claude.last(), lostToken('Vinka'));
    await expect(screen.getByRole('button', 'Tutup')).toBeVisible();

    await screen.getByRole('button', 'Coba lagi').tap();

    await expect(screen.getByRole('button', 'Batalkan penulisan')).toBeVisible();
    expect(claude.calls).toEqual([{ clipId }, { clipId }]);
  });

  test('gagal: Tutup menyembunyikan galat, Prompt gerak tidak berubah', async ({ app, screen, browser }) => {
    const { claude } = await ready(app, screen, browser);
    await screen.getByRole('button', START).tap();
    await screen.getByRole('button', 'Batalkan penulisan').waitFor();
    await finishJob(browser, claude.last(), lostToken('Vinka'));
    await expect(screen.getByText(/Claude menghapus sebutan Vinka dari Prompt gerak/)).toBeVisible();

    await screen.getByRole('button', 'Tutup').tap();

    await expect(screen.getByText(/Claude menghapus sebutan Vinka dari Prompt gerak/)).toBeHidden();
    await expect(screen.getByRole('button', START)).toBeEnabled();
    expect(await motionValue(browser)).toBe('@Vinka turns.');
  });

  test('nonaktif dengan alasan tertulis saat Topview belum terhubung', async ({ app, screen, browser }) => {
    const { projectId } = await clipProject(app.baseUrl);
    await app.open(projectPath(projectId));
    await openClip(screen, browser);

    const button = screen.getByRole('button', START);

    await expect(button).toBeDisabled();
    await expect(screen.getByText(NOT_READY)).toBeVisible();
    const described = await browser.evaluate((label: string) => {
      const node = [...document.querySelectorAll('button')].find((item) => item.textContent!.trim() === label)!;
      return document.getElementById(node.getAttribute('aria-describedby')!)?.textContent?.trim();
    }, START);
    expect(described).toBe(NOT_READY);
  });

  test('nonaktif dengan alasan tertulis saat klip sedang dibuat', async ({ app, screen, browser }) => {
    const setup = await clipProject(app.baseUrl);
    await fakeVideoTopview(browser, app.baseUrl, setup.projectId);
    await browser.route(`${app.baseUrl}/api/projects/${setup.projectId}`, async (route: any) => {
      if (route.request.method !== 'GET') return route.continue();
      const project = await (await route.fetch()).json();
      project.scenes[0].clips[0].job = { status: 'running', stage: 'polling', queuedAt: new Date().toISOString(), startedAt: new Date().toISOString() };
      await route.fulfill({ json: project });
    });
    await app.open(projectPath(setup.projectId));
    await openClip(screen, browser);

    const button = screen.getByRole('button', START);

    await expect(button).toBeDisabled();
    await expect(screen.getByText('Klip ini sedang dibuat. Prompt gerak bisa disempurnakan lagi setelah selesai.')).toBeVisible();
  });

  test('server sungguhan menolak 401 karena Topview server belum terhubung: pesan tampil, Claude tidak berjalan', async ({ app, screen, browser }) => {
    const { projectId } = await clipProject(app.baseUrl);
    // Layar mengira Topview tersambung (tiruan), server uji tidak: POST clip-polish sampai ke server dan ditolak.
    await fakeVideoTopview(browser, app.baseUrl, projectId);
    await app.open(projectPath(projectId));
    await openClip(screen, browser);

    await screen.getByRole('button', START).tap();

    await expect(screen.getByText('Topview belum terhubung. Hubungkan dulu di tab Pengaturan.')).toBeVisible();
    await expect(screen.getByRole('button', START)).toBeEnabled();
  });

  test('Prompt gerak menampilkan token sebagai @Nama dan ketikan menyimpan token', async ({ app, screen, browser }) => {
    const { projectId, clipId, ids } = await ready(app, screen, browser);
    await expect.poll(() => motionValue(browser)).toBe('@Vinka turns.');

    await screen.getByLabel('Prompt gerak').press('End');
    await browser.keyboard.type(' Then smiles.');

    await expect.poll(() => storedPrompt(app.baseUrl, projectId, clipId)).toBe(`@{${ids[0]}} turns. Then smiles.`);
  });

  test('nama Karakter kembar: dua sebutan @Vinka tetap dua token berbeda sesudah diketik', async ({ app, screen, browser }) => {
    const { projectId, clipId, ids } = await ready(app, screen, browser, {
      characters: ['Vinka', 'Vinka'],
      prompt: (list: string[]) => `@{${list[0]}} waves at @{${list[1]}}.`,
    });
    await expect.poll(() => motionValue(browser)).toBe('@Vinka waves at @Vinka.');

    await screen.getByLabel('Prompt gerak').press('End');
    await browser.keyboard.type(' Both smile.');

    await expect.poll(() => storedPrompt(app.baseUrl, projectId, clipId)).toBe(`@{${ids[0]}} waves at @{${ids[1]}}. Both smile.`);
  });

  test('nama aset diganti: Prompt gerak ikut menampilkan nama baru tanpa mengubah token', async ({ app, screen, browser }) => {
    const { projectId, clipId, ids } = await ready(app, screen, browser);
    await expect.poll(() => motionValue(browser)).toBe('@Vinka turns.');

    await nitemovie(app.baseUrl).call('PATCH', `/projects/${projectId}/assets/${ids[0]}`, { name: 'Vinka Baru' });

    await expect.poll(() => motionValue(browser)).toBe('@Vinka Baru turns.');
    expect(await storedPrompt(app.baseUrl, projectId, clipId)).toBe(`@{${ids[0]}} turns.`);
  });

  test('antrean menampilkan job sebagai Sempurnakan klip dengan sasaran Scene 1 / Klip 1', async ({ app, screen, browser }) => {
    await ready(app, screen, browser);
    await screen.getByRole('button', START).tap();
    await screen.getByRole('button', 'Batalkan penulisan').waitFor();

    await screen.getByRole('button', { name: /^Antrean generate/ }).tap();

    await expect(screen.getByText('Sempurnakan klip', { exact: true })).toBeVisible();
    await expect(screen.getByText('Scene 1 / Klip 1', { exact: true })).toBeVisible();
  });
});
