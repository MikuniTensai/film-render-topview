// Config bug bash: memakai target dan tes proyek, tetapi server dinyalakan sekali dan dipakai bersama explorer
// (NITEMOVIE_E2E_REUSE=1), dengan satu proyek seed per charter (NITEMOVIE_E2E_BUGBASH=1, scripts/seed.mjs).
import type { E2EConfig } from 'e2e';
import { chatgpt } from 'e2e/oauth/chatgpt';
import base from './e2e.config.ts';

const shared: E2EConfig = base;

const context =
  'NiteMovie is a local storyboard app with an Indonesian UI. Each charter names its own project; stay inside it and never open, edit, or delete other projects. ' +
  'Not bugs, by design of this test lab: Topview is not connected (no canvas, no model list, no credit), Claude Code and Codex are not installed, so every Generate, Claude, and Codex action ends in an explanatory error; ' +
  'the images are synthetic flat colors with white stripes; project and asset names starting with "Uji" or "BB" are seed data. ' +
  'Judge copy by the rendered screen when a screenshot is available, never report split accessible text alone as broken copy; images lazy-load, so scroll and wait before calling one blank. ' +
  'Vocabulary: Proyek=project, Panel=storyboard panel, Sub adegan=sub-shot (01.1), Prompt visual=image prompt, Aset=asset, Gaya visual=style prompt, Lembar storyboard=sheet, Versi=image version, Galeri=gallery, Tandai=mark, Pengaturan=settings, Urungkan=undo, Hapus=delete.';
const persona = { model: chatgpt('gpt-6-luna'), maxSteps: 40, maxModelCalls: 40, context };

export default {
  ...shared,
  retries: 0,
  reporters: ['list'],
  agents: {
    default: persona,
    pemula: { ...persona, system: 'You are a first-time user of this app. Do the task the obvious way and report anything confusing, unreachable, cut off, or inconsistent.' },
    skeptis: { ...persona, system: 'Distrust every number, count, label, and state on screen; cross-check each against every other place it appears, before and after reloading.' },
    penguji: { ...persona, system: "At every input, run the charter's input matrix before anything else, judging each entry before the next. Never take the happy path." },
  },
} satisfies E2EConfig;
