// Sisa job Codex dan giliran antarlembar (kontrak-antrean.md bagian 5, kontrak-sub-adegan.md 13.2 dan 13.4), kasus Ay
// 29 Nov 2026: 6 varian di 5 lembar sekaligus. Server uji tidak bisa menahan job Codex dalam keadaan antre (Codex tidak
// terpasang, dan job Codex ditandai gagal saat server mulai), jadi jawaban GET proyek di browser diberi `panel.job` dan
// `panel.variants` seperti state server saat itu. Yang diuji: kalimat dan angka di layar atas state itu. Ditulis Vinka.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { namaUnik, nitemovie, projectPath } from '../../helpers/nitemovie.ts';

type Json = Record<string, any>;
type LaneState = { index: number; status: 'running' | 'queued' | 'failed'; at: number; cancelled?: boolean; engine?: string };

const T0 = Date.parse('2026-11-29T04:25:00.000Z');
const at = (seconds: number) => new Date(T0 + seconds * 1000).toISOString();
const TIME = '(108 sampai 135 detik per lembar, menurut log lembar Codex 28 Nov)';
const KEPT = 'Varian tidak dipotong ke sub adegan dan tidak mengganti gambar aktif sampai kamu menekan "Pakai lembar ini".';

/** Proyek baru: 5 induk lembar bermodel Codex ("Lembar 1" sampai "Lembar 5"), masing-masing dengan empat sub. */
async function fiveSheets(baseUrl: string) {
  const api = nitemovie(baseUrl);
  const projectId = await api.newProject(namaUnik('Proyek antrean Codex'));
  const sceneId = await api.newScene(projectId, { title: 'Scene Antrean Codex' });
  for (const n of [1, 2, 3, 4, 5]) {
    const parentId = await api.newPanel(projectId, sceneId, { title: `Lembar ${n}`, prompt: `Empat shot lembar ${n}.`, storyboardSheet: true, model: 'codex' });
    for (const k of [1, 2, 3, 4]) await api.newPanel(projectId, sceneId, { title: `L${n} sub ${k}`, prompt: `Shot ${k}.` }, parentId);
  }
  return projectId;
}

/** Job varian Codex (6 varian) di panel "Lembar n" pada jawaban GET proyek di browser ini. */
async function injectLanes(browser: any, baseUrl: string, projectId: string, lanes: Record<number, LaneState>) {
  await browser.route(`${baseUrl}/api/projects/${projectId}`, async (route: any) => {
    const project = await (await route.fetch()).json();
    for (const scene of project.scenes) {
      for (const panel of scene.panels as Json[]) {
        const n = Number(/^Lembar (\d)$/.exec(panel.title)?.[1]);
        const lane = lanes[n];
        if (!lane) continue;
        const batchId = `vb_uji_${n}`;
        panel.variants = { batchId, total: 6, done: Array.from({ length: lane.index - 1 }, (_, i) => i + 1), failed: [], ...(lane.cancelled ? { cancelled: true } : {}) };
        panel.job = {
          engine: lane.engine ?? 'codex',
          status: lane.status,
          queuedAt: at(lane.at),
          ...(lane.status === 'running' ? { startedAt: at(lane.at) } : {}),
          ...(lane.status === 'failed' ? { error: 'Codex kena batas pemakaian.', errorCode: 'usage-limit' } : {}),
          modelName: 'Codex',
          storyboard: { frames: 4, subs: true },
          variant: { batchId, index: lane.index, total: 6, directed: true },
        };
      }
    }
    await route.fulfill({ json: project });
  });
}

// Keadaan Ay sesudah 7 varian jadi: L1v1 L2v1 L3v1 L4v1 L5v1 L1v2 L2v2 selesai, L3v2 berjalan, sisanya antre.
const AY_LATER: Record<number, LaneState> = {
  1: { index: 3, status: 'queued', at: 840 },
  2: { index: 3, status: 'queued', at: 850 },
  3: { index: 2, status: 'running', at: 600 },
  4: { index: 2, status: 'queued', at: 720 },
  5: { index: 2, status: 'queued', at: 780 },
};
// Awal kasus Ay: lembar 1 sampai 4 sudah masuk dengan 6 varian, lembar 5 belum.
const AY_START: Record<number, LaneState> = {
  1: { index: 1, status: 'running', at: 0 },
  2: { index: 1, status: 'queued', at: 10 },
  3: { index: 1, status: 'queued', at: 20 },
  4: { index: 1, status: 'queued', at: 30 },
};

