// Data uji sintetis untuk e2e NiteMovie. Dipanggil launch.mjs sebelum server menyala, dengan
// STORYBOARD_DATA_DIR sudah menunjuk ke folder sementara run ini. Bentuk data dibuat lewat fungsi
// store aplikasi yang sedang diuji (bukan JSON tulisan tangan), supaya tetap sah untuk skemanya.
// Gambar panel tidak bisa dibuat lewat API tanpa generate, jadi PNG sintetis ditulis di sini.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Satu proyek per skenario yang mengubah data, supaya tes paralel tidak saling mengganggu.
export const SEED = {
  versiPilih: 'Uji Versi Pilih',
  versiHapus: 'Uji Versi Hapus',
  lembarSusun: 'Uji Lembar Susun',
  lembarUlang: 'Uji Lembar Ulang',
  lembarKosong: 'Uji Lembar Kosong',
  // Sub dengan potongan dua lembar (kontrak-sub-adegan.md bagian 4 dan 11), lihat seedCropSheets di bawah.
  lembarPotongan: 'Uji Lembar Potongan',
  lembarPotonganUlang: 'Uji Lembar Potongan Ulang',
  lembarTerhapus: 'Uji Lembar Terhapus',
  bugbash: 'Uji Bug Bash',
  // Putaran 5 (28 Nov 2026 malam): hapus versi, varian lembar, bar sinema. Lihat seedRound5 di bawah.
  hapusVersi: 'Uji Hapus Versi',
  hapusLembar: 'Uji Hapus Lembar Sub',
  varianTampil: 'Uji Varian Tampil',
  varianPakai: 'Uji Varian Pakai',
  varianHapus: 'Uji Varian Hapus',
  barVarian: 'Uji Bar Varian',
  barJpeg: 'Uji Bar JPEG',
  // Putaran 7 (29 Nov 2026): varian berarahan variasi dan potongan berasio frame. Lihat seedRound7 di bawah.
  varianArahan: 'Uji Varian Arahan',
  varianLama: 'Uji Varian Lama',
  potongRasio: 'Uji Potong Rasio',
  // Putaran 8 (29 Nov 2026): pilih frame per sub dari varian (kontrak-sub-adegan.md 13.6). Lihat seedRound8 di bawah.
  pilihCampur: 'Uji Pilih Frame Campur',
  pilihUlang: 'Uji Pilih Frame Ulang',
  pilihTandai: 'Uji Pilih Frame Tandai',
  pilihPerbarui: 'Uji Pilih Frame Perbarui',
  pilihPakai: 'Uji Pilih Frame Pakai',
  pilihKeyboard: 'Uji Pilih Frame Keyboard',
  pilihTampil: 'Uji Pilih Frame Tampil',
  pilihSatu: 'Uji Pilih Frame Satu Varian',
  pilihGagal: 'Uji Pilih Frame Varian Gagal',
  pilihHapusSub: 'Uji Pilih Frame Sub Dihapus',
  // Putaran 9 (29 Nov 2026): panah varian di dialog Gambar (kontrak-sub-adegan.md 13.4). Lihat seedRound9 di bawah.
  panahLihat: 'Uji Panah Varian',
  panahHapus: 'Uji Panah Varian Hapus',
  panahAktif: 'Uji Panah Varian Aktif',
  panahFokusAktif: 'Uji Panah Fokus Aktif',
  kunciVarian: 'Uji Kunci Wajah Varian',
  // Putaran 10 (29 Nov 2026): prompt panel, tag wajah, dan kunci wajah di klip video (kontrak-video.md butir 10).
  // Lihat seedKlipWajah di bawah.
  klipWajah: 'Uji Klip Tag Wajah',
  // Tandai coretan (kontrak-tandai.md bagian 14). Lihat seedTandaiCoretan di bawah.
  tandaiCoretan: 'Uji Tandai Coretan',
};

/** Prompt dasar kelompok berarahan di proyek panah. */
export const ARROW_BASE_PROMPT = 'Lembar sintetis Uji Panah Varian: empat shot penari di aula.';
/** Prompt dasar kelompok Uji Kunci Wajah Varian, sebelum paragraf kunci wajah. */
export const KEY_VARIANT_BASE_PROMPT = 'Lembar sintetis Uji Kunci Wajah Varian: Rani menari di aula.';

/** Sub di proyek pilih frame, urut pohon 01.1 sampai 01.4. Sub keempat punya gambar buatannya sendiri. */
export const PICK_SUBS = ['Pilih sub satu', 'Pilih sub dua', 'Pilih sub tiga', 'Pilih sub empat'];

/** Warna frame `frame` (mulai 1) di lembar varian `index` buatan seedRound8: sheetPicture(2, 2, index * 2). */
export const pickFrameColor = (index, frame) => COLORS[(index * 2 + frame - 1) % COLORS.length];

/** Prompt dasar kelompok varian Uji Varian Arahan; varian 2 dan seterusnya diawali arahan variasinya. */
export const VARIANT_BASE_PROMPT = 'Lembar sintetis Uji Varian Arahan: empat shot penari di aula.';

/** Sub di proyek varian, urut pohon 01.1 sampai 01.4. Sub keempat punya gambar buatannya sendiri. */
export const VARIANT_SUBS = ['Varian sub satu', 'Varian sub dua', 'Varian sub tiga', 'Varian sub empat'];
/** Pesan galat varian 2 yang gagal, sama dengan contoh di bukti Tia. */
export const VARIANT_ERROR = 'Konten ditolak oleh model';

/** Sub di proyek potongan, urut pohon 01.1 sampai 01.4, dan gambar aktifnya sebelum tombol susun ditekan. */
export const CROP_SUBS = ['Potongan satu', 'Potongan dua', 'Potongan tiga', 'Potongan empat'];
// Waktu lembar: lama 27 Nov (seperti data Ay), baru 28 Nov.
export const SHEET_TIMES = { old: '2026-11-27T09:00:00.000Z', new: '2026-11-28T09:00:00.000Z' };

