// Repro bug "Sempurnakan dengan Claude" dan kotak Prompt gerak @Nama (Vinka, 29 Nov 2026, kontrak-claude.md 4.8).
// Tiap tes gagal selama bugnya ada. Claude dan Topview tiruan di browser (helpers/klip-claude.ts, klip-wajah.ts);
// ketikan dan "Pakai" tersimpan ke server uji sungguhan.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { clipProject, draft, fakeClaudeClip, finishJob, motionValue, openClip, storedPrompt } from '../../helpers/klip-claude.ts';
import { fakeVideoTopview } from '../../helpers/klip-wajah.ts';
import { projectPath } from '../../helpers/nitemovie.ts';

const START = 'Sempurnakan dengan Claude';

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
  await finishJob(browser, setup.claude.last(), draft(`@{${setup.ids[0]}} slowly turns toward the camera.`));
  await screen.getByRole('heading', 'Tulisan Claude, periksa dulu').waitFor();
  return setup;
}

const focused = (browser: any) =>
  browser.evaluate(() => {
    const node = document.activeElement as HTMLElement;
    return node === document.body ? 'BODY' : `${node.tagName} ${node.textContent?.trim().slice(0, 40) || node.id}`;
  });

describe('bug bash: sempurnakan klip dan Prompt gerak @Nama', { tags: ['bugbash'] }, () => {
  // BUG-KSC-1 (sedang): maxlength 3500 dihitung atas teks tampilan (@Vinka = 6), batas server atas teks tersimpan
  // (@{as_…} = 18). Kotak menerima ketikan yang lalu ditolak server (400), jadi ketikan hilang sesudah muat ulang.
  // Diperbaiki Tia: batas dihitung atas teks tersimpan, jadi kotak menolak ketikan yang tidak akan diterima server
  // (asersi dibalik dari "ketikan tersimpan" ke "kotak dan server tetap sama").
  test('BUG-KSC-1: ketikan yang diterima kotak Prompt gerak dekat batas 3500 tetap tersimpan', async ({ app, screen, browser }) => {
    const start = (ids: string[]) => `@{${ids[0]}} ${'a'.repeat(3500 - 19)}`;
    const { projectId, clipId, ids } = await ready(app, screen, browser, { prompt: start });
    const counter = await browser.evaluate(() => document.querySelector('.field-hint.numeric')?.textContent?.trim());
    await screen.getByLabel('Prompt gerak').press('End');

    await browser.keyboard.type('bb');

    const shown = await motionValue(browser);
    expect(counter, 'penghitung memakai panjang tersimpan, bukan yang terlihat (3488)').toBe('3500 / 3500');
    expect(shown.endsWith('bb'), 'kotak menolak ketikan di atas batas tersimpan').toBe(false);
    await browser.evaluate(async () => (await import('/js/store.js')).flushSaves());
    expect(await storedPrompt(app.baseUrl, projectId, clipId)).toBe(start(ids));
  });

  // BUG-KSC-2 (rendah, aksesibilitas): sesudah "Pakai tulisan Claude" atau "Buang draf" dengan keyboard, tombol yang
  // fokus hilang bersama bagian tinjau dan fokus jatuh ke <body>. Pola sama dengan PanelClaude.
  test('BUG-KSC-2a: sesudah Pakai tulisan Claude dengan Enter, fokus tidak jatuh ke body', async ({ app, screen, browser }) => {
    await drafted(app, screen, browser);
    await screen.getByRole('button', 'Pakai tulisan Claude').focus();

    await browser.keyboard.press('Enter');

    await expect(screen.getByRole('heading', 'Tulisan Claude, periksa dulu')).toBeHidden();
    expect(await focused(browser)).not.toBe('BODY');
  });

  test('BUG-KSC-2b: sesudah Buang draf dengan Enter, fokus tidak jatuh ke body', async ({ app, screen, browser }) => {
    await drafted(app, screen, browser);
    await screen.getByRole('button', 'Buang draf').focus();

    await browser.keyboard.press('Enter');

    await expect(screen.getByRole('heading', 'Tulisan Claude, periksa dulu')).toBeHidden();
    expect(await focused(browser)).not.toBe('BODY');
  });

  // BUG-KSC-4 (rendah-sedang): kotak Prompt gerak tetap bisa diketik selama Claude menulis, padahal layar berkata
  // "Prompt gerak sekarang tidak berubah selama Claude menulis". Draf dibuat dari teks lama, dan "Pakai" menimpa ketikan
  // baru tanpa peringatan (tidak ada pengecekan draf usang seperti applyAssetDraft).
  test('BUG-KSC-4: ketikan selama Claude menulis tidak hilang diam-diam saat Pakai', async ({ app, screen, browser }) => {
    const { projectId, clipId, claude, ids } = await ready(app, screen, browser);
    await screen.getByRole('button', START).tap();
    await screen.getByRole('button', 'Batalkan penulisan').waitFor();
    await screen.getByLabel('Prompt gerak').press('End');
    await browser.keyboard.type(' Hold the pose.');
    await expect.poll(() => storedPrompt(app.baseUrl, projectId, clipId)).toBe(`@{${ids[0]}} turns. Hold the pose.`);
    // Seperti server: job.result membawa basePrompt, teks yang dibaca Claude saat job dimulai.
    const made = draft(`@{${ids[0]}} slowly turns toward the camera.`);
    await finishJob(browser, claude.last(), { ...made, result: { ...made.result, basePrompt: `@{${ids[0]}} turns.` } });
    await screen.getByRole('heading', 'Tulisan Claude, periksa dulu').waitFor();

    // Diperbaiki Tia: draf membawa teks yang dibaca Claude; "Pakai" nonaktif dengan alasan bila teks sudah berubah.
    await expect(screen.getByRole('button', 'Pakai tulisan Claude')).toBeDisabled();
    await expect(screen.getByText('Prompt gerak sudah berubah sejak Claude mulai menulis', { exact: false })).toBeVisible();
    expect(await storedPrompt(app.baseUrl, projectId, clipId)).toContain('Hold the pose.');
  });

  // BUG-KSC-5 (rendah, warisan Prompt visual panel): mengetik di dalam @Vinka mengubahnya jadi teks biasa (sesuai
  // rancangan), tetapi Ctrl+Z yang mengembalikan teks @Vinka tidak mengembalikan tokennya. Layar terlihat sama persis,
  // padahal yang tersimpan '@Vinka' mentah: Topview menerimanya apa adanya dan tag wajahnya hilang.
  test('BUG-KSC-5: Ctrl+Z sesudah salah ketik di dalam @Vinka mengembalikan token', async ({ app, screen, browser }) => {
    const { projectId, clipId, ids } = await ready(app, screen, browser);
    const box = screen.getByLabel('Prompt gerak');
    await box.focus();
    await browser.evaluate(() => (document.querySelector('textarea[id^="clip-prompt-"]') as HTMLTextAreaElement).setSelectionRange(4, 4));
    await browser.keyboard.type('x');
    await expect.poll(() => motionValue(browser)).toBe('@Vinxka turns.');

    await browser.keyboard.press('Control+z');

    await expect.poll(() => motionValue(browser)).toBe('@Vinka turns.');
    // Ketikan dikirim sesudah jeda; kirim sekarang supaya yang dibaca adalah hasil ketikan, bukan nilai lama.
    await browser.evaluate(async () => (await import('/js/store.js')).flushSaves());
    expect(await storedPrompt(app.baseUrl, projectId, clipId)).toBe(`@{${ids[0]}} turns.`);
  });
});
