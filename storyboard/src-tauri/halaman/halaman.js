// Halaman bawaan dipakai dua kali: "memuat" saat server dinyalakan, dan pesan galat
// yang teksnya dikirim proses Rust lewat query ?judul=&pesan=.
const params = new URLSearchParams(location.search);
const judul = params.get('judul');
if (judul) {
  document.title = `${judul} · NiteMovie`;
  document.getElementById('judul').textContent = judul;
  const pesan = document.getElementById('pesan');
  pesan.textContent = params.get('pesan') || '';
  pesan.setAttribute('role', 'alert');
  document.getElementById('tutup').hidden = false;
}