export const BUGBASH_CHARTERS = ['hp390', 'hp360', 'keyboard', 'muat-ulang', 'ekstrem', 'gaya', 'lembar'];

const COLORS = [
  [196, 64, 52],
  [52, 140, 86],
  [48, 92, 180],
  [212, 160, 40],
  [120, 72, 160],
  [40, 150, 160],
  [160, 100, 60],
  [90, 90, 90],
  [200, 90, 140],
];

/** PNG RGB polos berwarna dengan `stripes` garis putih tegak sebagai penanda nomor (tanpa perender huruf). */
function stripedPicture(width, height, color, stripes) {
  const data = Buffer.alloc(width * height * 3);
  const band = Math.max(4, Math.floor(width / 24));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 3;
      const stripeIndex = Math.floor((x - band) / (band * 2));
      const inStripe = x >= band && stripeIndex < stripes && (x - band) % (band * 2) < band && y > height * 0.2 && y < height * 0.8;
      const [r, g, b] = inStripe ? [255, 255, 255] : color;
      data[at] = r;
      data[at + 1] = g;
      data[at + 2] = b;
    }
  }
  return { width, height, channels: 3, data };
}

/**
 * Lembar storyboard grid `columns` x `rows` dengan gutter dan tepi putih 16 px, seperti lembar yang dipotong
 * sheetCells (server/sheet-crop.mjs: gutter = kolom atau baris yang paling sedikit 90% putih). Frame ke-n berwarna
 * COLORS[colorStart + n] dengan n+1 garis putih yang hanya setinggi 60% frame, jadi tidak terbaca sebagai gutter.
 */
function sheetPicture(columns, rows, colorStart, { cellW = 320, cellH = 180 } = {}) {
  const gutter = 16;
  const width = gutter + columns * (cellW + gutter);
  const height = gutter + rows * (cellH + gutter);
  const data = Buffer.alloc(width * height * 3, 255);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const n = row * columns + column;
      const cell = stripedPicture(cellW, cellH, COLORS[(colorStart + n) % COLORS.length], n + 1);
      const left = gutter + column * (cellW + gutter);
      const top = gutter + row * (cellH + gutter);
      for (let y = 0; y < cellH; y += 1) cell.data.copy(data, ((top + y) * width + left) * 3, y * cellW * 3, (y + 1) * cellW * 3);
    }
  }
  return { width, height, channels: 3, data };
}

