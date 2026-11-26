// PNG 7 x 5 buatan alat lain (bukan server/png.mjs), supaya pembaca PNG diuji terhadap penulis pihak ketiga.
// Dibuat 26 Nov 2026 dari piksel `pixel(x, y)` di bawah: lima jenis filter baris oleh encoder PNG ffmpeg n9.0.2
// (`-pred none|sub|up|avg|paeth`; baris pertama up, avg, paeth memakai sub), sisanya oleh ImageMagick 7.1.2-34.
// Isi tiap berkas sudah dicocokkan dengan rumus lewat `magick <berkas> rgb:- | cmp`.
export const WIDTH = 7;
export const HEIGHT = 5;

export const pixel = (x, y) => [(x * 37 + y * 11) & 255, (y * 53 + x * 5) & 255, (x * y * 29 + 7) & 255, 255 - x * 20 - y * 9];

/** Piksel rumus sebagai data mentah 3 (RGB) atau 4 (RGBA) saluran. */
export function pixels(channels) {
  const data = Buffer.alloc(WIDTH * HEIGHT * channels);
  for (let y = 0; y < HEIGHT; y += 1) for (let x = 0; x < WIDTH; x += 1) data.set(pixel(x, y).slice(0, channels), (y * WIDTH + x) * channels);
  return data;
}

const png = (base64) => Buffer.from(base64, 'base64');

// Nomor = jenis filter baris yang dipakai berkas itu (0 none, 1 sub, 2 up, 3 average, 4 paeth).
export const FILTERED = {
  0: png('iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAIAAAAG+GGPAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAeUlEQVR4nAFuAJH/AAAAByUFB0oKB28PB5QUB7kZB94eBwALNQcwOiRVP0F6RF6fSXvETpjpU7UAFmoHO29BYHR7hXm1qn7vz4Mp9IhjACGfB0akXmuptZCuDLWzY9q4uv+9EQAs1AdR2Xt23u+b42PA6Nfl7UsK8r+Q2i16Gf16nwAAAABJRU5ErkJggg=='),
  1: png('iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAIAAAAG+GGPAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAM0lEQVR4nGNkYGBXZWVAQ4zcpuyqrLJoiFEsi12V1QoNMSrOZ1dlDUdDjDpX2FVZS9AQAE7XDmG0LfggAAAAAElFTkSuQmCC'),
  2: png('iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAIAAAAG+GGPAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAKUlEQVR4nGNkYGBXZWVAQ0zcpgzcprLcplbcpuHcpiXcphO5TddRLgoADtYRkeR2RL4AAAAASUVORK5CYII='),
  3: png('iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAIAAAAG+GGPAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAARklEQVR4nGNkYGBXZWVAQ8zcpiwSsrISsjoSslYSsp4SsuESsmnMggEsaEISsl+YxbJYkISeSciWSMg2M8u0sqAJSchOBADbzxGJO2vb2AAAAABJRU5ErkJggg=='),
  4: png('iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAIAAAAG+GGPAAAACXBIWXMAAAAAAAAAAQCEeRdzAAAALElEQVR4nGNkYGBXZWVAQyzcpgzcrLJoCC5qhYyQRcPBaCI3aziaaAkYrQMAlp0Js/LHirAAAAAASUVORK5CYII='),
};

export const RGBA = png('iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAYAAACJmvbYAAAAMklEQVQI12NkYGD/r8rK8AYbZuE2ZfjOzSqLFSNJWmFgNMlwKJ74nZs1HJtkCRSv+w4AX8UrPrf6DzYAAAAASUVORK5CYII=');
// Chunk cHRM, bKGD, dan empat tEXt di depan data gambar.
export const WITH_CHUNKS = png('iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAIAAAAG+GGPAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAGYktHRAD/AP8A/6C9p5MAAAALdEVYdGNvbW1lbnQAdWpp+1C8cwAAACV0RVh0ZGF0ZTpjcmVhdGUAMjAyNi0xMS0yNlQwMzoyNjo1OCswMDowMNjymwQAAAAldEVYdGRhdGU6bW9kaWZ5ADIwMjYtMTEtMjZUMDM6MjY6NTgrMDA6MDCpryO4AAAAKHRFWHRkYXRlOnRpbWVzdGFtcAAyMDI2LTExLTI2VDAzOjI2OjU4KzAwOjAw/roCZwAAADNJREFUCNdjZGBgV2VlQEMs3KYM3KyyaAguaoWMkEXDuVnDuVkncrOGo4mWcLOWcLOuAwCWnQmzP9FWvAAAAABJRU5ErkJggg==');

export const UNSUPPORTED = {
  '16-bit': png('iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFEAIAAABWaL3MAAAAPUlEQVQI12NkYGBgYGdXVWVlZWDAT7Jwc5uaMjBwc7OyysriJzGUWlnhInEoDQ9HkBMnQth4lZaUIMh16wArpRNUs0iPjAAAAABJRU5ErkJggg=='),
  berpalet: png('iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAMAAAC+RAbqAAAAaVBMVEUAAAclBQdKCgdvDweUFAe5GQfeHgcLNQcwOiRVP0F6RF6fSXvETpjpU7UWagc7b0FgdHuFebWqfu/Pgyn0iGMhnwdGpF5rqbWQrgy1s2PauLr/vREs1AdR2Xt23u+b42PA6Nfl7UsK8r+lNRETAAAAMElEQVQI12NgYGRiZmFlY2Dn4OTi5uFl4OMXEBQSFmEQFROXkJSSZpCRlZNXUFQCAB7IAlR1RTp3AAAAAElFTkSuQmCC'),
  interlace: png('iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAIAAAFx/1EZAAAAYElEQVQI12NgYGBnmCLCzqBzhf3Ai+sMXlzs9+TYWXSuvNARucAolsXuxVUCQYyqrOxeXAxeXAwsYllWYlwlYlwlENY6MS4lRm5TdlVWWTTEIpbFIMZqJcYaDkP2YqzhAJtdFPLdOqOrAAAAAElFTkSuQmCC'),
  'abu-abu': png('iVBORw0KGgoAAAANSUhEUgAAAAcAAAAFCAAAAACs8akEAAAAMElEQVQI12Nk5Obm4ebhZtHg5ePl4+Vj0RDgFxD4y8+iIST0X0iQgUVDRIRRhOkuAEjRBPXclG2bAAAAAElFTkSuQmCC'),
};
