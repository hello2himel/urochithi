// ============================================================
// /signup
// ============================================================

import { api, $, applyFieldErrors, clearFieldErrors, setBusy } from './api.mjs';
import { recaptchaToken } from './recaptcha.mjs';

const form = $('#signupForm');
const usernameInput = $('#username');
const emailInput = $('#email');
const passwordInput = $('#password');
const confirmInput = $('#confirmPassword');
const statusEl = $('#usernameStatus');
const errorEl = $('#formError');
const button = $('#signupButton');

const prefixEl = document.querySelector('.input-prefix span');
if (prefixEl) prefixEl.textContent = `${location.host}/`;

let recaptchaSiteKey = '';
let lastCheck = null;

api('/api/config')
  .then((config) => {
    recaptchaSiteKey = config?.recaptchaSiteKey || '';
  })
  .catch(() => {
    recaptchaSiteKey = '';
  });

function setStatus(kind, message) {
  if (!statusEl) return;
  statusEl.className = `username-status ${kind || ''}`.trim();
  statusEl.textContent = message || '';
}

function showError(message) {
  errorEl.textContent = message;
  errorEl.classList.add('show');
}

function clearError() {
  errorEl.textContent = '';
  errorEl.classList.remove('show');
}

function reasonText(reason) {
  switch (reason) {
    case 'taken':
      return 'That link is already taken.';
    case 'reserved':
      return 'That link is reserved.';
    case 'recently_used':
      return 'That link was used recently. Try another.';
    case 'invalid':
      return 'Use 3–30 letters, numbers, or underscores.';
    default:
      return 'That link is not available.';
  }
}

let timer = null;
let checkId = 0;

async function checkUsername() {
  const value = usernameInput.value.trim().toLowerCase();
  lastCheck = null;

  if (!value) {
    setStatus('', '');
    return;
  }

  setStatus('checking', 'Checking…');
  const id = ++checkId;

  try {
    const result = await api(`/api/username?u=${encodeURIComponent(value)}`);
    if (id !== checkId) return;
    lastCheck = result;
    if (result.available) setStatus('ok', `${location.host}/${value} is yours`);
    else setStatus('bad', reasonText(result.reason));
  } catch {
    if (id === checkId) setStatus('', '');
  }
}

usernameInput.addEventListener('input', () => {
  clearTimeout(timer);
  timer = setTimeout(checkUsername, 400);
});

// Prefill from the landing page's claim form.
const prefill = new URLSearchParams(location.search).get('u');
if (prefill) {
  usernameInput.value = prefill.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 30);
  checkUsername();
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearError();
  clearFieldErrors(form);

  if (lastCheck && !lastCheck.available) {
    showError(reasonText(lastCheck.reason));
    return;
  }
  if (passwordInput.value !== confirmInput.value) {
    applyFieldErrors(form, { confirmPassword: 'Passwords do not match.' });
    return;
  }
  if (passwordInput.value.length < 10) {
    applyFieldErrors(form, { password: 'Use at least 10 characters.' });
    return;
  }

  setBusy(button, true, 'Creating…');

  try {
    const token = await recaptchaToken(recaptchaSiteKey, 'signup');
    await api('/api/auth/signup', {
      method: 'POST',
      body: {
        username: usernameInput.value.trim(),
        email: emailInput.value.trim(),
        password: passwordInput.value,
        recaptchaToken: token
      }
    });
    location.href = '/dashboard';
  } catch (error) {
    if (error.fields) applyFieldErrors(form, error.fields);
    showError(error.message || 'Could not create your account. Please try again.');
    setBusy(button, false);
  }
});
