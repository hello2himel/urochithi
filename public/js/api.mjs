// ============================================================
// Browser API client + small UI helpers
// ============================================================

export class ApiError extends Error {
  constructor(message, { status = 0, code = '', fields = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

/**
 * Fetch JSON without ever guessing: a non-JSON error page becomes a clean
 * message instead of "Unexpected token < in JSON".
 */
export async function api(path, { method = 'GET', body, signal } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError('Connection problem. Check your internet and try again.', {
      code: 'network'
    });
  }

  const type = response.headers.get('content-type') || '';
  let data = null;
  if (type.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const details = data && data.error ? data.error : {};
    throw new ApiError(details.message || `Something went wrong (${response.status}).`, {
      status: response.status,
      code: details.code || '',
      fields: details.fields || null
    });
  }

  return data;
}

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

export function setBusy(button, busy, busyLabel) {
  if (!button) return;
  if (busy) {
    if (!button.dataset.idleLabel) button.dataset.idleLabel = button.textContent;
    button.disabled = true;
    if (busyLabel) button.textContent = busyLabel;
  } else {
    button.disabled = false;
    if (button.dataset.idleLabel) {
      button.textContent = button.dataset.idleLabel;
      delete button.dataset.idleLabel;
    }
  }
}

export function clearFieldErrors(form) {
  if (!form) return;
  $$('.field-message', form).forEach((node) => node.remove());
  $$('[aria-invalid="true"]', form).forEach((input) => {
    input.removeAttribute('aria-invalid');
    input.classList.remove('invalid');
  });
}

export function applyFieldErrors(form, fields) {
  clearFieldErrors(form);
  if (!form || !fields) return;
  for (const [name, message] of Object.entries(fields)) {
    const input = form.querySelector(`[name="${name}"]`);
    if (!input) continue;
    input.setAttribute('aria-invalid', 'true');
    input.classList.add('invalid');
    const note = document.createElement('p');
    note.className = 'field-message';
    note.textContent = message;
    const anchor = input.closest('.input-prefix') || input;
    anchor.insertAdjacentElement('afterend', note);
  }
  const first = form.querySelector('[aria-invalid="true"]');
  if (first) first.focus();
}

let toastRoot = null;
export function toast(message, kind = 'info', timeout = 4000) {
  if (!toastRoot) {
    toastRoot = document.createElement('div');
    toastRoot.className = 'toast-root';
    toastRoot.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastRoot);
  }
  const node = document.createElement('div');
  node.className = `toast toast-${kind}`;
  node.textContent = message;
  toastRoot.appendChild(node);
  requestAnimationFrame(() => node.classList.add('show'));
  setTimeout(() => {
    node.classList.remove('show');
    setTimeout(() => node.remove(), 250);
  }, timeout);
}

export function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const diff = now - date;

  if (diff < 60_000) return 'Just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 172_800_000) return 'Yesterday';

  return `${date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined
  })} at ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

export function localTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function getSessionId() {
  const key = 'urochithi_session_id';
  let value = null;
  try {
    value = localStorage.getItem(key);
  } catch {
    // Private mode; fall through to a per-page id.
  }
  if (value && /^[A-Za-z0-9_-]{1,100}$/.test(value)) return value;

  const generated = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`;
  try {
    localStorage.setItem(key, generated);
  } catch {
    // Ignore storage failures.
  }
  return generated;
}
