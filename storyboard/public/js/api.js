export class ApiError extends Error {
  constructor(message, status, code, data = null) {
    super(message);
    this.status = status;
    this.code = code;
    // Isi balasan galat utuh: 409 Claude membawa jobId, sceneIds, atau conflicts.
    this.data = data;
  }
}

// `keepalive`: permintaan tetap sampai ke server walau halaman sudah ditutup (simpan tertunda di store.js).
async function request(method, path, body, { file = null, signal, keepalive = false } = {}) {
  let response;
  let headers;
  let payload;
  if (file) {
    // Unggah aset: berkas mentah, bukan JSON (kontrak-aset.md 2.2). Server membaca jenisnya dari byte awal.
    headers = { 'Content-Type': file.type || 'application/octet-stream' };
    payload = file;
  } else if (body !== undefined) {
    headers = { 'Content-Type': 'application/json' };
    payload = JSON.stringify(body);
  }
  try {
    response = await fetch(path, { method, headers, body: payload, signal, keepalive });
  } catch (err) {
    if (err.name === 'AbortError') throw new ApiError('Unggahan dibatalkan.', 0, 'ABORTED');
    throw new ApiError('Server storyboard tidak menjawab. Pastikan "npm start" masih berjalan.', 0, 'OFFLINE');
  }
  let data = null;
  try {
    data = await response.json();
  } catch {
    // Jawaban tanpa isi JSON ditangani lewat status di bawah.
  }
  if (!response.ok) {
    throw new ApiError(data?.error || `Permintaan gagal (HTTP ${response.status}).`, response.status, data?.code, data);
  }
  return data;
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body = {}) => request('POST', path, body),
  patch: (path, body, options) => request('PATCH', path, body, options),
  put: (path, body, options) => request('PUT', path, body, options),
  delete: (path) => request('DELETE', path),
  upload: (path, file, signal) => request('POST', path, undefined, { file, signal }),
};
