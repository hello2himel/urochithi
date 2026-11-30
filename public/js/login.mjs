// ============================================================
// /login
// ============================================================

import { api, $, applyFieldErrors, clearFieldErrors, setBusy } from './api.mjs';
import { nextFromLocation } from './auth.mjs';

const form = $('#loginForm');
const identifierInput = $('#identifier');
const passwordInput = $('#password');
const errorEl = $('#formError');
const button = $('#loginButton');

function showError(message) {
  errorEl.textContent = message;
  errorEl.classList.add('show');
}

function clearError() {
  errorEl.textContent = '';
  errorEl.classList.remove('show');
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearError();
  clearFieldErrors(form);

  if (!identifierInput.value.trim() || !passwordInput.value) {
    showError('Enter your email or username and password.');
    return;
  }

  setBusy(button, true, 'Opening…');

  try {
    await api('/api/auth/login', {
      method: 'POST',
      body: {
        identifier: identifierInput.value.trim(),
        password: passwordInput.value
      }
    });
    location.href = nextFromLocation();
  } catch (error) {
    if (error.fields) applyFieldErrors(form, error.fields);
    showError(error.message || 'Could not log you in. Please try again.');
    setBusy(button, false);
    passwordInput.select();
  }
});

// If already signed in, skip the form.
api('/api/auth/me')
  .then(() => {
    location.replace(nextFromLocation());
  })
  .catch(() => {
    // 401 is expected for a signed-out visitor.
  });
