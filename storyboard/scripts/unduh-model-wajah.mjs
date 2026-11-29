// Mengunduh bobot model cek kemiripan wajah (YuNet dan SFace, OpenCV Zoo) ke storyboard/models, sekali, dan selalu
// mencocokkan sha256-nya dengan server/face-models.mjs. Berkasnya tidak ikut git (39 MB).
// `npm run model:wajah` untuk `npm start` dan tes integrasi; scripts/siapkan-tauri.mjs memanggilnya untuk paket.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FACE_MODELS } from '../server/face-models.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Folder berisi kedua model yang sha256-nya cocok. Yang sudah ada tidak diunduh lagi. */
export async function fetchFaceModels(dir = path.join(root, 'models')) {
  mkdirSync(dir, { recursive: true });
  for (const { file, url, sha256 } of Object.values(FACE_MODELS)) {
    const target = path.join(dir, file);
    if (!existsSync(target)) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Unduh ${url} gagal: HTTP ${res.status}`);
      const tmp = `${target}.unduh`;
      writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
      renameSync(tmp, target);
    }
    const actual = createHash('sha256').update(readFileSync(target)).digest('hex');
    if (actual !== sha256) throw new Error(`sha256 ${file} tidak cocok: ${actual}, seharusnya ${sha256}. Hapus ${target} lalu ulangi.`);
  }
  return dir;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(`Model wajah siap di ${await fetchFaceModels()} (sha256 cocok)`);
}
