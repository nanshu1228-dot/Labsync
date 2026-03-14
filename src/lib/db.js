const API = '/api';

async function req(path, opts = {}) {
  const r = await fetch(`${API}${path}`, {
    headers: { 'Content-Type': 'application/json', ...opts.headers },
    ...opts,
  });
  if (!r.ok) { const text = await r.text().catch(() => ''); throw new Error(`API ${r.status}: ${text}`); }
  return r.json();
}

// Auth (Cloudflare Access — no token needed, cookie-based)
export const getAuthMe = () => req('/auth/me');

// Samples
export const getSamples = () => req('/samples');
export const getSample = (id) => req(`/samples/${id}`);
export const createSample = (d) => req('/samples', { method: 'POST', body: JSON.stringify(d) });
export const updateSample = (id, d) => req(`/samples/${id}`, { method: 'PUT', body: JSON.stringify(d) });
export const deleteSample = (id) => req(`/samples/${id}`, { method: 'DELETE' });
export const checkDuplicate = (sampleId, excludeId) => {
  let url = `/samples/check-duplicate?sample_id=${encodeURIComponent(sampleId)}`;
  if (excludeId) url += `&exclude_id=${excludeId}`;
  return req(url);
};

// Characs
export const getCharacs = (sampleId) => req(`/samples/${sampleId}/characs`);
export const createCharac = (sampleId, d) => req(`/samples/${sampleId}/characs`, { method: 'POST', body: JSON.stringify(d) });
export const updateCharac = (id, d) => req(`/characs/${id}`, { method: 'PUT', body: JSON.stringify(d) });
export const deleteCharac = (id) => req(`/characs/${id}`, { method: 'DELETE' });

// Inbox
export const getInbox = () => req('/inbox');
export const createInboxItem = (d) => req('/inbox', { method: 'POST', body: JSON.stringify(d) });
export const updateInboxItem = (id, d) => req(`/inbox/${id}`, { method: 'PUT', body: JSON.stringify(d) });
export const deleteInboxItem = (id) => req(`/inbox/${id}`, { method: 'DELETE' });
export const clearAssignedInbox = () => req('/inbox/assigned', { method: 'DELETE' });
export const batchAssignInbox = (items) => req('/inbox/batch-assign', { method: 'POST', body: JSON.stringify({ items }) });
export const reorderInbox = (order) => req('/inbox/reorder', { method: 'POST', body: JSON.stringify({ order }) });

// Templates
export const getTemplates = () => req('/templates');
export const createTemplate = (d) => req('/templates', { method: 'POST', body: JSON.stringify(d) });
export const deleteTemplate = (id) => req(`/templates/${id}`, { method: 'DELETE' });

// Settings (CF Access cookie handles auth automatically)
export const getSettings = () => req('/settings');
export const saveSetting = (key, value) => req('/settings', { method: 'POST', body: JSON.stringify({ key, value }) });

// Analyses
export const getAnalyses = () => req('/analyses');
export const createAnalysis = (d) => req('/analyses', { method: 'POST', body: JSON.stringify(d) });
export const updateAnalysis = (id, d) => req(`/analyses/${id}`, { method: 'PUT', body: JSON.stringify(d) });
export const deleteAnalysis = (id) => req(`/analyses/${id}`, { method: 'DELETE' });

// Sync
export const triggerSync = () => req('/sync/run', { method: 'POST' });
export const getSyncStatus = () => req('/sync/status');

// Upload file to R2 + create charac
export async function uploadFile(file, meta) {
  const fd = new FormData();
  fd.append('file', file);
  for (const [k, v] of Object.entries(meta)) if (v != null) fd.append(k, String(v));
  const r = await fetch(`${API}/upload`, { method: 'POST', body: fd });
  if (!r.ok) { const text = await r.text().catch(() => ''); throw new Error(`Upload ${r.status}: ${text}`); }
  return r.json();
}

// Stats / Search / Export
export const getStats = () => req('/stats');
export const search = (q) => req(`/search?q=${encodeURIComponent(q)}`);
export const exportAll = () => req('/export');
export const importAll = (d) => req('/import', { method: 'POST', body: JSON.stringify(d) });
