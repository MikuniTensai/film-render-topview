// Contoh bawaan `e2e init`, dipertahankan sebagai cek tercepat: server uji menyala dan menu proyek tampil.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';

test('menu proyek terbuka dengan proyek seed', { tags: ['smoke'] }, async ({ app, screen }) => {
  await app.open('/');

  await expect(screen.getByRole('heading', 'Proyek', { level: 1 })).toBeVisible();
  await expect(screen.getByRole('link', { name: /Uji Versi Pilih/ })).toBeVisible();
});