const dockButton = (screen: any) => screen.getByRole('button', { name: /^Antrean generate/ });
const badgeText = (browser: any) => browser.evaluate(() => document.querySelector('.antrean-badge')?.textContent?.trim() ?? null);
const selectPanel = (screen: any, title: string) => screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: new RegExp(`${title}$|${title}\\b`) }).first().tap();

async function openSheetDialog(screen: any, title: string) {
  await selectPanel(screen, title);
  await screen.getByRole('heading', title, { level: 2 }).waitFor();
  await screen.getByRole('button', 'Generate lembar storyboard').tap();
  return screen.getByRole('dialog', 'Generate lembar storyboard');
}

describe('antrean Codex: sisa varian dan giliran antarlembar', { tags: ['smoke'] }, () => {
  test('lencana dan label tombol antrean menghitung 18 varian yang belum masuk antrean (23 job, kasus Ay)', async ({ app, screen, browser }) => {
    const projectId = await fiveSheets(app.baseUrl);
    await injectLanes(browser, app.baseUrl, projectId, AY_LATER);

    await app.open(projectPath(projectId));

    await expect(dockButton(screen)).toHaveAttribute('aria-label', 'Antrean generate: 23 job tersisa (5 berjalan atau antre, 18 varian menunggu giliran)');
    await expect.poll(() => badgeText(browser)).toBe('23');
  });

  test('pop up antrean menyebut 23 job Codex dari 5 lembar dan perkiraan 41,4 sampai 51,8 menit', async ({ app, screen, browser }) => {
    const projectId = await fiveSheets(app.baseUrl);
    await injectLanes(browser, app.baseUrl, projectId, AY_LATER);
    await app.open(projectPath(projectId));

    await dockButton(screen).tap();

    const panel = screen.getByRole('region', 'Antrean generate');
    await expect(panel.getByTestId('antrean-codex')).toHaveText(
      `Codex: 23 job tersisa dari 5 lembar, termasuk 18 varian yang belum masuk antrean. Satu proses, bergiliran satu job tiap giliran, jadi semuanya kira-kira selesai dalam 41,4 sampai 51,8 menit ${TIME}.`,
    );
    await expect(panel.getByRole('heading', 'Sedang berjalan (5)')).toBeVisible();
    // Detail baris: "Scene 1 / Panel 01 · Varian 3 dari 6, 3 menunggu giliran · Lembar 1".
    await expect(panel.getByText('Varian 3 dari 6, 3 menunggu giliran · Lembar 1', { exact: false })).toBeVisible();
    await expect(panel.getByText('Varian 2 dari 6, 4 menunggu giliran · Lembar 3', { exact: false })).toBeVisible();
  });

  test('kelompok varian lembar 1 menyebut giliran dengan 19 job dari 4 lembar lain dan sisa 4 varian', async ({ app, screen, browser }) => {
    const projectId = await fiveSheets(app.baseUrl);
    await injectLanes(browser, app.baseUrl, projectId, AY_LATER);
    await app.open(projectPath(projectId));

    await selectPanel(screen, 'Lembar 1');

    const region = screen.getByRole('region', 'Varian lembar storyboard');
    await expect(region.getByTestId('varian-codex-giliran')).toHaveText(
      `Codex bergiliran dengan 19 job dari 4 lembar lain, termasuk 15 varian yang belum masuk antrean, satu job tiap giliran, jadi varian berikutnya di sini menunggu giliran job itu. Sisa 4 varian lembar ini kira-kira selesai dalam 34,2 sampai 42,8 menit ${TIME}.`,
    );
    await expect(region.getByRole('status')).not.toContainText('Codex');
  });

  test('kelompok varian lembar 3 yang sedang berjalan selesai di giliran 21, bukan sesudah 5 job berturut', async ({ app, screen, browser }) => {
    // Giliran server: L3 L4 L5 L1 L2 berputar (job lembar yang selesai kembali ke ujung antrean), jadi job terakhir L3
    // di giliran 21: 37,8 sampai 47,3 menit. Kalau dihitung berurutan per lembar hasilnya 5 giliran (9 sampai 11,3 menit).
    const projectId = await fiveSheets(app.baseUrl);
    await injectLanes(browser, app.baseUrl, projectId, AY_LATER);
    await app.open(projectPath(projectId));

    await selectPanel(screen, 'Lembar 3');

    await expect(screen.getByRole('region', 'Varian lembar storyboard').getByTestId('varian-codex-giliran')).toHaveText(
      `Codex bergiliran dengan 18 job dari 4 lembar lain, termasuk 14 varian yang belum masuk antrean, satu job tiap giliran, jadi varian berikutnya di sini menunggu giliran job itu. Sisa 5 varian lembar ini kira-kira selesai dalam 37,8 sampai 47,3 menit ${TIME}.`,
    );
  });

  test('dialog Generate lembar kelima x 6 varian sesudah 4 lembar lain masuk: varian terakhir 54 sampai 67,5 menit', async ({ app, screen, browser }) => {
    const projectId = await fiveSheets(app.baseUrl);
    await injectLanes(browser, app.baseUrl, projectId, AY_START);
    await app.open(projectPath(projectId));
    const dialog = await openSheetDialog(screen, 'Lembar 5');

    await dialog.getByRole('combobox', 'Jumlah varian lembar').selectOption('6');

    // Ringkasan role=status hanya memuat yang berubah saat jumlah varian diganti; kalimat antrean (berubah tiap job
    // Codex lain maju) ada di elemen terpisah tanpa wilayah live, dan dibacakan lewat aria-describedby pilihan jumlah.
    await expect(dialog.getByTestId('variant-field').getByRole('status')).toHaveText(
      `6 varian berarti 6 job Codex, dikerjakan satu per satu karena antrean Codex hanya menjalankan satu proses. Memakai jatah Codex 6 kali. ${KEPT}`,
    );
    await expect(dialog.getByTestId('varian-antrean')).toHaveText(
      'Codex masih punya 24 job lain dari 4 lembar, termasuk 20 varian yang belum masuk antrean. Varian ini dikerjakan bergiliran dengan job itu, satu job tiap giliran, ' +
        `jadi varian terakhirnya kira-kira selesai dalam 54 sampai 67,5 menit ${TIME}.`,
    );
    const a11y = await browser.evaluate(() => {
      const queue = document.querySelector('dialog[open] [data-testid="varian-antrean"]')!;
      const select = document.querySelector('dialog[open] select#gen-varian')!;
      return {
        live: Boolean(queue.closest('[role="status"], [aria-live], [role="alert"], [role="log"]')),
        describedBy: (select.getAttribute('aria-describedby') ?? '').split(/\s+/).includes(queue.id) && queue.id !== '',
      };
    });
    expect(a11y, 'kalimat antrean: di luar wilayah live, ikut deskripsi pilihan jumlah varian').toEqual({ live: false, describedBy: true });
  });

  test('dialog Generate lembar kelima tanpa varian di belakang 24 job: lembarnya 9 sampai 11,3 menit', async ({ app, screen, browser }) => {
    const projectId = await fiveSheets(app.baseUrl);
    await injectLanes(browser, app.baseUrl, projectId, AY_START);
    await app.open(projectPath(projectId));

    const dialog = await openSheetDialog(screen, 'Lembar 5');

    await expect(dialog.getByTestId('variant-field').getByRole('status')).toHaveText('Satu lembar, seperti biasa: langsung dipotong ke sub adegan.');
    await expect(dialog.getByTestId('varian-antrean')).toHaveText(
      'Codex masih punya 24 job lain dari 4 lembar, termasuk 20 varian yang belum masuk antrean. ' +
        `Lembar ini dikerjakan bergiliran dengan job itu, satu job tiap giliran, jadi lembarnya kira-kira selesai dalam 9 sampai 11,3 menit ${TIME}.`,
    );
    expect(
      await browser.evaluate(() => Boolean(document.querySelector('dialog[open] [data-testid="varian-antrean"]')!.closest('[role="status"], [aria-live], [role="alert"], [role="log"]'))),
      'kalimat antrean di wilayah live',
    ).toBe(false);
    await expect(dockButton(screen)).toHaveAttribute('aria-label', 'Antrean generate: 24 job tersisa (4 berjalan atau antre, 20 varian menunggu giliran)');
  });

  test('tanpa job Codex lain dialog, tombol antrean, dan pop up memakai teks lama', async ({ app, screen }) => {
    const projectId = await fiveSheets(app.baseUrl);
    await app.open(projectPath(projectId));
    await expect(dockButton(screen)).toHaveAttribute('aria-label', 'Antrean generate: tidak ada yang berjalan');
    const dialog = await openSheetDialog(screen, 'Lembar 5');

    await dialog.getByRole('combobox', 'Jumlah varian lembar').selectOption('6');

    await expect(dialog.getByTestId('variant-field').getByRole('status')).toHaveText(
      '6 varian berarti 6 job Codex, dikerjakan satu per satu karena antrean Codex hanya menjalankan satu proses. ' +
        `Menurut log lembar Codex 28 Nov (108 sampai 135 detik per job) butuh kira-kira 10,8 sampai 13,5 menit, dan memakai jatah Codex 6 kali. ${KEPT}`,
    );
    await expect(screen.getByTestId('antrean-codex')).toHaveCount(0);
  });

  test('kelompok yang dibatalkan, job gagal, dan job Topview tidak ikut dihitung sebagai giliran Codex', async ({ app, screen, browser }) => {
    // L1 dibatalkan selagi varian 2 berjalan: tinggal 1 job. L2 berhenti gagal. L3 antre varian 2: 5 job. L4 Topview: 4
    // varian menunggu di lencana, bukan giliran Codex. L5 tanpa job.
    const projectId = await fiveSheets(app.baseUrl);
    await injectLanes(browser, app.baseUrl, projectId, {
      1: { index: 2, status: 'running', at: 0, cancelled: true },
      2: { index: 3, status: 'failed', at: 5 },
      3: { index: 2, status: 'queued', at: 20 },
      4: { index: 2, status: 'queued', at: 30, engine: 'topview' },
    });
    await app.open(projectPath(projectId));

    await dockButton(screen).tap();

    await expect(dockButton(screen)).toHaveAttribute('aria-label', /^Antrean generate: 11 job tersisa \(3 berjalan atau antre, 8 varian menunggu giliran\)/);
    await expect.poll(() => badgeText(browser)).toBe('11');
    await expect(screen.getByTestId('antrean-codex')).toHaveText(
      `Codex: 6 job tersisa dari 2 lembar, termasuk 4 varian yang belum masuk antrean. Satu proses, bergiliran satu job tiap giliran, jadi semuanya kira-kira selesai dalam 10,8 sampai 13,5 menit ${TIME}.`,
    );
  });

  test('kelompok yang dibatalkan selagi varian 2 berjalan tidak menyebut varian berikutnya yang menunggu giliran', async ({ app, screen, browser }) => {
    // Temuan V1 (29 Nov 2026): sisa varian L1 dibatalkan, jadi job yang berjalan adalah varian terakhirnya (giliran 1).
    const projectId = await fiveSheets(app.baseUrl);
    await injectLanes(browser, app.baseUrl, projectId, {
      1: { index: 2, status: 'running', at: 0, cancelled: true },
      3: { index: 2, status: 'queued', at: 20 },
    });
    await app.open(projectPath(projectId));

    await selectPanel(screen, 'Lembar 1');

    await expect(screen.getByRole('region', 'Varian lembar storyboard').getByTestId('varian-codex-giliran')).toHaveText(
      `Varian terakhir lembar ini kira-kira selesai dalam 1,8 sampai 2,3 menit ${TIME}.`,
    );
  });

  test('kelompok yang varian terakhirnya antre di belakang lembar lain selesai di giliran 2 tanpa kalimat varian berikutnya', async ({ app, screen, browser }) => {
    // L2 berjalan (varian 2 dari 6), L1 menunggu varian 6 dari 6: giliran L1 nomor 2, jadi 3,6 sampai 4,5 menit.
    const projectId = await fiveSheets(app.baseUrl);
    await injectLanes(browser, app.baseUrl, projectId, {
      1: { index: 6, status: 'queued', at: 840 },
      2: { index: 2, status: 'running', at: 600 },
    });
    await app.open(projectPath(projectId));

    await selectPanel(screen, 'Lembar 1');

    await expect(screen.getByRole('region', 'Varian lembar storyboard').getByTestId('varian-codex-giliran')).toHaveText(
      `Varian terakhir lembar ini kira-kira selesai dalam 3,6 sampai 4,5 menit ${TIME}.`,
    );
  });
});
