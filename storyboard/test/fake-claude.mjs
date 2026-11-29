#!/usr/bin/env node
// Tiruan perintah `claude` untuk tes. Tidak pernah menghubungi Claude asli.
// Perilaku per panggilan `-p` diatur lewat variabel lingkungan:
//   FAKE_CLAUDE_MODES   daftar mode dipisah koma, satu per panggilan -p (yang terakhir diulang):
//                       success, slow, stubborn, broken-json, schema-unmet, exit1,
//                       not-logged-in, usage-limit
//   FAKE_CLAUDE_STATE   berkas penghitung panggilan (wajib bila FAKE_CLAUDE_MODES berisi lebih dari satu)
//   FAKE_CLAUDE_DELAY_MS jeda mode slow (bawaan 300)
//   FAKE_CLAUDE_OUTPUT  JSON yang dipakai sebagai structured_output, menggantikan isian buatan dari schema
//   FAKE_CLAUDE_OUTPUTS daftar JSON structured_output per panggilan (wajib FAKE_CLAUDE_STATE), mengalahkan FAKE_CLAUDE_OUTPUT
//   FAKE_CLAUDE_LOG     berkas tempat mencatat { argv, stdin, cwd, pid, start, end, configDir } per panggilan
//   FAKE_CLAUDE_AUTH    "logged-out" membuat `auth status` menjawab loggedIn false
//   FAKE_CLAUDE_LOGGED_OUT_DIR  `auth status` menjawab loggedIn false hanya bila CLAUDE_CONFIG_DIR sama dengan nilai ini
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'claude', name), 'utf8'));
const argv = process.argv.slice(2);
const env = process.env;

if (argv[0] === '--version') {
  process.stdout.write('2.1.331 (Claude Code)\n');
  process.exit(0);
}
if (argv[0] === 'auth' && argv[1] === 'status') {
  const status = fixture('auth-status-logged-in.json');
  if (env.FAKE_CLAUDE_AUTH === 'logged-out' || (env.CLAUDE_CONFIG_DIR && env.CLAUDE_CONFIG_DIR === env.FAKE_CLAUDE_LOGGED_OUT_DIR)) {
    // Sama dengan profil asli yang belum login (claude 2.1.332, 27 Nov 2026): exit 1, stderr kosong, ditambah
    // analyticsDisabled, loginExpiresAt, consoleProfileSignInOffered, dan dua path yang tidak dipakai aplikasi.
    process.stdout.write(JSON.stringify({ loggedIn: false, authMethod: 'none', apiProvider: 'firstParty' }));
    process.exit(1);
  }
  process.stdout.write(JSON.stringify(status));
  process.exit(0);
}
if (argv[0] !== '-p') {
  process.stderr.write('fake-claude: hanya -p, --version, dan auth status\n');
  process.exit(2);
}

function nextMode() {
  const modes = (env.FAKE_CLAUDE_MODES || 'success').split(',');
  if (modes.length === 1) return modes[0];
  const stateFile = env.FAKE_CLAUDE_STATE;
  const count = Number(fs.existsSync(stateFile) ? fs.readFileSync(stateFile, 'utf8') : 0);
  fs.writeFileSync(stateFile, String(count + 1));
  return modes[Math.min(count, modes.length - 1)];
}

// FAKE_CLAUDE_OUTPUTS: daftar JSON structured_output, satu per panggilan -p (yang terakhir diulang); penghitungnya
// berkas FAKE_CLAUDE_STATE + ".out", terpisah dari penghitung mode.
function nextOutput() {
  const outputs = JSON.parse(env.FAKE_CLAUDE_OUTPUTS);
  const stateFile = `${env.FAKE_CLAUDE_STATE}.out`;
  const count = Number(fs.existsSync(stateFile) ? fs.readFileSync(stateFile, 'utf8') : 0);
  fs.writeFileSync(stateFile, String(count + 1));
  return outputs[Math.min(count, outputs.length - 1)];
}

function fill(schema, name) {
  if (schema.type === 'string') {
    const text = name === 'title' ? 'Judul uji' : `Isi ${name} dari tiruan`;
    return schema.maxLength !== undefined ? text.slice(0, schema.maxLength) : text;
  }
  if (schema.type === 'integer') return schema.minimum ?? 1;
  if (schema.type === 'array') {
    return Array.from({ length: Math.max(schema.minItems ?? 0, 2) }, () => fill(schema.items, name));
  }
  return Object.fromEntries(Object.entries(schema.properties).map(([key, sub]) => [key, fill(sub, key)]));
}

const option = (flag) => argv[argv.indexOf(flag) + 1];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const start = Date.now();
let stdin = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) stdin += chunk;

const mode = nextMode();
const record = () => {
  if (!env.FAKE_CLAUDE_LOG) return;
  fs.appendFileSync(env.FAKE_CLAUDE_LOG, JSON.stringify({ argv, stdin, cwd: process.cwd(), pid: process.pid, mode, start, end: Date.now(), hasApiKey: 'ANTHROPIC_API_KEY' in env, configDir: env.CLAUDE_CONFIG_DIR ?? null }) + '\n');
};

if (mode === 'stubborn') {
  // Mengabaikan SIGTERM supaya jalur SIGKILL runner teruji.
  process.on('SIGTERM', () => {});
  record();
  await sleep(60_000);
  process.exit(0);
}
if (mode === 'slow') await sleep(Number(env.FAKE_CLAUDE_DELAY_MS || 300));

const envelope = fixture('print-success.json');
const out = (object, code = 0) => {
  record();
  process.stdout.write(JSON.stringify(object));
  process.exit(code);
};

switch (mode) {
  case 'success':
  case 'slow': {
    const schema = JSON.parse(option('--json-schema'));
    const structured = env.FAKE_CLAUDE_OUTPUTS ? nextOutput() : env.FAKE_CLAUDE_OUTPUT ? JSON.parse(env.FAKE_CLAUDE_OUTPUT) : fill(schema);
    out({ ...envelope, structured_output: structured, result: JSON.stringify(structured) });
    break;
  }
  case 'broken-json':
    record();
    process.stdout.write('{"type":"result", "subtype": "succ');
    process.exit(0);
    break;
  case 'schema-unmet':
    out(fixture('print-schema-unmet.json'));
    break;
  case 'exit1':
    record();
    process.stderr.write('fake-claude: galat tiruan\n');
    process.exit(1);
    break;
  case 'not-logged-in':
    // Asumsi bentuk: belum pernah terlihat di P0.
    out({ type: 'result', subtype: 'error_during_execution', is_error: true, api_error_status: 401, result: 'Not logged in · Please run /login' }, 1);
    break;
  case 'usage-limit':
    // Asumsi bentuk: belum pernah terlihat di P0.
    out({ type: 'result', subtype: 'error_during_execution', is_error: true, api_error_status: 429, result: 'Claude usage limit reached.' }, 1);
    break;
  default:
    record();
    process.stderr.write(`fake-claude: mode tidak dikenal ${mode}\n`);
    process.exit(3);
}
