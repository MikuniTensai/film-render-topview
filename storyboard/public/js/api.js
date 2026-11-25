export class ApiError extends Error {
  constructor(message, status, code, data = null) {
    super(message);
    this.status = status;
    this.code = code;
    // Isi balasan galat utuh: 409 Claude membawa jobId, sceneIds, atau conflicts.
    this.data = data;
  }
}

async function request(method, path, body) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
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
  patch: (path, body) => request('PATCH', path, body),
  delete: (path) => request('DELETE', path),
};
