// Lokasi `claude` dan `codex` di Windows (resolveBin, resolveCodexBin dengan platform 'win32'): hanya .exe yang dipilih,
// karena spawn tanpa shell tidak bisa menjalankan skrip tanpa ekstensi atau shim .cmd/.ps1. Folder temp palsu dengan
// berkas dummy; tidak ada proses yang dijalankan, jadi tes ini jalan di semua sistem.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let root;
let resolveBin;
let resolveCodexBin;
const saved = {};
const KEYS = ['STORYBOARD_CLAUDE_BIN', 'STORYBOARD_CODEX_BIN', 'PATH', 'HOME', 'USERPROFILE', 'STORYBOARD_DATA_DIR'];

const touch = (...parts) => {
  const file = path.join(root, ...parts);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Mode 755: isExecutable memeriksa X_OK, yang di Linux dan macOS butuh bit eksekusi (di Windows selalu lolos).
  fs.writeFileSync(file, parts.at(-1).endsWith('.exe') ? 'MZ' : '#!/bin/sh\n', { mode: 0o755 });
  return file;
};
const dir = (name) => {
  const made = path.join(root, name);
  fs.mkdirSync(made, { recursive: true });
  return made;
};

before(async () => {
  for (const key of KEYS) saved[key] = process.env[key];
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-lokasi-cli-'));
  process.env.STORYBOARD_DATA_DIR = path.join(root, 'data');
  process.env.HOME = dir('home');
  process.env.USERPROFILE = process.env.HOME;
  delete process.env.STORYBOARD_CLAUDE_BIN;
  delete process.env.STORYBOARD_CODEX_BIN;
  ({ resolveBin } = await import('../server/claude-runner.mjs'));
  ({ resolveCodexBin } = await import('../server/codex-runner.mjs'));
});

after(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  fs.rmSync(root, { recursive: true, force: true });
});

test('claude: shim npm (claude sh, .cmd, .ps1) menunjuk claude.exe di node_modules, tidak pernah skrip atau .cmd', () => {
  const npm = dir('npm');
  touch('npm', 'claude');
  touch('npm', 'claude.cmd');
  touch('npm', 'claude.ps1');
  process.env.PATH = [dir('kosong'), npm].join(';');
  assert.equal(resolveBin('win32'), null, 'tanpa biner asli: tidak memilih claude atau claude.cmd');
  const exe = touch('npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  assert.equal(resolveBin('win32'), exe);
});

test('claude: claude.exe langsung di PATH menang atas shim npm; ~/.local/bin/claude.exe paling akhir', () => {
  const local = touch('home', '.local', 'bin', 'claude.exe');
  process.env.PATH = dir('kosong');
  assert.equal(resolveBin('win32'), local);
  process.env.PATH = [path.join(root, 'npm'), dir('langsung')].join(';');
  const direct = touch('langsung', 'claude.exe');
  assert.equal(resolveBin('win32'), direct);
  fs.rmSync(direct);
  fs.rmSync(local);
});

test('claude: STORYBOARD_CLAUDE_BIN tetap pertama; isian salah tidak jatuh ke PATH', () => {
  process.env.PATH = path.join(root, 'npm');
  const chosen = touch('pilihan', 'claude-lain.exe');
  process.env.STORYBOARD_CLAUDE_BIN = chosen;
  assert.equal(resolveBin('win32'), chosen);
  process.env.STORYBOARD_CLAUDE_BIN = path.join(root, 'tidak-ada.exe');
  assert.equal(resolveBin('win32'), null);
  delete process.env.STORYBOARD_CLAUDE_BIN;
});

test('codex: shim npm menunjuk codex.exe paket platform (bersarang atau diangkat), tidak pernah codex sh atau .cmd', () => {
  const npm = dir('npm-codex');
  touch('npm-codex', 'codex');
  touch('npm-codex', 'codex.cmd');
  touch('npm-codex', 'codex.ps1');
  process.env.PATH = npm;
  assert.equal(resolveCodexBin('win32'), null);
  const hoisted = touch('npm-codex', 'node_modules', '@openai', 'codex-win32-x64', 'vendor', 'x86_64-pc-windows-msvc', 'bin', 'codex.exe');
  assert.equal(resolveCodexBin('win32'), hoisted);
  const nested = touch('npm-codex', 'node_modules', '@openai', 'codex', 'node_modules', '@openai', 'codex-win32-x64', 'vendor', 'x86_64-pc-windows-msvc', 'bin', 'codex.exe');
  assert.equal(resolveCodexBin('win32'), nested);
});

test('codex: Codex mandiri (~/.codex/packages/standalone) didahulukan dari salinan npm; shim .cmd buatan sendiri dilewati', () => {
  // Susunan PC Ay: ~/.local/bin berisi codex.cmd dan codex.ps1 buatan sendiri yang menjalankan Codex mandiri.
  const localBin = dir(path.join('home', '.local', 'bin'));
  touch('home', '.local', 'bin', 'codex.cmd');
  touch('home', '.local', 'bin', 'codex.ps1');
  process.env.PATH = [localBin, path.join(root, 'npm-codex')].join(';');
  const standalone = path.join('home', '.codex', 'packages', 'standalone');
  touch(standalone, 'auto-update-version');
  fs.writeFileSync(path.join(root, standalone, 'auto-update-version'), '0.163.0-x86_64-pc-windows-msvc\n');
  assert.match(resolveCodexBin('win32'), /npm-codex/, 'rilis yang disebut belum ada: salinan npm');
  const exe = touch(standalone, 'releases', '0.163.0-x86_64-pc-windows-msvc', 'bin', 'codex.exe');
  assert.equal(resolveCodexBin('win32'), exe);
  // Nama rilis yang keluar dari folder releases tidak diikuti.
  fs.writeFileSync(path.join(root, standalone, 'auto-update-version'), '..\\..\\..\\x');
  assert.match(resolveCodexBin('win32'), /npm-codex/);
});
