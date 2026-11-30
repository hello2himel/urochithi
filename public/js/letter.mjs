// ============================================================
// Public letter page behaviour
// ============================================================

import { api, $, getSessionId } from './api.mjs';
import { recaptchaToken } from './recaptcha.mjs';

const dataNode = $('#page-data');
let data = {};
try {
  data = JSON.parse(dataNode?.textContent || '{}');
} catch {
  data = {};
}

if (data.accepting) init();

function init() {
  const form = $('#anonForm');
  if (!form) return;

  const textarea = $('#messageBox');
  const counter = $('#charCounter');
  const response = $('#response');
  const submitBtn = $('#submitBtn');
  const btnText = $('#btnText');
  const honeypot = $('#website');

  const max = Number(data.maxLength) || 2000;
  const draftKey = `urochithi_draft:${data.username}`;
  const sessionId = getSessionId();

  const sessionDisplay = $('#sessionIdDisplay');
  if (sessionDisplay) sessionDisplay.textContent = sessionId;

  const characterCount = () => [...textarea.value].length;

  function updateCounter() {
    const length = characterCount();
    counter.textContent = `${length.toLocaleString()} / ${max.toLocaleString()}`;
    counter.classList.toggle('warning', length > max * 0.9 && length <= max);
    counter.classList.toggle('error', length > max);
  }

  function resize() {
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 350)}px`;
  }

  function show(kind, message) {
    response.textContent = message;
    response.className = `response ${kind} show`;
    if (kind === 'success') {
      setTimeout(() => {
        response.className = 'response success';
      }, 6000);
    }
  }

  function saveDraft() {
    try {
      if (textarea.value.trim()) localStorage.setItem(draftKey, textarea.value);
      else localStorage.removeItem(draftKey);
    } catch {
      // Storage can be unavailable; the letter still sends.
    }
  }

  function loadDraft() {
    try {
      const draft = localStorage.getItem(draftKey);
      if (draft) textarea.value = draft;
    } catch {
      // Ignore.
    }
  }

  textarea.addEventListener('input', () => {
    updateCounter();
    saveDraft();
    resize();
  });

  textarea.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    // Honeypot: a real person never sees this field.
    if (honeypot.value) return;

    const body = textarea.value.trim();
    const length = [...body].length;

    if (!length) {
      show('error', 'Write something first.');
      textarea.focus();
      return;
    }
    if (length > max) {
      show('error', `Too long — ${max.toLocaleString()} characters max.`);
      return;
    }

    submitBtn.disabled = true;
    btnText.textContent = 'Sending...';
    response.className = 'response';
    response.textContent = '';

    try {
      const token = await recaptchaToken(data.recaptchaSiteKey, 'send');

      await api('/api/messages', {
        method: 'POST',
        body: {
          recipient: data.username,
          body,
          sessionId,
          website: honeypot.value,
          recaptchaToken: token
        }
      });

      form.reset();
      try {
        localStorage.removeItem(draftKey);
      } catch {
        // Ignore.
      }
      updateCounter();
      resize();
      show('success', 'Your letter has been sent.');
    } catch (error) {
      show('error', error.message || 'Sorry, your letter could not be sent. Please try again.');
    } finally {
      submitBtn.disabled = false;
      btnText.textContent = 'Send Letter';
    }
  });

  loadDraft();
  updateCounter();
  resize();
}
