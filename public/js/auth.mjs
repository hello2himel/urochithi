// ============================================================
// Session helpers for pages
// ============================================================

import { api } from './api.mjs';

export async function currentUser() {
  try {
    const data = await api('/api/auth/me');
    return data?.user || null;
  } catch (error) {
    if (error.status === 401) return null;
    throw error;
  }
}

export function safeNext(value) {
  if (typeof value !== 'string' || value.length > 300) return null;
  if (!value.startsWith('/') || value.startsWith('//')) return null;
  if (/[\\\u0000-\u001F]/.test(value)) return null;
  return value;
}

export function nextFromLocation(fallback = '/dashboard') {
  return safeNext(new URLSearchParams(location.search).get('next')) || fallback;
}

/** Redirects to /login and rejects when there is no session. */
export async function requireUser(next = `${location.pathname}${location.search}`) {
  const user = await currentUser();
  if (!user) {
    const target = safeNext(next) || '/dashboard';
    location.replace(`/login?next=${encodeURIComponent(target)}`);
    throw new Error('redirecting');
  }
  return user;
}

export async function logout() {
  try {
    await api('/api/auth/logout', { method: 'POST' });
  } catch {
    // Even if the network fails, send the visitor to a safe page.
  }
  location.href = '/';
}

export function wireLogout(button) {
  if (!button) return;
  button.addEventListener('click', (event) => {
    event.preventDefault();
    logout();
  });
}
