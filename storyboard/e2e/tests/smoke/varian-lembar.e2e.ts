// Varian lembar storyboard (kontrak-sub-adegan.md bagian 13, installer 28 Nov 2026 22:29). Generate sungguhan tidak
// mungkin di lab ini, jadi dialog diuji sampai rencana (panel Codex: server menghitung rencananya tanpa Topview dan tanpa
// menjalankan Codex), dan kelompok varian di penampil panel memakai seed (scripts/seed.mjs, seedRound5: induk dengan
// empat sub, varian 1 dan 3 selesai, varian 2 gagal, sub keempat punya gambar buatannya sendiri).
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { namaUnik, nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED, VARIANT_BASE_PROMPT, VARIANT_ERROR, VARIANT_SUBS } from '../../scripts/seed.mjs';

const VARIANT_FIELD = 'Jumlah varian lembar';
const KEPT = 'Varian tidak dipotong ke sub adegan dan tidak mengganti gambar aktif sampai kamu menekan "Pakai lembar ini".';
// Sejak 29 Nov 2026 varian 2 dan seterusnya berarahan variasi, jadi kalimat perkiraan tidak lagi berkata
// "dengan prompt yang sama" (public/js/versi.js variantEstimateText).
const codexEstimate = (count: number, time: string) =>
  `${count} varian berarti ${count} job Codex, dikerjakan satu per satu karena antrean Codex hanya menjalankan satu proses. ` +
  `Menurut log lembar Codex 28 Nov (108 sampai 135 detik per job) butuh kira-kira ${time}, dan memakai jatah Codex ${count} kali. ${KEPT}`;

/** Proyek baru lewat API: induk bercentang lembar bermodel Codex dengan empat sub berprompt. */
async function sheetProject(baseUrl: string) {
  const api = nitemovie(baseUrl);
  const projectId = await api.newProject(namaUnik('Proyek varian'));
  const sceneId = await api.newScene(projectId, { title: 'Scene Varian Dialog' });
  const parentId = await api.newPanel(projectId, sceneId, { title: 'Induk lembar varian', prompt: 'Empat shot penari.', storyboardSheet: true, model: 'codex' });
  for (const n of [1, 2, 3, 4]) await api.newPanel(projectId, sceneId, { title: `Shot varian ${n}`, prompt: `Shot ${n} penari.` }, parentId);
  return { api, projectId, parentId };
}

async function openSheetDialog(app: any, screen: any, projectId: string) {
  await app.open(projectPath(projectId));
  await screen.getByRole('button', 'Generate lembar storyboard').tap();
  await screen.getByRole('dialog', 'Generate lembar storyboard').waitFor();
}

const variantRegion = (screen: any) => screen.getByRole('region', 'Varian lembar storyboard');
const tile = (screen: any, name: string) => variantRegion(screen).getByRole('listitem').filter({ hasText: name });

// Label arahan varian 2 sampai 12, urut indeks (laporan Tia 29 Nov 2026 bagian 2). Varian 1: prompt apa adanya.
const LABELS = [
  'Kamera dari sisi berlawanan',
  'Ukuran shot dan lensa ditukar',
  'Blocking, pose, dan ekspresi baru',
  'Aksen cahaya lain',
  'Kamera rendah, lensa lebar',
  'Kamera tinggi atau dari atas',
  'Lewat foreground, lensa panjang',
  'Komposisi tidak di tengah, arah hadap lain',
  'Sisi kamera lain, shot lebih rapat, ekspresi lain',
  'Shot lebih lebar, kamera rendah, cahaya dari sisi lain',
  'Sudut tinggi, pose baru, cahaya dari belakang',
];
const FIRST_LABEL = 'Prompt apa adanya';
const VARIATION_SUMMARY =
  'Varian 1 memakai prompt apa adanya. Varian 2 dan seterusnya diberi arahan variasi di awal prompt-nya, dengan beat cerita, karakter, busana, dan grade yang sama:';
// Arahan varian 2 dan 3 ditulis ulang di sini, bukan diimpor dari aplikasi, supaya tes menangkap arahan yang bergeser.
const KEEP =
  "Keep each frame's story beat, action, characters, faces, wardrobe, color grade, frame grid, and letterbox bars as described below. Where this direction conflicts with a frame's shot, lens, depth, framing, pose, or light notes below, follow this direction.";
const DIRECTED = {
  2: `Alternate take 2 of this image: Move the camera to the opposite side of the action in every frame, so each subject is seen from its other side. ${KEEP}\n\n`,
  3: `Alternate take 3 of this image: Swap the shot size in every frame: a wide frame becomes a close-up, a close frame becomes a wide shot, each with a different lens. ${KEEP}\n\n`,
} as const;