export async function seed(appDir) {
  const load = (file) => import(pathToFileURL(path.join(appDir, 'server', file)).href);
  const store = await load('store.mjs');
  const { imagesDir } = await load('config.mjs');
  const { encodePng } = await load('png.mjs');

  store.loadProjects();

  let imageCount = 0;
  // Rekaman sama dengan gambar hasil generate (addPanelImage di server/generate.mjs), model "Seed uji".
  const addImage = (projectId, panelId, number, label, { picture = null, createdAt = null, extra = {}, activate = true } = {}) => {
    const id = store.newId('img');
    const file = `${id}.png`;
    const bytes = encodePng(picture || stripedPicture(320, 180, COLORS[(number - 1) % COLORS.length], number));
    fs.mkdirSync(imagesDir(projectId), { recursive: true });
    fs.writeFileSync(path.join(imagesDir(projectId), file), bytes);
    store.addPanelImage(panelId, {
      id,
      file,
      bytes: bytes.length,
      model: 'seed-uji',
      modelName: 'Seed uji',
      taskType: 'text_to_image',
      parameters: { aspectRatio: '16:9' },
      prompt: `Gambar sintetis ${label}`,
      assetIds: [],
      outfitIds: {},
      referenceNodeIds: [],
      canvasId: null,
      nodeId: null,
      taskId: null,
      createdAt: createdAt || new Date(Date.UTC(2026, 10, 28, 8, imageCount)).toISOString(),
      cost: { quota: 'none', estimate: null, actual: null },
      ...extra,
    }, { activate });
    imageCount += 1;
    return id;
  };

  const newProject = (title, stylePrompt = 'Gaya uji proyek: warna datar, garis tegas.') =>
    store.createProject({ title, template: 'kosong', settings: { aspectRatio: '16:9', stylePrompt } });

  const newScene = (projectId, fields) => {
    const scene = store.addScene(projectId);
    store.updateScene(projectId, scene.id, fields);
    return scene;
  };

  const newPanel = (projectId, sceneId, title, prompt, parentId = null) => {
    const panel = store.addPanel(projectId, sceneId, parentId);
    store.updatePanel(projectId, panel.id, { title, prompt });
    return panel;
  };

  // Deretan versi: tiga gambar, versi 3 aktif (versi terakhir yang ditambahkan).
  for (const title of [SEED.versiPilih, SEED.versiHapus]) {
    const project = newProject(title);
    const scene = newScene(project.id, { title: 'Scene Versi' });
    const panel = newPanel(project.id, scene.id, 'Panel tiga versi', 'Penari di panggung, sudut lebar.');
    for (const n of [1, 2, 3]) addImage(project.id, panel.id, n, `${title} versi ${n}`);
  }

  // Lembar dari gambar sub: induk dengan tiga sub, dua bergambar, satu belum; plus panel utama tanpa sub.
  for (const title of [SEED.lembarSusun, SEED.lembarUlang]) {
    const project = newProject(title);
    const scene = newScene(project.id, { title: 'Scene Lembar' });
    const parent = newPanel(project.id, scene.id, 'Induk lembar', 'Rangkaian tiga shot penari.');
    const subs = ['Sub satu', 'Sub dua', 'Sub tiga'].map((name, index) =>
      newPanel(project.id, scene.id, name, `Shot ${index + 1} penari.`, parent.id),
    );
    addImage(project.id, subs[0].id, 1, `${title} sub 1`);
    addImage(project.id, subs[1].id, 2, `${title} sub 2`);
    newPanel(project.id, scene.id, 'Panel tanpa sub', 'Panel utama tanpa sub adegan.');
  }

  {
    const project = newProject(SEED.lembarKosong);
    const scene = newScene(project.id, { title: 'Scene Lembar Kosong' });
    const parent = newPanel(project.id, scene.id, 'Induk tanpa gambar', 'Dua shot belum digenerate.');
    newPanel(project.id, scene.id, 'Sub kosong satu', 'Shot satu.', parent.id);
    newPanel(project.id, scene.id, 'Sub kosong dua', 'Shot dua.', parent.id);
  }

  // Potongan dua lembar, meniru data Ay 27 dan 28 Nov (kontrak-sub-adegan.md bagian 11). Lembar lama lalu lembar baru
  // dipotong lewat cropSheetImage aplikasi tanpa replaceCrops (sama dengan "Potong lembar ke sub adegan" di Galeri),
  // jadi tiap sub punya dua potongan dan tetap aktif di potongan lembar lama. Sesudah itu 01.2 dipilih ke potongan
  // lembar baru dan 01.4 mendapat gambar buatannya sendiri (gambar aktif bukan potongan).
  const cropProject = async (title, { deleteOld = false } = {}) => {
    const project = newProject(title);
    const scene = newScene(project.id, { title: 'Scene Potongan' });
    const parent = newPanel(project.id, scene.id, 'Induk potongan', 'Empat shot penari di aula.');
    const subs = CROP_SUBS.map((name, index) => newPanel(project.id, scene.id, name, `Shot ${index + 1} penari.`, parent.id));
    const storyboard = { panelIds: subs.map((sub) => sub.id), frames: subs.length, columns: 2, rows: 2, subs: true };
    const sheets = {};
    for (const [age, colorStart] of [['old', 0], ['new', 4]]) {
      sheets[age] = addImage(project.id, parent.id, 1, `${title} lembar ${age}`, {
        picture: sheetPicture(2, 2, colorStart),
        createdAt: SHEET_TIMES[age],
        extra: { storyboard },
      });
      const cropped = await store.cropSheetImage(project.id, parent.id, sheets[age]);
      if (cropped.length !== subs.length) throw new Error(`Seed ${title}: lembar ${age} terpotong ke ${cropped.length} dari ${subs.length} sub.`);
    }
    const cropOf = (sub, age) => store.findPanel(project.id, sub.id).panel.images.find((image) => image.cropOf?.imageId === sheets[age]);
    store.updatePanel(project.id, subs[1].id, { activeImageId: cropOf(subs[1], 'new').id });
    addImage(project.id, subs[3].id, 7, `${title} gambar buatan sub`);
    if (deleteOld) {
      // Potongan buatan sebelum 28 Nov 2026 tidak mencatat cropOf.sheetAt (bagian 11.1 butir 3), dan lembar sumbernya
      // sudah dihapus dari induk, seperti sub Panel 01 dan 02 di proyek Ay. Rekaman lain tidak disentuh.
      for (const sub of subs) {
        delete cropOf(sub, 'old').cropOf.sheetAt;
        store.updatePanel(project.id, sub.id, {});
      }
      await store.deleteImage(project.id, parent.id, sheets.old);
    }
  };
  await cropProject(SEED.lembarPotongan);
  await cropProject(SEED.lembarPotonganUlang);
  await cropProject(SEED.lembarTerhapus, { deleteOld: true });

  await seedRound5({ store, imagesDir, addImage, newProject, newScene, newPanel });
  seedRound7({ store, addImage, newProject, newScene, newPanel });
  await seedRound8({ store, imagesDir, addImage, newProject, newScene, newPanel });
  await seedRound9({ store, addImage, newProject, newScene, newPanel, plan: await load('plan.mjs') });
  await seedKlipWajah({ store, addImage, newProject, newScene, newPanel, encodePng });
  await seedTandaiCoretan({ store, addImage, newProject, newScene, newPanel, encodePng });

  // Proyek kaya untuk bug bash: dua scene, satu dengan gaya khusus, induk berempat sub bergambar,
  // aset karakter dengan nama kembar, dan panel bergambar untuk Galeri dan Tandai.
  const richProject = async (title) => {
    const project = newProject(title, 'GAYA-PROYEK: cat air pastel, cahaya pagi.');
    const sceneA = newScene(project.id, {
      title: 'Scene Pembuka',
      concept: 'Lima penari berlatih di aula kantor.',
      styleOverride: 'GAYA-SCENE-PEMBUKA: film noir hitam putih.',
    });
    const sceneB = newScene(project.id, { title: 'Scene Reff', concept: 'Gerakan senam bersama di halaman.' });
    const rani = await store.createAsset(project.id, { kind: 'character', name: 'Rani', description: 'Penari utama berkerudung biru.' });
    await store.createAsset(project.id, { kind: 'character', name: 'Rani', description: 'Penari kedua berkemeja merah.' });
    await store.createAsset(project.id, { kind: 'prop', name: 'Kotak Hadiah', description: 'Kotak kado kuning.' });
    const parent = newPanel(project.id, sceneA.id, 'Pembuka empat shot', `@{${rani.id}} membuka pintu aula.`);
    const subs = [1, 2, 3, 4].map((n) => newPanel(project.id, sceneA.id, `Shot ${n}`, `Shot ${n}: penari bergerak.`, parent.id));
    subs.forEach((sub, index) => addImage(project.id, sub.id, index + 1, `bug bash sub ${index + 1}`));
    const single = newPanel(project.id, sceneA.id, 'Panel bergambar', 'Close-up wajah penari.');
    for (const n of [5, 6]) addImage(project.id, single.id, n, `bug bash versi ${n}`);
    newPanel(project.id, sceneB.id, 'Reff satu', 'Semua penari melompat.');
  };
  await richProject(SEED.bugbash);

  // Satu salinan per charter bug bash, supaya explorer yang berjalan bersamaan tidak melaporkan ubahan explorer lain.
  if (process.env.NITEMOVIE_E2E_BUGBASH === '1') {
    for (const slug of BUGBASH_CHARTERS) await richProject(`BB ${slug}`);
    // Input ekstrem: judul 120 karakter tanpa spasi, emoji, Prompt visual 3500 karakter, induk dengan 9 sub bergambar.
    const project = newProject(`BB ekstrem 🎬 ${'Panjang'.repeat(14)}`.slice(0, 120));
    const scene = newScene(project.id, { title: `Scene ${'X'.repeat(110)}`, styleOverride: 'Gaya khusus ekstrem.' });
    const parent = newPanel(project.id, scene.id, `Induk${'Tanpaspasi'.repeat(11)}`.slice(0, 120), 'P'.repeat(3500));
    for (let n = 1; n <= 9; n += 1) {
      const sub = newPanel(project.id, scene.id, `Sub ${n} 💃🏽 ${'ü'.repeat(20)}`, `Shot ${n}.`, parent.id);
      addImage(project.id, sub.id, n, `ekstrem sub ${n}`);
    }
  }

  await store.flushWrites();
  return { projects: store.listProjects().length, images: imageCount };
}

