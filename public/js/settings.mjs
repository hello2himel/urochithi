// ============================================================
// /settings
// ============================================================

import { $, api, copyText, setBusy, toast } from './api.mjs';
import { requireUser, wireLogout } from './auth.mjs';

let user = null;

function status(el, message, kind = '') {
  el.className = `form-status ${kind}`.trim();
  el.textContent = message;
}

function clearStatus(el) {
  el.className = 'form-status';
  el.textContent = '';
}

function setLink() {
  const link = `${location.origin}/${user.username}`;
  const anchor = $('#linkText');
  anchor.textContent = `${location.host}/${user.username}`;
  anchor.href = `/${user.username}`;
  $('#emailValue').textContent = user.email;
}

function fillForm() {
  $('#displayName').value = user.displayName || '';
  $('#bio').value = user.bio || '';
  $('#avatarEmoji').value = user.avatarEmoji || '✉️';
  $('#acceptingMessages').checked = Boolean(user.acceptingMessages);
  $('#newUsername').value = user.username;
}

async function boot() {
  try {
    user = await requireUser('/settings');
  } catch (error) {
    if (error.message !== 'redirecting') toast(error.message, 'error');
    return;
  }

  setLink();
  fillForm();
  wireLogout($('#logoutBtn'));
  wireEvents();
  $('#settingsContainer').classList.add('show');
}

function wireEvents() {
  $('#copyLink').addEventListener('click', async () => {
    const ok = await copyText(`${location.origin}/${user.username}`);
    toast(ok ? 'Your link is copied.' : 'Could not copy the link.', ok ? 'success' : 'error');
  });

  const profileForm = $('#profileForm');
  const profileStatus = $('#profileStatus');

  profileForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearStatus(profileStatus);

    const button = $('#profileButton');
    setBusy(button, true, 'Saving…');

    try {
      const data = await api('/api/account', {
        method: 'PATCH',
        body: {
          displayName: $('#displayName').value,
          bio: $('#bio').value,
          avatarEmoji: $('#avatarEmoji').value,
          acceptingMessages: $('#acceptingMessages').checked
        }
      });
      user = data.user;
      fillForm();
      status(profileStatus, 'Profile saved.', 'success');
      toast('Profile saved.', 'success');
    } catch (error) {
      status(profileStatus, error.message, 'error');
    } finally {
      setBusy(button, false);
    }
  });

  const usernameForm = $('#usernameForm');
  const usernameStatus = $('#usernameStatus');

  usernameForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearStatus(usernameStatus);

    const next = $('#newUsername').value.trim().toLowerCase();
    if (next === user.username) {
      status(usernameStatus, 'That is already your link.', 'error');
      return;
    }

    const button = $('#usernameButton');
    setBusy(button, true, 'Changing…');

    try {
      const data = await api('/api/account/username', {
        method: 'POST',
        body: {
          username: next,
          password: $('#usernamePassword').value
        }
      });
      user = data.user;
      $('#usernamePassword').value = '';
      setLink();
      fillForm();
      status(usernameStatus, `Your link is now /${user.username}.`, 'success');
      toast('Link changed.', 'success');
    } catch (error) {
      status(usernameStatus, error.message, 'error');
    } finally {
      setBusy(button, false);
    }
  });

  const passwordForm = $('#passwordForm');
  const passwordStatus = $('#passwordStatus');

  passwordForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearStatus(passwordStatus);

    if ($('#newPassword').value !== $('#confirmNewPassword').value) {
      status(passwordStatus, 'New passwords do not match.', 'error');
      return;
    }

    const button = $('#passwordButton');
    setBusy(button, true, 'Updating…');

    try {
      await api('/api/account/password', {
        method: 'POST',
        body: {
          currentPassword: $('#currentPassword').value,
          newPassword: $('#newPassword').value
        }
      });
      passwordForm.reset();
      status(passwordStatus, 'Password updated. Other devices were signed out.', 'success');
      toast('Password updated.', 'success');
    } catch (error) {
      status(passwordStatus, error.message, 'error');
    } finally {
      setBusy(button, false);
    }
  });

  const deleteForm = $('#deleteForm');
  const deleteStatus = $('#deleteStatus');

  deleteForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearStatus(deleteStatus);

    if ($('#deleteConfirm').value.trim().toLowerCase() !== user.username) {
      status(deleteStatus, `Type ${user.username} to confirm.`, 'error');
      return;
    }
    if (!confirm('Delete your account and every letter in it? This cannot be undone.')) return;

    const button = $('#deleteButton');
    setBusy(button, true, 'Deleting…');

    try {
      await api('/api/account', {
        method: 'DELETE',
        body: { password: $('#deletePassword').value }
      });
      location.href = '/';
    } catch (error) {
      status(deleteStatus, error.message, 'error');
      setBusy(button, false);
    }
  });
}

boot();
