// "Pilih frame per sub" di kelompok varian lembar (kontrak-sub-adegan.md 13.6, Tia 29 Nov 2026). Data seed
// (scripts/seed.mjs, seedRound8): induk dengan empat sub dan kelompok 4 varian selesai yang belum dipotong; sub 01.4 punya
// gambar buatannya sendiri. Tiap varian berwarna frame lain (pickFrameColor), jadi potongan yang jadi gambar aktif dicek
// sampai pikselnya, bukan hanya rekamannya. Satu proyek seed per tes yang mengubah data.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { nitemovie, projectPath, type Panel } from '../../helpers/nitemovie.ts';
import { PICK_SUBS, SEED, VARIANT_ERROR, pickFrameColor } from '../../scripts/seed.mjs';

const PARENT = 'Induk pilih frame';
const REFRESH = 'Perbarui lembar dari gambar sub';
const appDir = path.resolve(process.env.NITEMOVIE_APP_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..'));

const region = (screen: any) => screen.getByRole('region', 'Varian lembar storyboard');
const summary = (screen: any) => region(screen).getByText('Pilih frame per sub', { exact: true });
const row = (screen: any, n: number) => region(screen).getByRole('group', `Frame untuk Sub 01.${n}`);
/** Sel varian `variant` di baris sub 01.`sub` (frame ke-`sub`). */
const cell = (screen: any, sub: number, variant: number) =>
  row(screen, sub).getByRole('button', { name: new RegExp(`^Varian ${variant}, frame ${sub}(, sedang dipakai)?$`) });

async function setup(baseUrl: string, title: string) {
  const api = nitemovie(baseUrl);
  const projectId = await api.projectIdByTitle(title);
  const parent = await api.panelByTitle(projectId, PARENT);
  const variant = (index: number) => parent.images.find((image) => image.variantOf?.index === index)!;
  const subs = () => Promise.all(PICK_SUBS.map((name) => api.panelByTitle(projectId, name)));
  return { api, projectId, parent, variant, subs };
}

async function openPicker(app: any, screen: any, projectId: string) {
  await app.open(projectPath(projectId));
  await summary(screen).tap();
}

/** Pilih satu sel dengan klik, lalu tunggu sampai sel itu tercatat dipakai. */
async function pick(screen: any, sub: number, variant: number) {
  await cell(screen, sub, variant).tap();
  await expect(cell(screen, sub, variant)).toHaveAttribute('aria-pressed', 'true');
}

const activeOf = (panel: Panel) => panel.images.find((image) => image.id === panel.activeImageId) ?? null;

/** Warna piksel di tepi kiri tengah gambar aktif sub (di luar garis putih penanda nomor dan di luar bar sinema). */
async function activeColor(api: ReturnType<typeof nitemovie>, projectId: string, panel: Panel) {
  const image = activeOf(panel);
  if (!image) return null;
  const { decodePng } = await import(pathToFileURL(path.join(appDir, 'server', 'png.mjs')).href);
  const { bytes } = await api.imageFile(projectId, image.file);
  const picture = decodePng(bytes);
  const at = (Math.floor(picture.height / 2) * picture.width + 4) * picture.channels;
  return [picture.data[at], picture.data[at + 1], picture.data[at + 2]];
}

describe('pilih frame per sub dari varian lembar', { tags: ['smoke'] }, () => {
  test('pilihan campuran: 01.1 dari varian 1 dan 01.2 dari varian 3 jadi gambar aktif yang benar, sub lain dan induk tetap', async ({ app, screen }) => {
    const s = await setup(app.baseUrl, SEED.pilihCampur);
    const before = await s.subs();
    await openPicker(app, screen, s.projectId);

    await pick(screen, 1, 1);
    await pick(screen, 2, 3);

    const after = await s.subs();
    expect(activeOf(after[0])?.cropOf).toMatchObject({ imageId: s.variant(1).id, frame: 1 });
    expect(activeOf(after[1])?.cropOf).toMatchObject({ imageId: s.variant(3).id, frame: 2 });
    expect(await activeColor(s.api, s.projectId, after[0])).toEqual(pickFrameColor(1, 1));
    expect(await activeColor(s.api, s.projectId, after[1])).toEqual(pickFrameColor(3, 2));
    expect([after[2].activeImageId, after[2].images.length], '01.3 tanpa gambar dan tanpa potongan').toEqual([null, 0]);
    expect([after[3].activeImageId, after[3].images.length], '01.4 tetap di gambar buatannya').toEqual([before[3].activeImageId, 1]);
    expect([after[0].images.length, after[1].images.length], 'hanya frame yang dipilih yang dipotong').toEqual([1, 1]);
    const parent = await s.api.panelByTitle(s.projectId, PARENT);
    expect([parent.activeImageId, parent.images.length]).toEqual([null, 4]);
    expect(parent.images.some((image) => image.variantOf?.usedAt), 'usedAt tidak diisi pilih per sub').toBe(false);
    await expect(cell(screen, 1, 3)).toHaveAttribute('aria-pressed', 'false');
    await expect(cell(screen, 2, 1)).toHaveAttribute('aria-pressed', 'false');
    await expect(region(screen).getByText('Dipakai: varian 1', { exact: true })).toHaveCount(1);
    await expect(region(screen).getByText('Dipakai: varian 3', { exact: true })).toHaveCount(1);
    await expect(region(screen).getByText('Belum punya gambar aktif', { exact: true })).toHaveCount(1);
    await expect(region(screen).getByText('Sekarang memakai gambar buatan sub ini', { exact: true })).toHaveCount(1);
  });

  test('pilih ulang sel yang sama sesudah pindah varian memakai potongan lama, tanpa potongan ganda', async ({ app, screen }) => {
    const s = await setup(app.baseUrl, SEED.pilihUlang);
    await openPicker(app, screen, s.projectId);
    await pick(screen, 1, 2);
    const first = (await s.subs())[0].activeImageId;
    await pick(screen, 1, 1);

    await pick(screen, 1, 2);
    await cell(screen, 1, 2).tap();

    const sub = (await s.subs())[0];
    const crops = (index: number) => sub.images.filter((image) => image.cropOf?.imageId === s.variant(index).id).length;
    expect([crops(1), crops(2), sub.images.length]).toEqual([1, 1, 2]);
    expect(sub.activeImageId).toBe(first);
    await expect(screen.getByRole('status').filter({ hasText: 'Sub 01.1 sekarang memakai frame 1 dari varian 2 (potongan yang sudah ada).' })).toHaveCount(1);
  });

  test('dua permintaan pilih bersamaan untuk sel yang belum dipotong hanya membuat satu potongan', async ({ app }) => {
    const s = await setup(app.baseUrl, SEED.pilihUlang);
    const sub = (await s.subs())[2];
    const url = `/projects/${s.projectId}/panels/${s.parent.id}/images/${s.variant(4).id}/frames/${sub.id}`;

    const results = await Promise.all([1, 2, 3].map(() => s.api.attempt('POST', url)));

    const after = (await s.subs())[2];
    expect(results.map((result) => result.status)).toEqual([200, 200, 200]);
    expect(after.images.filter((image) => image.cropOf?.imageId === s.variant(4).id).length).toBe(1);
    expect(activeOf(after)?.cropOf).toMatchObject({ imageId: s.variant(4).id, frame: 3 });
  });

  test('sub yang memakai hasil Tandai: frame pilihan jadi gambar aktif, hasil Tandai tetap di deretan versi', async ({ app, screen }) => {
    const s = await setup(app.baseUrl, SEED.pilihTandai);
    const before = (await s.subs())[1];
    const marked = activeOf(before)!;
    await openPicker(app, screen, s.projectId);
    await expect(region(screen).getByText('Sekarang memakai hasil Tandai', { exact: true })).toBeVisible();

    await pick(screen, 2, 3);

    const after = (await s.subs())[1];
    expect(activeOf(after)?.cropOf).toMatchObject({ imageId: s.variant(3).id, frame: 2 });
    expect(await activeColor(s.api, s.projectId, after)).toEqual(pickFrameColor(3, 2));
    expect(after.images.map((image) => image.id)).toEqual([...before.images.map((image) => image.id), after.activeImageId]);
    expect(after.images.find((image) => image.id === marked.id)).toMatchObject({ mark: { decision: 'used' } });
    await expect(region(screen).getByText('Sekarang memakai hasil Tandai', { exact: true })).toHaveCount(0);
  });

  test('Perbarui lembar dari gambar sub sesudah pilihan campuran menyusun lembar dari pilihan itu tanpa membatalkannya', async ({ app, screen }) => {
    // 01.1 dipilih dari varian 3 dulu, lalu varian 1: potongan varian 3 lebih baru menurut waktu lembar, jadi tanpa
    // cropOf.sheetAt waktu pilih, "Perbarui lembar" akan memindah 01.1 kembali ke varian 3.
    const s = await setup(app.baseUrl, SEED.pilihPerbarui);
    await openPicker(app, screen, s.projectId);
    await pick(screen, 1, 3);
    await pick(screen, 1, 1);
    await pick(screen, 2, 3);
    await pick(screen, 3, 2);
    const note = region(screen).getByTestId('frame-pilih-catatan');
    await expect(note).toHaveText(
      'Gambar aktif sub sekarang diambil dari varian 1, 2, dan 3. Lembar induk tidak ikut berubah. Tekan "Perbarui lembar dari gambar sub" bila lembarnya perlu disusun dari pilihan ini.',
    );
    const picked = (await s.subs()).map((sub) => sub.activeImageId);

    await region(screen).getByRole('button', REFRESH).tap();

    await expect(note).toHaveCount(0);
    const subs = await s.subs();
    expect(subs.map((sub) => sub.activeImageId)).toEqual(picked);
    const parent = await s.api.panelByTitle(s.projectId, PARENT);
    expect(activeOf(parent)?.composedOf?.map((item: any) => item?.imageId)).toEqual(picked);
    await expect(cell(screen, 1, 1)).toHaveAttribute('aria-pressed', 'true');
    await expect(cell(screen, 2, 3)).toHaveAttribute('aria-pressed', 'true');
    await expect(cell(screen, 3, 2)).toHaveAttribute('aria-pressed', 'true');
  });

  test('Pakai lembar ini sesudah pilihan campuran: varian itu jadi lembar induk dan mengganti sub berpotongan, gambar buatan sub tetap', async ({ app, screen }) => {
    const s = await setup(app.baseUrl, SEED.pilihPakai);
    const own = (await s.subs())[3].activeImageId;
    await openPicker(app, screen, s.projectId);
    await pick(screen, 1, 1);
    await pick(screen, 2, 3);

    await region(screen).getByRole('listitem').filter({ hasText: 'Varian 2 dari 4' }).getByRole('button', 'Pakai lembar ini').tap();

    await expect(cell(screen, 1, 2)).toHaveAttribute('aria-pressed', 'true');
    const subs = await s.subs();
    expect(subs.slice(0, 3).map((sub) => activeOf(sub)?.cropOf?.imageId)).toEqual([s.variant(2).id, s.variant(2).id, s.variant(2).id]);
    expect(subs[3].activeImageId).toBe(own);
    expect((await s.api.panelByTitle(s.projectId, PARENT)).activeImageId).toBe(s.variant(2).id);
    expect(subs[0].images.filter((image) => image.cropOf?.imageId === s.variant(1).id).length, 'potongan varian 1 tetap di versi').toBe(1);
    await expect(region(screen).getByTestId('frame-pilih-catatan')).toHaveCount(0);
    await expect(region(screen).getByText('Dipakai: varian 2', { exact: true })).toHaveCount(3);
  });

  test('kelompok dengan 1 varian selesai (varian lain gagal) tidak menawarkan pilih frame', async ({ app, screen }) => {
    const s = await setup(app.baseUrl, SEED.pilihSatu);

    await app.open(projectPath(s.projectId));

    await expect(region(screen).getByRole('status')).toHaveText('2 varian: 1 selesai, 1 gagal.');
    await expect(summary(screen)).toHaveCount(0);
  });

  test('varian gagal tidak jadi kolom, dan varian JPEG ditandai tidak bisa dipotong tanpa menghalangi varian lain', async ({ app, screen }) => {
    const s = await setup(app.baseUrl, SEED.pilihGagal);
    await openPicker(app, screen, s.projectId);

    await pick(screen, 1, 1);

    await expect(row(screen, 1).getByRole('button')).toHaveCount(2);
    await expect(row(screen, 1).getByRole('button', { name: /^Varian 2,/ })).toHaveCount(0);
    await expect(cell(screen, 2, 3)).toBeDisabled();
    await expect(row(screen, 2)).toContainText('Tidak bisa dipotong');
    await expect(region(screen).getByText('Varian 3 belum bisa dipilih: Lembar ini belum bisa dipotong. Berkas ini JPEG, bukan PNG.', { exact: true })).toBeVisible();
    await expect(region(screen)).toContainText(VARIANT_ERROR);
    expect(activeOf((await s.subs())[0])?.cropOf).toMatchObject({ imageId: s.variant(1).id, frame: 1 });
  });

  test('rute pilih menolak varian JPEG tanpa mengubah sub', async ({ app }) => {
    const s = await setup(app.baseUrl, SEED.pilihGagal);
    const sub = (await s.subs())[1];

    const result = await s.api.attempt('POST', `/projects/${s.projectId}/panels/${s.parent.id}/images/${s.variant(3).id}/frames/${sub.id}`);

    expect([result.status, result.error]).toEqual([400, 'Lembar ini belum bisa dipotong. Berkas ini JPEG, bukan PNG.']);
    const after = (await s.subs())[1];
    expect([after.activeImageId, after.images.length]).toEqual([sub.activeImageId, sub.images.length]);
  });

  test('selagi kotak frame dimuat sel bertulisan Memuat frame dan mati, lalu bisa dipilih sesudah jawabannya datang', async ({ app, screen, browser }) => {
    const s = await setup(app.baseUrl, SEED.pilihTampil);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await browser.route({ method: 'GET', url: `${app.baseUrl}/api/projects/${s.projectId}/panels/${s.parent.id}/images/${s.variant(1).id}/frames` }, async (route: any) => {
      await held;
      await route.fulfill({ json: await (await route.fetch()).json() });
    });
    await openPicker(app, screen, s.projectId);
    await expect(cell(screen, 1, 2)).toBeEnabled();

    await expect(cell(screen, 1, 1)).toBeDisabled();
    await expect(row(screen, 1).getByRole('button', { name: /^Varian 1,/ })).toContainText('Memuat frame…');
    release();

    await expect(cell(screen, 1, 1)).toBeEnabled();
    await expect(row(screen, 1)).not.toContainText('Memuat frame…');
  });

  test('kotak frame satu varian galat: selnya mati dengan alasan, varian lain tetap bisa dipilih', async ({ app, screen, browser }) => {
    const s = await setup(app.baseUrl, SEED.pilihTampil);
    await browser.route({ method: 'GET', url: `${app.baseUrl}/api/projects/${s.projectId}/panels/${s.parent.id}/images/${s.variant(2).id}/frames` }, async (route: any) => {
      await route.fulfill({ status: 500, json: { error: 'Galat uji kotak frame.' } });
    });

    await openPicker(app, screen, s.projectId);

    await expect(region(screen).getByText('Varian 2 belum bisa dipilih: Galat uji kotak frame.', { exact: true })).toBeVisible();
    for (const sub of [1, 2, 3, 4]) await expect(cell(screen, sub, 2)).toBeDisabled();
    await expect(cell(screen, 1, 1)).toBeEnabled();
    await expect(cell(screen, 4, 4)).toBeEnabled();
  });

  test('pilih yang ditolak server menampilkan galat, tidak ada sel yang tercatat dipakai, dan sel bisa dipilih lagi', async ({ app, screen, browser }) => {
    const s = await setup(app.baseUrl, SEED.pilihTampil);
    const sub = (await s.subs())[0];
    await browser.route({ method: 'POST', url: `${app.baseUrl}/api/projects/${s.projectId}/panels/${s.parent.id}/images/${s.variant(3).id}/frames/${sub.id}` }, async (route: any) => {
      await route.fulfill({ status: 400, json: { error: 'Galat uji pilih frame.' } });
    });
    await openPicker(app, screen, s.projectId);

    await cell(screen, 1, 3).tap();

    await expect(screen.getByText('Galat uji pilih frame.')).toBeVisible();
    await expect(cell(screen, 1, 3)).toHaveAttribute('aria-pressed', 'false');
    await expect(cell(screen, 1, 3)).toBeEnabled();
    expect((await s.subs())[0].activeImageId).toBeNull();
  });

  test('thumbnail tiap sel menampilkan frame sub itu dari varian itu', async ({ app, screen, browser }) => {
    // Titik di 4% lebar dan tengah tinggi tiap wadah .frame-crop dipetakan ke piksel lembar lewat posisi <img> yang
    // dirender, lalu warnanya dibaca dari lembar itu sendiri (kanvas, asal yang sama).
    const s = await setup(app.baseUrl, SEED.pilihTampil);
    await openPicker(app, screen, s.projectId);
    await expect(cell(screen, 4, 4)).toBeEnabled();

    const seen = await browser.evaluate(async () => {
      const out: Record<string, number[]> = {};
      for (const button of document.querySelectorAll<HTMLButtonElement>('.frame-sel')) {
        const img = button.querySelector<HTMLImageElement>('.frame-crop img')!;
        if (!img.complete) await img.decode();
        const box = button.querySelector('.frame-crop')!.getBoundingClientRect();
        const pic = img.getBoundingClientRect();
        const scale = img.naturalWidth / pic.width;
        const x = Math.floor((box.left + box.width * 0.04 - pic.left) * scale);
        const y = Math.floor((box.top + box.height / 2 - pic.top) * scale);
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const context = canvas.getContext('2d')!;
        context.drawImage(img, 0, 0);
        out[button.getAttribute('aria-label')!] = [...context.getImageData(x, y, 1, 1).data.slice(0, 3)];
      }
      return out;
    });

    const expected: Record<string, number[]> = {};
    for (const sub of [1, 2, 3, 4]) for (const variant of [1, 2, 3, 4]) expected[`Varian ${variant}, frame ${sub}`] = pickFrameColor(variant, sub);
    expect(seen).toEqual(expected);
  });

  test('sub yang sudah dihapus tidak jadi baris, dan rute pilih untuk sub itu ditolak tanpa mengubah apa pun', async ({ app, screen }) => {
    const s = await setup(app.baseUrl, SEED.pilihHapusSub);
    const removed = (await s.subs())[2];
    await s.api.call('DELETE', `/projects/${s.projectId}/panels/${removed.id}`);
    await openPicker(app, screen, s.projectId);

    const result = await s.api.attempt('POST', `/projects/${s.projectId}/panels/${s.parent.id}/images/${s.variant(1).id}/frames/${removed.id}`);
    const fourthCell = row(screen, 3).getByRole('button', { name: /^Varian 2, frame 4(, sedang dipakai)?$/ });
    await fourthCell.tap();
    await expect(fourthCell).toHaveAttribute('aria-pressed', 'true');

    expect(result.status).toBe(404);
    await expect(region(screen).getByRole('group', { name: /^Frame untuk Sub/ })).toHaveCount(3);
    await expect(region(screen).getByText('Pilih sub tiga')).toHaveCount(0);
    const subs = await s.api.project(s.projectId);
    const all = subs.scenes.flatMap((scene: any) => scene.panels);
    expect(all.some((panel: any) => panel.id === removed.id)).toBe(false);
    // Sesudah 01.3 dihapus, 01.4 lama menjadi 01.3 di pohon, tetapi frame-nya tetap frame 4 lembar.
    const fourth = await s.api.panelByTitle(s.projectId, PICK_SUBS[3]);
    expect(activeOf(fourth)?.cropOf).toMatchObject({ imageId: s.variant(2).id, frame: 4 });
  });
});