/** Teks butir daftar arahan di ringkasan varian dialog (daftar bernomor mulai 2). */
const variationItems = (browser: any) =>
  browser.evaluate(() => [...document.querySelectorAll('dialog[open] ol[start="2"] > li')].map((node) => node.textContent!.trim()));

/** Jawaban generate/preview diubah di browser menjadi rencana Topview tiruan yang siap, 0,2 kredit per gambar. */
async function fakeTopviewPlan(browser: any, baseUrl: string, projectId: string) {
  await browser.route({ method: 'POST', url: `${baseUrl}/api/projects/${projectId}/generate/preview` }, async (route: any) => {
    const count = JSON.parse(route.request.postData || '{}').variants ?? 1;
    const plan = await (await route.fetch()).json();
    const item = { ...plan.items[0], engine: 'topview', problems: [], estimate: 0.2, costEstimate: { credits: 0.2 }, modelName: 'Topview tiruan', modelSource: 'project' };
    await route.fulfill({ json: { ...plan, items: [item], readyCount: 1, total: 0.2 * count, balance: 10, canvasName: 'Canvas uji' } });
  });
}

describe('varian lembar storyboard', { tags: ['smoke'] }, () => {
  test('dialog Generate lembar dari sub adegan menawarkan jumlah varian 1 sampai 12, bawaan 1', async ({ app, screen }) => {
    const { projectId } = await sheetProject(app.baseUrl);

    await openSheetDialog(app, screen, projectId);

    const select = screen.getByRole('combobox', VARIANT_FIELD);
    await expect(select.getByRole('option')).toHaveText(Array.from({ length: 12 }, (_, index) => String(index + 1)));
    await expect(select).toHaveValue('1');
    await expect(screen.getByText('Satu lembar, seperti biasa: langsung dipotong ke sub adegan.')).toBeVisible();
  });

  test('mengganti jumlah varian menghitung ulang perkiraan, ringkasan lembar, dan tombol Generate', async ({ app, screen }) => {
    const { projectId } = await sheetProject(app.baseUrl);
    await openSheetDialog(app, screen, projectId);
    const dialog = screen.getByRole('dialog');
    const select = dialog.getByRole('combobox', VARIANT_FIELD);
    await select.selectOption('12');
    await dialog.getByTestId('sheet-summary').filter({ hasText: 'Dibuat 12 varian.' }).waitFor();

    await select.selectOption('3');

    await expect(dialog.getByText(codexEstimate(3, '5,4 sampai 6,8 menit'))).toBeVisible();
    await expect(dialog.getByTestId('sheet-summary')).toContainText('Dibuat 3 varian.');
    await expect(dialog.getByRole('button', 'Generate 3 varian')).toBeVisible();
  });

  test('dua belas varian Codex diperkirakan 21,6 sampai 27 menit dan 12 kali jatah Codex', async ({ app, screen }) => {
    const { projectId } = await sheetProject(app.baseUrl);
    await openSheetDialog(app, screen, projectId);
    const dialog = screen.getByRole('dialog');

    await dialog.getByRole('combobox', VARIANT_FIELD).selectOption('12');

    await expect(dialog.getByText(codexEstimate(12, '21,6 sampai 27 menit'))).toBeVisible();
    await expect(dialog.getByRole('button', 'Generate 12 varian')).toBeVisible();
  });

  test('dialog mendaftar arahan varian 2 sampai n sesuai jumlah varian, dan tidak ada daftar untuk 1 varian', async ({ app, screen, browser }) => {
    const { projectId } = await sheetProject(app.baseUrl);
    await openSheetDialog(app, screen, projectId);
    const dialog = screen.getByRole('dialog');
    const select = dialog.getByRole('combobox', VARIANT_FIELD);

    await select.selectOption('3');

    await expect(dialog.getByTestId('variation-summary')).toHaveText(VARIATION_SUMMARY);
    await expect.poll(() => variationItems(browser)).toEqual(LABELS.slice(0, 2));
    await select.selectOption('12');
    await dialog.getByRole('button', 'Generate 12 varian').waitFor();
    await expect.poll(() => variationItems(browser)).toEqual(LABELS);
    await select.selectOption('1');
    await dialog.getByText('Satu lembar, seperti biasa: langsung dipotong ke sub adegan.').waitFor();
    await expect(dialog.getByTestId('variation-summary')).toHaveCount(0);
    await expect.poll(() => variationItems(browser)).toEqual([]);
  });

  test('rencana Topview siap dengan 3 varian: prompt yang bisa dilihat disebut prompt varian 1', async ({ app, screen, browser }) => {
    // Rincian prompt hanya tampil untuk rencana tanpa masalah; di lab Codex tidak terpasang, jadi rencana Topview tiruan.
    const { projectId } = await sheetProject(app.baseUrl);
    await fakeTopviewPlan(browser, app.baseUrl, projectId);
    await openSheetDialog(app, screen, projectId);
    const dialog = screen.getByRole('dialog');
    await dialog.getByText('Lihat prompt yang dikirim').waitFor();

    await dialog.getByRole('combobox', VARIANT_FIELD).selectOption('3');
    await dialog.getByRole('button', 'Generate 3 varian').waitFor();

    await expect(dialog.getByText('Lihat prompt yang dikirim')).toHaveCount(0);
    await dialog.getByText('Lihat prompt varian 1').tap();
    await expect(dialog.getByText('Prompt varian lain sama, diawali arahan variasinya. Prompt tiap varian tersimpan di gambarnya.')).toBeVisible();
    await expect(dialog.getByText('3 varian berarti 3 pesanan Topview, dikirim satu per satu. Perkiraan 3 x 0,2 = 0,6 kredit.', { exact: false })).toBeVisible();
  });

  test('ubin kelompok varian berarahan menampilkan arahan tiap varian, juga di varian yang gagal', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.varianTampil);

    await app.open(projectPath(projectId));

    await expect(tile(screen, 'Varian 1 dari 3').getByText(FIRST_LABEL, { exact: true })).toBeVisible();
    await expect(tile(screen, 'Varian 2 dari 3').getByText(LABELS[0], { exact: true })).toBeVisible();
    await expect(tile(screen, 'Varian 3 dari 3').getByText(LABELS[1], { exact: true })).toBeVisible();
    await expect(tile(screen, 'Varian 1 dari 3').getByText(LABELS[0])).toHaveCount(0);
    await expect(tile(screen, 'Varian 2 dari 3')).toContainText(VARIANT_ERROR);
  });

  test('tiap varian menyimpan prompt-nya sendiri: varian 1 apa adanya, varian 2 dan 3 diawali arahannya', async ({ app, screen }) => {
    // Seed membuat kelompok ini lewat startVariants dan nextVariant aplikasi; prompt gambar = prompt job varian itu.
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.varianArahan);

    const parent = await api.panelByTitle(projectId, 'Induk varian');

    const prompts = Object.fromEntries(parent.images.map((image: any) => [image.variantOf.index, image.prompt]));
    expect(prompts).toEqual({ 1: VARIANT_BASE_PROMPT, 2: DIRECTED[2] + VARIANT_BASE_PROMPT, 3: DIRECTED[3] + VARIANT_BASE_PROMPT });
    expect(parent.images.every((image: any) => image.variantOf.directed === true), 'variantOf.directed di semua varian').toBe(true);
    await app.open(projectPath(projectId));
    await expect(variantRegion(screen).getByRole('status')).toHaveText('3 varian: 3 selesai.');
    await expect(tile(screen, 'Varian 3 dari 3').getByText(LABELS[1], { exact: true })).toBeVisible();
  });

  test('lembar yang frame-nya dari panel sejajar tidak menawarkan varian', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.newProject(namaUnik('Proyek lembar lama'));
    const sceneId = await api.newScene(projectId, { title: 'Scene Lembar Lama' });
    await api.newPanel(projectId, sceneId, { title: 'Lembar lama', prompt: 'Shot pembuka.', storyboardSheet: true, model: 'codex' });
    for (const n of [2, 3]) await api.newPanel(projectId, sceneId, { title: `Panel sejajar ${n}`, prompt: `Shot ${n}.` });

    await openSheetDialog(app, screen, projectId);

    const dialog = screen.getByRole('dialog', 'Generate lembar storyboard');
    await expect(dialog.getByTestId('sheet-summary')).toContainText('Lembar storyboard dari 3 panel');
    await expect(dialog.getByRole('combobox', VARIANT_FIELD)).toHaveCount(0);
  });

  test('tombol Generate yang bisa ditekan tidak pernah memakai rencana jumlah varian yang lama', async ({ app, screen, browser }) => {
    // Regresi render basi yang ditemukan Tia (rencana lama sempat tampil sesudah jumlah varian diganti). Jalur ini butuh
    // rencana Topview (total kredit), jadi jawaban generate/preview server diubah di browser menjadi rencana Topview
    // tiruan: 0,2 kredit per gambar, saldo 10. Tombol Generate tidak pernah ditekan.
    const { projectId } = await sheetProject(app.baseUrl);
    await browser.route({ method: 'POST', url: `${app.baseUrl}/api/projects/${projectId}/generate/preview` }, async (route: any) => {
      const count = JSON.parse(route.request.postData || '{}').variants ?? 1;
      const plan = await (await route.fetch()).json();
      const item = { ...plan.items[0], engine: 'topview', problems: [], estimate: 0.2, costEstimate: { credits: 0.2 }, modelName: 'Topview tiruan', modelSource: 'project' };
      await route.fulfill({ json: { ...plan, items: [item], readyCount: 1, total: 0.2 * count, balance: 10, canvasName: 'Canvas uji' } });
    });
    await openSheetDialog(app, screen, projectId);
    const dialog = screen.getByRole('dialog');
    await dialog.getByRole('button', 'Generate 1 gambar').waitFor();
    // Setiap perubahan DOM dialog dicatat: label tombol Generate, bisa ditekan atau tidak, dan total kredit yang tampil.
    await browser.evaluate(() => {
      const root = document.querySelector('dialog[open]')!;
      const log: { label: string; enabled: boolean; total: string | null }[] = [];
      (window as any).__generateLog = log;
      const take = () => {
        const button = root.querySelector<HTMLButtonElement>('.button-generate');
        const total = root.querySelector('.totals-row strong');
        if (button) log.push({ label: button.textContent!.trim(), enabled: !button.disabled, total: total ? total.textContent!.trim() : null });
      };
      new MutationObserver(take).observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
    });

    await dialog.getByRole('combobox', VARIANT_FIELD).selectOption('12');
    await dialog.getByRole('button', 'Generate 12 varian').waitFor();
    await expect(dialog.getByRole('button', 'Generate 12 varian')).toBeEnabled();

    await expect(dialog.getByText('Perkiraan 12 x 0,2 = 2,4 kredit.', { exact: false })).toBeVisible();
    const log: { label: string; enabled: boolean; total: string | null }[] = await browser.evaluate(() => (window as any).__generateLog);
    const credit = (value: number) => `${value.toLocaleString('id-ID', { maximumFractionDigits: 2 })} kredit`;
    const stale = log.filter((entry) => {
      const count = Number(/Generate (\d+) varian/.exec(entry.label)?.[1] ?? 1);
      return entry.enabled && entry.total !== credit(0.2 * count);
    });
    expect(log.length, 'jumlah catatan perubahan dialog').toBeGreaterThan(0);
    expect(stale, 'keadaan dialog dengan tombol Generate aktif tetapi total dari rencana lain').toEqual([]);
  });

  test('kelompok varian tampil berdampingan dengan status tiap varian dan galat varian yang gagal', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.varianTampil);

    await app.open(projectPath(projectId));

    const region = variantRegion(screen);
    await expect(region.getByRole('status')).toHaveText('3 varian: 2 selesai, 1 gagal.');
    await expect(region.getByRole('listitem')).toHaveCount(3);
    await expect(tile(screen, 'Varian 1 dari 3')).toContainText('Selesai');
    await expect(tile(screen, 'Varian 2 dari 3')).toContainText('Gagal');
    await expect(tile(screen, 'Varian 2 dari 3')).toContainText(VARIANT_ERROR);
    await expect(tile(screen, 'Varian 3 dari 3')).toContainText('Selesai');
    await expect(region.getByRole('button', 'Pakai lembar ini')).toHaveCount(2);
    await expect(region.getByRole('button', 'Hapus varian lain')).toBeDisabled();
    await expect(region.getByText('Pakai satu varian dulu; sesudah itu varian lain bisa dihapus sekaligus.')).toBeVisible();
    const tops = await Promise.all([1, 2, 3].map(async (n) => Math.round((await tile(screen, `Varian ${n} dari 3`).boundingBox())!.y)));
    expect(new Set(tops).size, `posisi atas ubin: ${tops.join(', ')}`).toBe(1);
    expect((await api.panelByTitle(projectId, 'Induk varian')).activeImageId).toBeNull();
  });

  test('Pakai lembar ini menjadikan varian lembar aktif induk dan memotongnya ke sub', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.varianPakai);
    const parent = await api.panelByTitle(projectId, 'Induk varian');
    const chosen = parent.images.find((image) => image.variantOf?.index === 3)!;
    const own = (await api.panelByTitle(projectId, VARIANT_SUBS[3])).activeImageId;
    await app.open(projectPath(projectId));

    await tile(screen, 'Varian 3 dari 3').getByRole('button', 'Pakai lembar ini').tap();

    await expect(screen.getByRole('status').filter({ hasText: 'Varian 3 dipakai' })).toHaveText(
      /Varian 3 dipakai: jadi lembar aktif panel ini, dan 3 sub adegan memakai potongannya\./,
    );
    await expect(tile(screen, 'Varian 3 dari 3').getByRole('button', 'Sedang dipakai')).toBeDisabled();
    expect((await api.panelByTitle(projectId, 'Induk varian')).activeImageId).toBe(chosen.id);
    const subs = await Promise.all(VARIANT_SUBS.map((name) => api.panelByTitle(projectId, name)));
    const activeCropOf = (index: number) => subs[index].images.find((image) => image.id === subs[index].activeImageId)?.cropOf?.imageId ?? null;
    expect([0, 1, 2].map(activeCropOf)).toEqual([chosen.id, chosen.id, chosen.id]);
    expect(subs[3].activeImageId).toBe(own);
    expect(subs[3].images.some((image) => image.cropOf?.imageId === chosen.id)).toBe(true);
  });

  test('Hapus varian lain memindah varian lain ke trash sesudah konfirmasi', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.varianHapus);
    const parent = await api.panelByTitle(projectId, 'Induk varian');
    const kept = parent.images.find((image) => image.variantOf?.index === 3)!;
    const other = parent.images.find((image) => image.variantOf?.index === 1)!;
    await api.call('POST', `/projects/${projectId}/panels/${parent.id}/images/${kept.id}/use`);
    await app.open(projectPath(projectId));
    await variantRegion(screen).getByRole('button', 'Hapus varian lain').tap();
    const dialog = screen.getByRole('dialog', 'Hapus varian lain?');
    await expect(dialog).toContainText(
      '1 varian lain di kelompok ini dipindah ke folder trash proyek, jadi masih bisa diambil lagi secara manual. Varian 3 yang sedang dipakai tetap ada. Potongan varian yang dihapus di sub adegan tidak ikut terhapus.',
    );

    await dialog.getByRole('button', 'Hapus varian lain').tap();

    await expect(tile(screen, 'Varian 1 dari 3')).toHaveCount(0);
    await expect(tile(screen, 'Varian 3 dari 3').getByRole('button', 'Sedang dipakai')).toBeVisible();
    const after = await api.panelByTitle(projectId, 'Induk varian');
    expect(after.images.map((image) => image.id)).toEqual([kept.id]);
    expect(after.activeImageId).toBe(kept.id);
    expect((await api.imageFile(projectId, other.file)).status).toBe(404);
  });

  test('rute rencana dan generate menolak jumlah varian di luar 1 sampai 12', async ({ app }) => {
    const { api, projectId, parentId } = await sheetProject(app.baseUrl);
    const message = 'Jumlah varian harus bilangan bulat 1 sampai 12.';

    const preview = await Promise.all([0, 13, 2.5, '3', -1].map((variants) => api.attempt('POST', `/projects/${projectId}/generate/preview`, { panelIds: [parentId], variants })));
    const generate = await api.attempt('POST', `/projects/${projectId}/generate`, { panelIds: [parentId], variants: 13 });
    const twelve = await api.attempt('POST', `/projects/${projectId}/generate/preview`, { panelIds: [parentId], variants: 12 });

    expect(preview.map(({ status, error }) => [status, error])).toEqual(Array.from({ length: 5 }, () => [400, message]));
    expect([generate.status, generate.error]).toEqual([400, message]);
    expect(twelve.status).toBe(200);
    expect(twelve.data.items[0].variants).toBe(12);
  });

  test('rute rencana menolak varian untuk lembar yang frame-nya bukan dari sub adegan', async ({ app }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.newProject(namaUnik('Proyek varian tanpa sub'));
    const sceneId = await api.newScene(projectId, { title: 'Scene Tanpa Sub' });
    const sheetId = await api.newPanel(projectId, sceneId, { title: 'Lembar tanpa sub', prompt: 'Shot satu.', storyboardSheet: true, model: 'codex' });
    for (const n of [2, 3]) await api.newPanel(projectId, sceneId, { title: `Sejajar ${n}`, prompt: `Shot ${n}.` });

    const result = await api.attempt('POST', `/projects/${projectId}/generate/preview`, { panelIds: [sheetId], variants: 2 });

    expect([result.status, result.error]).toEqual([
      400,
      'Varian hanya untuk lembar storyboard dari sub adegan: centang lembar storyboard di panel yang punya sub adegan.',
    ]);
  });
});