/** RGB dari stripedPicture menjadi RGBA untuk penyandi JPEG. */
function rgba({ width, height, data }) {
  const out = Buffer.alloc(width * height * 4, 255);
  for (let at = 0; at < width * height; at += 1) data.copy(out, at * 4, at * 3, at * 3 + 3);
  return out;
}

/**
 * Data putaran 5 (installer 28 Nov 2026 22:29): hapus versi di sebelah Tandai, varian lembar, bar sinema. Semua lewat
 * fungsi store aplikasi. Paket lama (sebelum fitur ini) tidak punya startVariants, nextVariant, dan writePanelImage;
 * untuk paket itu rekamannya ditulis dengan bentuk yang sama, supaya server pembanding tetap menyala dan tes fitur baru
 * gagal di layarnya, bukan di seed.
 */
async function seedRound5({ store, imagesDir, addImage, newProject, newScene, newPanel }) {
  const current = typeof store.startVariants === 'function' && typeof store.nextVariant === 'function' && typeof store.writePanelImage === 'function';

  {
    const project = newProject(SEED.hapusVersi);
    const scene = newScene(project.id, { title: 'Scene Hapus' });
    const threeVersions = (title) => {
      const panel = newPanel(project.id, scene.id, title, `Penari di panggung: ${title}.`);
      return { panel, ids: [1, 2, 3].map((n) => addImage(project.id, panel.id, n, `${title} versi ${n}`)) };
    };
    // Versi 2 aktif (bukan versi terakhir), supaya dialog menyebut versi yang tampil dan sesudah dihapus terlihat aturan
    // deleteImage: versi terakhir yang tersisa jadi aktif.
    for (const title of ['Panel hapus', 'Panel sibuk']) {
      const { panel, ids } = threeVersions(title);
      store.updatePanel(project.id, panel.id, { activeImageId: ids[1] });
    }
    threeVersions('Panel batal');
    // Hasil Tandai yang menunggu keputusan: versi 2 ber-mark.decision null dan tidak aktif, seperti mark-result.mjs.
    const tandai = newPanel(project.id, scene.id, 'Panel tandai menunggu', 'Close-up penari.');
    const from = addImage(project.id, tandai.id, 4, 'tandai asal');
    addImage(project.id, tandai.id, 5, 'tandai hasil', {
      activate: false,
      extra: {
        taskType: 'mark',
        mark: {
          fromImageId: from,
          decision: null,
          decidedAt: null,
          marks: [
            {
              id: store.newId('mk'),
              box: { x: 112, y: 42, side: 96 },
              crop: { x: 70, y: 0, side: 180 },
              scope: 'face',
              instruction: 'Rapikan wajah penari.',
              references: [],
              cropFile: 'seed-tanpa-potongan.png',
              resultFile: 'seed-tanpa-hasil.png',
            },
          ],
        },
      },
    });
  }

  // Induk bercentang lembar dengan empat sub dan satu lembar 2 x 2 yang sudah dipotong ke sub-nya (cropSheetImage).
  const sheetParent = async (projectId, sceneId, slug, colorStart) => {
    const title = `Induk ${slug}`;
    const parent = newPanel(projectId, sceneId, title, 'Empat shot penari.');
    store.updatePanel(projectId, parent.id, { storyboardSheet: true });
    const subs = [1, 2, 3, 4].map((n) => newPanel(projectId, sceneId, `Frame ${slug} ${n}`, `Shot ${n} penari.`, parent.id));
    const storyboard = { panelIds: subs.map((sub) => sub.id), frames: 4, columns: 2, rows: 2, subs: true };
    const sheet = addImage(projectId, parent.id, 1, `${title} lembar`, { picture: sheetPicture(2, 2, colorStart), extra: { storyboard } });
    const cropped = await store.cropSheetImage(projectId, parent.id, sheet);
    if (cropped.length !== subs.length) throw new Error(`Seed ${title}: lembar terpotong ke ${cropped.length} dari ${subs.length} sub.`);
  };
  {
    const project = newProject(SEED.hapusLembar);
    const scene = newScene(project.id, { title: 'Scene Hapus Lembar' });
    await sheetParent(project.id, scene.id, 'dialog', 0);
    await sheetParent(project.id, scene.id, 'hapus', 4);
  }

  // Kelompok varian seperti hasil antrean generate.mjs: startVariants, tiap varian addPanelImage tanpa activate lalu
  // nextVariant; varian yang gagal di Topview (stage generate) hanya dicatat lewat nextVariant dengan galatnya.
  const variantProject = (title, { total = 3, failed = [2] } = {}) => {
    const project = newProject(title);
    const scene = newScene(project.id, { title: 'Scene Varian' });
    const parent = newPanel(project.id, scene.id, 'Induk varian', 'Empat shot penari di aula.');
    store.updatePanel(project.id, parent.id, { storyboardSheet: true });
    const subs = VARIANT_SUBS.map((name, index) => newPanel(project.id, scene.id, name, `Shot ${index + 1} penari.`, parent.id));
    addImage(project.id, subs[3].id, 7, `${title} gambar buatan sub`);
    const storyboard = { panelIds: subs.map((sub) => sub.id), frames: subs.length, columns: 2, rows: 2, subs: true };
    const variantImage = (variant) =>
      addImage(project.id, parent.id, 1, `${title} varian ${variant.index}`, {
        picture: sheetPicture(2, 2, variant.index * 2),
        activate: false,
        extra: { storyboard, variantOf: { ...variant } },
      });
    if (!current) {
      const batchId = 'vb_seed0000uji';
      const done = [];
      for (let index = 1; index <= total; index += 1) {
        if (failed.includes(index)) continue;
        variantImage({ batchId, index, total });
        done.push(index);
      }
      store.findPanel(project.id, parent.id).panel.variants = { batchId, total, done, failed: failed.map((index) => ({ index, error: VARIANT_ERROR })) };
      store.updatePanel(project.id, parent.id, {});
      return;
    }
    const base = {
      engine: 'topview',
      status: 'queued',
      queuedAt: '2026-11-28T14:00:00.000Z',
      model: 'seed-uji',
      modelName: 'Seed uji',
      taskType: 'text_to_image',
      parameters: { aspectRatio: '16:9' },
      prompt: `Lembar sintetis ${title}`,
      storyboard,
    };
    let job = store.startVariants(parent.id, base, total).job;
    while (job) {
      if (failed.includes(job.variant.index)) job = store.nextVariant(parent.id, job, VARIANT_ERROR);
      else {
        variantImage(job.variant);
        job = store.nextVariant(parent.id, job);
      }
    }
  };
  variantProject(SEED.varianTampil);
  variantProject(SEED.varianPakai);
  variantProject(SEED.varianHapus);
  variantProject(SEED.barVarian, { total: 2, failed: [] });

  // JPEG dari Topview: writePanelImage menyimpannya apa adanya dengan cinemaBars.skipped (kontrak-bar-sinema.md bagian 7).
  {
    const project = newProject(SEED.barJpeg);
    const scene = newScene(project.id, { title: 'Scene JPEG' });
    const panel = newPanel(project.id, scene.id, 'Panel JPEG', 'Penari di bawah lampu.');
    const { Transformer } = await import('@napi-rs/image');
    const picture = stripedPicture(320, 180, COLORS[2], 3);
    const bytes = Transformer.fromRgbaPixels(rgba(picture), picture.width, picture.height).jpegSync(85);
    const id = store.newId('img');
    let saved;
    if (current) {
      saved = await store.writePanelImage(project.id, { id, extension: 'jpg', bytes, frameRatio: '16:9', label: 'Scene JPEG / Panel JPEG' });
    } else {
      fs.mkdirSync(imagesDir(project.id), { recursive: true });
      fs.writeFileSync(path.join(imagesDir(project.id), `${id}.jpg`), bytes);
      saved = { file: `${id}.jpg`, bytes: bytes.length, cinemaBars: { ratio: '2.39:1', skipped: 'Berkas JPG tidak bisa diolah di server (hanya PNG).' } };
    }
    store.addPanelImage(panel.id, {
      id,
      ...saved,
      model: 'seed-uji',
      modelName: 'Seed uji',
      taskType: 'text_to_image',
      parameters: { aspectRatio: '16:9' },
      prompt: 'Gambar sintetis JPEG',
      assetIds: [],
      outfitIds: {},
      referenceNodeIds: [],
      canvasId: null,
      nodeId: null,
      taskId: null,
      createdAt: '2026-11-28T14:30:00.000Z',
      cost: { quota: 'none', estimate: null, actual: null },
    });
  }
}

