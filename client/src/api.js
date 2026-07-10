const BASE = '/api';

async function req(path, options = {}) {
  const res = await fetch(BASE + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Request failed: ${res.status}`);
  }
  return res.status === 204 ? null : res.json();
}

export const api = {
  status: () => req('/status'),
  qr: () => req('/qr'),
  groups: () => req('/groups'),
  setGroup: (id, name) => req('/group', { method: 'POST', body: JSON.stringify({ id, name }) }),
  logout: () => req('/logout', { method: 'POST' }),
  reprocess: () => req('/reprocess', { method: 'POST' }),
  drives: (params = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== '' && v != null)
    ).toString();
    return req(`/drives${qs ? `?${qs}` : ''}`);
  },
  drive: (id) => req(`/drives/${id}`),
  updateDrive: (id, fields) => req(`/drives/${id}`, { method: 'PATCH', body: JSON.stringify(fields) }),
  setApplied: (id, applied) => req(`/drives/${id}/applied`, { method: 'POST', body: JSON.stringify({ applied }) }),
  dismissDrive: (id) => req(`/drives/${id}/dismiss`, { method: 'POST' }),
};
