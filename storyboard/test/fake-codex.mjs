#!/usr/bin/env node
// Tiruan perintah `codex` untuk tes. Tidak pernah menghubungi Codex asli dan tidak memakai jatah Ay.
//   FAKE_CODEX_MODE   success (bawaan): PNG ditulis ke path yang diminta prompt
//                     home: PNG hanya di $CODEX_HOME/generated_images/<thread_id>/ (cadangan pencarian)
//                     slow: tunggu FAKE_CODEX_DELAY_MS (bawaan 5000) lalu seperti success
//                     usage-limit, no-image, unauthorized
//   FAKE_CODEX_RESULT berkas yang isinya dijadikan hasil (bawaan PNG 1 x 1); tes Tandai butuh hasil berukuran nyata
//   FAKE_CODEX_AUTH   "logged-out": `login status` menjawab belum login
//   FAKE_CODEX_LOG    berkas tempat mencatat { argv, images, sizes, stdin, cwd, pid } per panggilan exec
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const argv = process.argv.slice(2);
const env = process.env;
const PNG = env.FAKE_CODEX_RESULT
  ? fs.readFileSync(env.FAKE_CODEX_RESULT)
  : Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
// Lebar dan tinggi lampiran PNG dari kepala berkasnya; null untuk berkas lain.
const pngSize = (file) => {
  const bytes = fs.readFileSync(file);
  return bytes.length > 24 && bytes.readUInt32BE(0) === 0x89504e47 ? [bytes.readUInt32BE(16), bytes.readUInt32BE(20)] : null;
};

if (argv[0] === 'login' && argv[1] === 'status') {
  if (env.FAKE_CODEX_AUTH === 'logged-out') {
    process.stderr.write('Not logged in\n');
    process.exit(1);
  }
  process.stdout.write('Logged in using ChatGPT\n');
  process.exit(0);
}
if (argv[0] !== 'exec') {
  process.stderr.write('fake-codex: hanya exec dan login status\n');
  process.exit(2);
}

const value = (flag) => {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : null;
};
const images = argv.flatMap((arg, index) => (arg === '--image' ? [argv[index + 1]] : []));
const stdin = fs.readFileSync(0, 'utf8');
const threadId = `0199aaaa-bbbb-7ccc-8ddd-${String(process.pid).padStart(12, '0')}`;
if (env.FAKE_CODEX_LOG) {
  fs.appendFileSync(env.FAKE_CODEX_LOG, `${JSON.stringify({ argv, images, sizes: images.map(pngSize), stdin, cwd: process.cwd(), pid: process.pid })}\n`);
}
const event = (item) => process.stdout.write(`${JSON.stringify(item)}\n`);
const lastMessage = (text) => fs.writeFileSync(value('--output-last-message'), text);
const mode = env.FAKE_CODEX_MODE || 'success';
// home-nothread: seperti home, tapi thread_id tidak muncul di --json (cadangan terakhir pencarian hasil).
if (mode !== 'home-nothread') event({ type: 'thread.started', thread_id: threadId });
event({ type: 'turn.started' });

if (mode === 'usage-limit') {
  event({ type: 'error', message: "You've hit your usage limit. Upgrade to Pro or try again at 9:41 PM." });
  event({ type: 'turn.failed', error: { message: "You've hit your usage limit. Upgrade to Pro or try again at 9:41 PM." } });
  process.exit(1);
}
if (mode === 'unauthorized') {
  process.stderr.write('ERROR: unexpected status 401 Unauthorized: Your session has expired. Please run codex login.\n');
  process.exit(1);
}
if (mode === 'no-image') {
  lastMessage('Tool image_gen tidak tersedia di sesi ini, jadi tidak ada gambar yang dibuat.');
  event({ type: 'turn.completed', usage: {} });
  process.exit(0);
}
if (mode === 'slow') await new Promise((resolve) => setTimeout(resolve, Number(env.FAKE_CODEX_DELAY_MS || 5000)));
if (mode === 'home' || mode === 'home-nothread') {
  // Tidak pernah menulis ke ~/.codex milik Ay: mode ini wajib CODEX_HOME sementara.
  if (!env.CODEX_HOME || env.CODEX_HOME.startsWith(path.join(os.homedir(), '.codex'))) process.exit(3);
  const dir = path.join(env.CODEX_HOME, 'generated_images', threadId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `exec-${process.pid}.png`), PNG);
  lastMessage(`Gambar tersimpan di ${dir}`);
} else {
  const target = /at exactly this path: (.+)$/m.exec(stdin)?.[1].trim();
  fs.writeFileSync(target, PNG);
  lastMessage(target);
}
event({ type: 'turn.completed', usage: {} });
process.exit(0);