/**
 * Data putaran 7 (perubahan Tia 29 Nov 2026: varian berarahan variasi, potongan lembar berasio frame).
 * - Uji Varian Arahan: kelompok 3 varian lewat startVariants dan nextVariant aplikasi, dan tiap gambar menyimpan prompt
 *   job-nya seperti addPanelImage di generate.mjs. Jadi prompt per varian di data ini hasil kode yang diuji, bukan seed.
 * - Uji Varian Lama: kelompok yang dibuat sebelum arahan variasi (variantOf tanpa `directed`), seperti data Ay yang
 *   sudah ada sebelum update. Ditulis langsung dengan bentuk rekaman lama.
 * - Uji Potong Rasio: lembar 2 x 2 bersel 300 x 200 (3:2, sel yang diisi penuh oleh Codex) yang belum dipotong, di
 *   proyek 16:9.
 */
function seedRound7({ store, addImage, newProject, newScene, newPanel }) {
  const variantParent = (title) => {
    const project = newProject(title);
    const scene = newScene(project.id, { title: 'Scene Varian' });
    const parent = newPanel(project.id, scene.id, 'Induk varian', 'Empat shot penari di aula.');
    store.updatePanel(project.id, parent.id, { storyboardSheet: true });
    const subs = VARIANT_SUBS.map((name, index) => newPanel(project.id, scene.id, name, `Shot ${index + 1} penari.`, parent.id));
    const storyboard = { panelIds: subs.map((sub) => sub.id), frames: subs.length, columns: 2, rows: 2, subs: true };
    return { project, parent, storyboard };
  };

  {
    const { project, parent, storyboard } = variantParent(SEED.varianArahan);
    const base = {
      engine: 'topview',
      status: 'queued',
      queuedAt: '2026-11-29T03:00:00.000Z',
      model: 'seed-uji',
      modelName: 'Seed uji',
      taskType: 'text_to_image',
      parameters: { aspectRatio: '16:9' },
      prompt: VARIANT_BASE_PROMPT,
      storyboard,
    };
    let job = store.startVariants(parent.id, base, 3).job;
    while (job) {
      addImage(project.id, parent.id, 1, `${SEED.varianArahan} varian ${job.variant.index}`, {
        picture: sheetPicture(2, 2, job.variant.index * 2),
        activate: false,
        extra: { storyboard, variantOf: { ...job.variant }, prompt: job.prompt },
      });
      job = store.nextVariant(parent.id, job);
    }
  }

  {
    const { project, parent, storyboard } = variantParent(SEED.varianLama);
    const batchId = 'vb_seed0000lama';
    for (const index of [1, 2]) {
      addImage(project.id, parent.id, 1, `${SEED.varianLama} varian ${index}`, {
        picture: sheetPicture(2, 2, index * 2),
        activate: false,
        extra: { storyboard, variantOf: { batchId, index, total: 2 } },
      });
    }
    store.findPanel(project.id, parent.id).panel.variants = { batchId, total: 2, done: [1, 2], failed: [] };
    store.updatePanel(project.id, parent.id, {});
  }

  {
    const project = newProject(SEED.potongRasio);
    const scene = newScene(project.id, { title: 'Scene Potong Rasio' });
    const parent = newPanel(project.id, scene.id, 'Induk potong rasio', 'Empat shot penari.');
    store.updatePanel(project.id, parent.id, { storyboardSheet: true });
    const subs = [1, 2, 3, 4].map((n) => newPanel(project.id, scene.id, `Frame rasio ${n}`, `Shot ${n} penari.`, parent.id));
    const storyboard = { panelIds: subs.map((sub) => sub.id), frames: 4, columns: 2, rows: 2, subs: true };
    addImage(project.id, parent.id, 1, `${SEED.potongRasio} lembar`, {
      picture: sheetPicture(2, 2, 0, { cellW: 300, cellH: 200 }),
      extra: { storyboard },
    });
  }
}

