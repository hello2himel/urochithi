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

  const sentModal = $('#sentModal');
  const sentCard = sentModal?.querySelector('.sent-card');
  const sentClose = $('#sentClose');
  const sentAgain = $('#sentAgain');
  const sentRecipient = $('#sentRecipient');
  const sentTime = $('#sentTime');
  const sentSession = $('#sentSession');

  const max = Number(data.maxLength) || 2000;
  const draftKey = `urochithi_draft:${data.username}`;
  const sessionId = getSessionId();
  const mobile = window.matchMedia ? window.matchMedia('(max-width: 720px)') : null;

  let closeTimer = null;

  const characterCount = () => [...textarea.value].length;

  function updateCounter() {
    const length = characterCount();
    counter.textContent = `${length.toLocaleString()} / ${max.toLocaleString()}`;
    counter.classList.toggle('warning', length > max * 0.9 && length <= max);
    counter.classList.toggle('error', length > max);
  }

  function resize() {
    // On phones the textarea is a flex child and fills the sheet; a fixed
    // inline height would fight that layout.
    if (mobile?.matches) {
      textarea.style.removeProperty('height');
      return;
    }
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.max(320, Math.min(textarea.scrollHeight, 350))}px`;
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

  /* ------------------------------------------------------------------ */
  /* Delivered modal                                                    */
  /* ------------------------------------------------------------------ */

  function focusableInModal() {
    if (!sentCard) return [];
    return [...sentCard.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      .filter((element) => element.offsetParent !== null);
  }

  function formatDeliveredTime(date) {
    try {
      return new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short'
      }).format(date);
    } catch {
      return date.toLocaleString();
    }
  }

  function openSent() {
    if (!sentModal) {
      show('success', 'Your letter has been sent.');
      return;
    }

    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }

    if (sentRecipient) sentRecipient.textContent = `to @${data.username}`;
    if (sentTime) sentTime.textContent = formatDeliveredTime(new Date());
    if (sentSession) sentSession.textContent = sessionId;

    sentModal.hidden = false;
    sentModal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('sent-modal-open');

    requestAnimationFrame(() => {
      sentModal.classList.add('is-open');
      requestAnimationFrame(() => {
        const target = sentClose || focusableInModal()[0] || sentCard;
        target?.focus();
      });
    });
  }

  function closeSent({ returnFocus = true } = {}) {
    if (!sentModal || sentModal.hidden) return;

    sentModal.classList.remove('is-open');
    document.body.classList.remove('sent-modal-open');
    if (returnFocus) textarea.focus();
    sentModal.setAttribute('aria-hidden', 'true');

    if (closeTimer) clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      sentModal.hidden = true;
      closeTimer = null;
    }, 180);
  }

  sentClose?.addEventListener('click', () => closeSent());
  sentAgain?.addEventListener('click', () => closeSent());
  sentModal?.addEventListener('click', (event) => {
    if (event.target === sentModal) closeSent();
  });

  document.addEventListener('keydown', (event) => {
    if (!sentModal || sentModal.hidden) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      closeSent();
      return;
    }

    if (event.key !== 'Tab') return;

    const items = focusableInModal();
    if (!items.length) {
      event.preventDefault();
      return;
    }

    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;

    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    } else if (!sentCard?.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  });

  /* ------------------------------------------------------------------ */
  /* Events                                                             */
  /* ------------------------------------------------------------------ */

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
      openSent();
    } catch (error) {
      show('error', error.message || 'Sorry, your letter could not be sent. Please try again.');
    } finally {
      submitBtn.disabled = false;
      btnText.textContent = 'Send Letter';
    }
  });

  if (mobile) {
    if (mobile.addEventListener) mobile.addEventListener('change', resize);
    else if (mobile.addListener) mobile.addListener(resize);
  }

  loadDraft();
  updateCounter();
  resize();
}
