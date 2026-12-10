// All backend communication lives here.
const BASE = '/api';

export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function toQuery(params = {}) {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') q.set(key, value);
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

function detailToMessage(detail, fallback) {
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) return detail.map((d) => d.msg).join('; ');
  return fallback;
}

async function request(path, options = {}) {
  let res;
  try {
    const { headers, ...rest } = options;
    res = await fetch(BASE + path, { ...rest, headers: { Accept: 'application/json', ...headers } });
  } catch {
    throw new ApiError('Cannot reach the server. Check that the backend is running.');
  }
  if (!res.ok) {
    let detail = res.statusText;
    try {
      detail = detailToMessage((await res.json()).detail, res.statusText);
    } catch { /* non-JSON error body */ }
    throw new ApiError(detail || 'Request failed', res.status);
  }
  return res.json();
}

export const api = {
  overview: (runId) => request('/dashboard/overview' + toQuery({ run_id: runId })),
  datasetInfo: () => request('/dataset/info'),

  runs: () => request('/clustering/runs'),
  selectRun: (runId) => request(`/clustering/runs/${runId}/select`, { method: 'POST' }),
    runExperiment: (body) =>
    request('/clustering/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteRun: (runId) => request(`/clustering/runs/${runId}`, { method: 'DELETE' }),
  segments: (runId) => request('/clustering/segments' + toQuery({ run_id: runId })),
  pca: (runId) => request('/clustering/pca' + toQuery({ run_id: runId })),

  customers: (params) => request('/customers' + toQuery(params)),
  customer: (id, runId) => request(`/customers/${id}` + toQuery({ run_id: runId })),
  exportCsv: async (params) => {
    let res;
    try {
      res = await fetch(`${BASE}/customers/export.csv` + toQuery(params));
    } catch {
      throw new ApiError('Cannot reach the server. Check that the backend is running.');
    }
    if (!res.ok) throw new ApiError('The export could not be created.', res.status);
    return res.blob();
  },
  exportUrl: (params) => `${BASE}/customers/export.csv` + toQuery(params),
};