/**
 * Data putaran 8 (fitur Tia 29 Nov 2026: pilih frame per sub dari varian, kontrak-sub-adegan.md 13.6). Kelompok varian
 * lewat startVariants dan nextVariant aplikasi, satu proyek per skenario yang mengubah data. Belum ada sub yang punya
 * potongan varian; sub 01.4 punya gambar buatannya sendiri. Warna frame tiap varian beda (pickFrameColor), jadi
 * potongan yang jadi gambar aktif bisa dicek pikselnya.
 * - Uji Pilih Frame Tandai: gambar aktif 01.2 hasil Tandai yang sudah dipakai (mark.decision "used").
 * - Uji Pilih Frame Satu Varian: 2 varian, varian 2 gagal, jadi hanya 1 selesai.
 * - Uji Pilih Frame Varian Gagal: 3 varian, varian 2 gagal, berkas varian 3 JPEG (bukan PNG, tidak bisa dipotong).
 */
async function seedRound8({ store, imagesDir, addImage, newProject, newScene, newPanel }) {
  const pickProject = async (title, { total = 4, failed = [], jpeg = [], tandai = false } = {}) => {
    const project = newProject(title);
    const scene = newScene(project.id, { title: 'Scene Pilih Frame' });
    const parent = newPanel(project.id, scene.id, 'Induk pilih frame', 'Empat shot penari di aula.');
    store.updatePanel(project.id, parent.id, { storyboardSheet: true });
    const subs = PICK_SUBS.map((name, index) => newPanel(project.id, scene.id, name, `Shot ${index + 1} penari.`, parent.id));
    addImage(project.id, subs[3].id, 8, `${title} gambar buatan sub`);
    if (tandai) {
      const from = addImage(project.id, subs[1].id, 5, `${title} sub 2 asal`);
      addImage(project.id, subs[1].id, 6, `${title} sub 2 hasil Tandai`, {
        extra: {
          taskType: 'mark',
          mark: {
            fromImageId: from,
            decision: 'used',
            decidedAt: '2026-11-29T02:00:00.000Z',
            marks: [
              {
                id: store.newId('mk'),
                box: { x: 112, y: 42, side: 96 },
                crop: { x: 70, y: 0, side: 180 },
                scope: 'face',
                instruction: 'Rapikan wajah penari.',
                references: [],
                cropFile: 'seed-tanpa-potongan.png',
                resultFile: 'seed-tanpa-hasil.png',
              },
            ],
          },
        },
      });
    }
    const storyboard = { panelIds: subs.map((sub) => sub.id), frames: subs.length, columns: 2, rows: 2, subs: true };
    const base = {
      engine: 'topview',
      status: 'queued',
      queuedAt: '2026-11-29T04:00:00.000Z',
      model: 'seed-uji',
      modelName: 'Seed uji',
      taskType: 'text_to_image',
      parameters: { aspectRatio: '16:9' },
      prompt: `Lembar sintetis ${title}`,
      storyboard,
    };
    let job = store.startVariants(parent.id, base, total).job;
    while (job) {
      const { index } = job.variant;
      if (failed.includes(index)) {
        job = store.nextVariant(parent.id, job, VARIANT_ERROR);
        continue;
      }
      const id = addImage(project.id, parent.id, 1, `${title} varian ${index}`, {
        picture: sheetPicture(2, 2, index * 2),
        activate: false,
        extra: { storyboard, variantOf: { ...job.variant }, prompt: job.prompt },
      });
      if (jpeg.includes(index)) {
        // Seperti berkas JPEG dari Topview: nama .jpg, isi JPEG. Rekaman gambar ikut menunjuk berkas itu.
        const { Transformer } = await import('@napi-rs/image');
        const picture = sheetPicture(2, 2, index * 2);
        const bytes = Transformer.fromRgbaPixels(rgba(picture), picture.width, picture.height).jpegSync(85);
        const image = store.findPanel(project.id, parent.id).panel.images.find((item) => item.id === id);
        fs.writeFileSync(path.join(imagesDir(project.id), `${id}.jpg`), bytes);
        fs.renameSync(path.join(imagesDir(project.id), image.file), path.join(imagesDir(project.id), `${id}.seed-png-lama`));
        Object.assign(image, { file: `${id}.jpg`, bytes: bytes.length });
        store.updatePanel(project.id, parent.id, {});
      }
      job = store.nextVariant(parent.id, job);
    }
  };
  for (const title of [SEED.pilihCampur, SEED.pilihUlang, SEED.pilihPerbarui, SEED.pilihPakai, SEED.pilihKeyboard, SEED.pilihTampil, SEED.pilihHapusSub]) {
    await pickProject(title);
  }
  await pickProject(SEED.pilihTandai, { tandai: true });
  await pickProject(SEED.pilihSatu, { total: 2, failed: [2] });
  await pickProject(SEED.pilihGagal, { total: 3, failed: [2], jpeg: [3] });
}

