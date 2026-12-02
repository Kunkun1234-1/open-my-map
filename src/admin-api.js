import { getSessionId, request } from './api.js';

const adminRequest = (path, options = {}) => request(path, {
  ...options,
  headers: {
    ...(options.headers || {}),
    'x-admin-key': window.sessionStorage.getItem('open-my-map-admin-key') || '',
  },
});

async function downloadAdminBackup() {
  const token = getSessionId();
  const response = await fetch('/api/admin/backup', {
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      'x-admin-key': window.sessionStorage.getItem('open-my-map-admin-key') || '',
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = new Error(body.error || `请求失败 (${response.status})`);
    error.status = response.status;
    throw error;
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'open-my-map-backup.json';
  anchor.click();
  URL.revokeObjectURL(url);
}

export const adminApi = {
  stats: () => adminRequest('/api/admin/stats'),
  projects: () => adminRequest('/api/admin/projects'),
  maps: () => adminRequest('/api/admin/maps'),
  layers: () => adminRequest('/api/admin/layers'),
  features: () => adminRequest('/api/admin/features'),
  attachments: () => adminRequest('/api/admin/attachments'),
  imports: () => adminRequest('/api/admin/imports'),
  audit: () => adminRequest('/api/admin/audit'),
  users: () => adminRequest('/api/admin/users'),
  createUser: (body) => adminRequest('/api/admin/users', { method: 'POST', body: JSON.stringify(body) }),
  updateUser: (userId, body) => adminRequest(`/api/admin/users/${userId}`, { method: 'PATCH', body: JSON.stringify(body) }),
  createProject: (body) => adminRequest('/api/admin/projects', { method: 'POST', body: JSON.stringify(body) }),
  updateProject: (projectId, body) => adminRequest(`/api/admin/projects/${projectId}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteImport: (importId) => adminRequest(`/api/admin/imports/${importId}`, { method: 'DELETE' }),
  backup: downloadAdminBackup,
};