/**
 * Data putaran 9 (fitur Tia 29 Nov 2026: panah varian di dialog Gambar, kontrak-sub-adegan.md 13.4). Induk lembar
 * "Induk panah" berisi, urut ditambahkan: satu lembar biasa (bukan varian, gambar aktif), kelompok lama B tanpa
 * `directed` (2 varian, ditulis dengan bentuk rekaman lama), lalu kelompok A berarahan 4 varian lewat startVariants dan
 * nextVariant aplikasi dengan varian 2 gagal. Penampil menampilkan kelompok terbaru (A) lebih dulu. Panel "Panel biasa
 * panah" punya dua gambar biasa, versi 2 aktif. Warna lembar varian A beda per varian (sheetPicture(2, 2, index * 2)).
 * - Uji Panah Varian: hanya dibaca tes (navigasi, fokus, lebar layar).
 * - Uji Panah Varian Hapus, Uji Panah Varian Aktif: diubah tes Hapus dan Jadikan gambar aktif.
 * - Uji Panah Fokus Aktif: repro fokus sesudah "Jadikan gambar aktif" (bugbash).
 * - Uji Kunci Wajah Varian: kelompok 3 varian lewat startVariants dan nextVariant dengan prompt dasar yang diakhiri
 *   paragraf kunci wajah aplikasi (FACE_LOCK_TEXT dari server/plan.mjs yang diuji), seperti prompt lembar yang membawa
 *   Karakter beracuan. Yang diuji: arahan varian 2 dan 3 ditaruh di depan dan paragraf itu tetap utuh di akhir.
 */
async function seedRound9({ store, addImage, newProject, newScene, newPanel, plan }) {
  const arrowProject = (title) => {
    const project = newProject(title);
    const scene = newScene(project.id, { title: 'Scene Panah' });
    const parent = newPanel(project.id, scene.id, 'Induk panah', 'Empat shot penari di aula.');
    store.updatePanel(project.id, parent.id, { storyboardSheet: true });
    const subs = [1, 2, 3, 4].map((n) => newPanel(project.id, scene.id, `Panah sub ${n}`, `Shot ${n} penari.`, parent.id));
    const storyboard = { panelIds: subs.map((sub) => sub.id), frames: subs.length, columns: 2, rows: 2, subs: true };
    addImage(project.id, parent.id, 1, `${title} lembar biasa`, { picture: sheetPicture(2, 2, 1), extra: { storyboard } });
    const oldBatch = 'vb_seed0000panahB';
    for (const index of [1, 2]) {
      addImage(project.id, parent.id, 1, `${title} kelompok B varian ${index}`, {
        picture: sheetPicture(2, 2, 5 + index),
        activate: false,
        extra: { storyboard, variantOf: { batchId: oldBatch, index, total: 2 } },
      });
    }
    const base = {
      engine: 'topview',
      status: 'queued',
      queuedAt: '2026-11-29T05:00:00.000Z',
      model: 'seed-uji',
      modelName: 'Seed uji',
      taskType: 'text_to_image',
      parameters: { aspectRatio: '16:9' },
      prompt: ARROW_BASE_PROMPT,
      storyboard,
    };
    let job = store.startVariants(parent.id, base, 4).job;
    while (job) {
      if (job.variant.index === 2) job = store.nextVariant(parent.id, job, VARIANT_ERROR);
      else {
        addImage(project.id, parent.id, 1, `${title} kelompok A varian ${job.variant.index}`, {
          picture: sheetPicture(2, 2, job.variant.index * 2),
          activate: false,
          extra: { storyboard, variantOf: { ...job.variant }, prompt: job.prompt },
        });
        job = store.nextVariant(parent.id, job);
      }
    }
    const plain = newPanel(project.id, scene.id, 'Panel biasa panah', 'Penari di panggung, sudut lebar.');
    for (const n of [1, 2]) addImage(project.id, plain.id, n, `${title} biasa ${n}`);
  };
  for (const title of [SEED.panahLihat, SEED.panahHapus, SEED.panahAktif, SEED.panahFokusAktif]) arrowProject(title);

  // Paket lama tanpa fitur kunci wajah: proyeknya tetap dibuat (tanpa paragraf), supaya tes gagal di assertion-nya.
  {
    const project = newProject(SEED.kunciVarian);
    const scene = newScene(project.id, { title: 'Scene Kunci Varian' });
    const parent = newPanel(project.id, scene.id, 'Induk kunci varian', 'Empat shot penari.');
    store.updatePanel(project.id, parent.id, { storyboardSheet: true });
    const subs = [1, 2, 3, 4].map((n) => newPanel(project.id, scene.id, `Kunci sub ${n}`, `Shot ${n} penari.`, parent.id));
    const storyboard = { panelIds: subs.map((sub) => sub.id), frames: 4, columns: 2, rows: 2, subs: true };
    const prompt = [KEY_VARIANT_BASE_PROMPT, plan.FACE_LOCK_TEXT].filter(Boolean).join('\n\n');
    const base = { engine: 'topview', status: 'queued', queuedAt: '2026-11-29T06:00:00.000Z', model: 'seed-uji', modelName: 'Seed uji', taskType: 'text_to_image', parameters: { aspectRatio: '16:9' }, prompt, storyboard };
    let job = store.startVariants(parent.id, base, 3).job;
    while (job) {
      addImage(project.id, parent.id, 1, `${SEED.kunciVarian} varian ${job.variant.index}`, {
        picture: sheetPicture(2, 2, job.variant.index * 2),
        activate: false,
        extra: { storyboard, variantOf: { ...job.variant }, prompt: job.prompt },
      });
      job = store.nextVariant(parent.id, job);
    }
  }
}

/** Kanvas dan prompt proyek Uji Klip Tag Wajah, dipakai tes e2e klip-tag-wajah. */
export const KLIP_WAJAH = {
  canvasId: 'canvas_uji_ktw',
  heroPrompt: (vinka, afris) => `@{${vinka}} raises her fist next to @{${afris}} in the hall.`,
  motion: (vinka) => `@{${vinka}} turns her head quickly.`,
  style: 'GAYA-KTW: warna datar, garis tegas.',
};

/**
 * Proyek klip video dengan Karakter yang kartunya `ready` di canvas uji (kontrak-video.md butir 10): Vinka (2 detail
 * wajah) dan Afris (1 detail wajah), panel "Pose Hero" bergambar di canvas itu, panel "Aula kosong" tanpa Karakter, dan
 * tiga klip: 01 gambar ke video, 02 edit dengan acuan, 03 teks ke video. Tidak ada Topview: node dan shortCode sintetis.
 */
async function seedKlipWajah({ store, addImage, newProject, newScene, newPanel, encodePng }) {
  const { canvasId } = KLIP_WAJAH;
  const project = newProject(SEED.klipWajah, KLIP_WAJAH.style);
  store.updateSettings(project.id, { canvasId, canvasName: 'Canvas uji klip' });
  const png = (n) => encodePng(stripedPicture(64, 64, COLORS[n % COLORS.length], n));
  const character = async (name, code, faces, shade) => {
    const asset = await store.createAsset(project.id, { kind: 'character', name, description: `${name} short black hair.` });
    const withImage = await store.addAssetUpload(project.id, asset.id, png(shade), `${name}.png`);
    let current = withImage;
    for (let n = 0; n < faces; n += 1) current = await store.addFaceUpload(project.id, asset.id, png(shade + n + 1), `${name}-wajah-${n + 1}.png`);
    store.setAssetTopview(project.id, asset.id, canvasId, {
      nodeId: `node_card_${code}`,
      shortCode: code,
      consistencyStatus: 'projected',
      primaryImageId: current.activeImageId,
      faceNodes: Object.fromEntries(current.faceImages.map((face, index) => [face.id, `node_face_${code}_${index + 1}`])),
    });
    return asset.id;
  };
  const vinka = await character('Vinka', 'chr_vinka', 2, 1);
  const afris = await character('Afris', 'chr_afris', 1, 4);
  const scene = newScene(project.id, { title: 'Scene Klip Wajah' });
  const hero = newPanel(project.id, scene.id, 'Pose Hero', KLIP_WAJAH.heroPrompt(vinka, afris));
  store.updatePanel(project.id, hero.id, { assetIds: [vinka, afris] });
  const heroImage = addImage(project.id, hero.id, 1, 'klip wajah hero', { extra: { canvasId, nodeId: 'node_gen_ktw_hero' } });
  const empty = newPanel(project.id, scene.id, 'Aula kosong', 'Empty hall at dawn.');
  addImage(project.id, empty.id, 2, 'klip wajah aula', { extra: { canvasId, nodeId: 'node_gen_ktw_aula' } });
  const startFrame = { panelId: hero.id, imageId: heroImage };
  for (const [title, mode] of [['Klip gambar', 'image_to_video'], ['Klip edit', 'video_edit'], ['Klip teks', 'text_to_video']]) {
    const clip = store.addClip(project.id, scene.id, { mode });
    store.updateClip(project.id, clip.id, {
      title,
      prompt: KLIP_WAJAH.motion(vinka),
      params: { duration: 4, resolution: 480 },
      ...(mode === 'text_to_video' ? { startFrame: null } : { startFrame }),
    });
  }
}

/**
 * Tandai coretan (kontrak-tandai.md bagian 14): satu panel bergambar 640 x 360 (cukup besar untuk tanda: sisi 120 sampai
 * 180 px) dan Karakter Rani bergambar utama dan detail wajah. Tes hanya menggambar dan meminta pratinjau; tidak ada
 * kiriman, jadi satu proyek cukup untuk semua tes coretan.
 */
async function seedTandaiCoretan({ store, addImage, newProject, newScene, newPanel, encodePng }) {
  const project = newProject(SEED.tandaiCoretan);
  const rani = await store.createAsset(project.id, { kind: 'character', name: 'Rani', description: 'Penari utama berkerudung biru.' });
  await store.addAssetUpload(project.id, rani.id, encodePng(stripedPicture(64, 64, COLORS[1], 1)), 'Rani.png');
  await store.addFaceUpload(project.id, rani.id, encodePng(stripedPicture(64, 64, COLORS[2], 2)), 'Rani-wajah.png');
  const scene = newScene(project.id, { title: 'Scene Coretan' });
  const panel = newPanel(project.id, scene.id, 'Panel coretan', 'Close-up wajah Rani.');
  addImage(project.id, panel.id, 3, 'tandai coretan', { picture: stripedPicture(640, 360, COLORS[3], 3) });
}
