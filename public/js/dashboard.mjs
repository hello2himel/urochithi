// ============================================================
// Dashboard — the owner's letterbox
// ============================================================

import {
  $,
  api,
  copyText,
  escapeHtml,
  formatDate,
  localTimeZone,
  setBusy,
  toast
} from './api.mjs';
import { requireUser, wireLogout } from './auth.mjs';
import { mapImportRows, parseCsv } from './csv.mjs';

const state = {
  user: null,
  messages: [],
  nextCursor: null,
  filter: 'all',
  sort: 'newest',
  query: '',
  loading: false,
  requestId: 0,
  currentLetter: null,
  importRows: null,
  importFile: null
};

const els = {};

function icon(name, className = 'icon') {
  return `<svg class="${className}" aria-hidden="true"><use href="/assets/icons.svg#${name}"></use></svg>`;
}

function setActionLabel(button, text) {
  const label = button?.querySelector('[data-label]');
  if (label) label.textContent = text;
}

function setActionBusy(button, busy, text) {
  if (!button) return;
  button.disabled = busy;
  if (text) setActionLabel(button, text);
}

function cacheEls() {
  Object.assign(els, {
    container: $('#lettersContainer'),
    search: $('#searchInput'),
    sort: $('#sortSelect'),
    filter: $('#filterSelect'),
    loadMore: $('#loadMoreBtn'),
    loadMoreWrap: $('#loadMoreWrap'),
    total: $('#totalMessages'),
    today: $('#todayMessages'),
    writers: $('#uniqueSessions'),
    week: $('#weekMessages'),
    modal: $('#letterModal'),
    modalText: $('#modalLetterText'),
    modalSession: $('#modalSession'),
    modalDomain: $('#modalDomain'),
    archiveBtn: $('#archiveBtn'),
    deleteBtn: $('#deleteBtn'),
    importModal: $('#importModal'),
    importDrop: $('#importDrop'),
    importFile: $('#csvFile'),
    importFileName: $('#importFileName'),
    importPreview: $('#importPreview'),
    importProgress: $('#importProgress'),
    importStart: $('#startImport'),
    importStatus: $('#importStatus')
  });
}

/* ------------------------------------------------------------------ */
/* Boot                                                               */
/* ------------------------------------------------------------------ */

async function boot() {
  cacheEls();

  try {
    state.user = await requireUser('/dashboard');
  } catch (error) {
    if (error.message !== 'redirecting') toast(error.message, 'error');
    return;
  }

  const link = `${location.origin}/${state.user.username}`;
  $('#ownUsername').textContent = state.user.username;
  const ownLink = $('#ownLink');
  ownLink.textContent = `${location.host}/${state.user.username}`;
  ownLink.href = `/${state.user.username}`;

  $('#dashboardContainer').classList.add('show');

  wireEvents();
  await Promise.all([loadStats(), loadMessages({ reset: true })]);
}

/* ------------------------------------------------------------------ */
/* Data                                                               */
/* ------------------------------------------------------------------ */

async function loadStats() {
  try {
    const stats = await api(`/api/stats?tz=${encodeURIComponent(localTimeZone())}`);
    els.total.textContent = stats.total;
    els.today.textContent = stats.today;
    els.writers.textContent = stats.uniqueWriters;
    els.week.textContent = stats.week;
  } catch (error) {
    if (error.status === 401) {
      location.replace('/login?next=/dashboard');
      return;
    }
    // Stats are not worth blocking the inbox over.
    console.warn('Stats failed:', error.message);
  }
}

async function loadMessages({ reset }) {
  if (!reset && (state.loading || !state.nextCursor)) return;

  state.loading = true;
  const requestId = ++state.requestId;

  if (reset) {
    state.nextCursor = null;
    els.container.innerHTML = loadingHtml();
  }

  const params = new URLSearchParams({
    limit: '30',
    filter: state.filter,
    sort: state.sort
  });
  if (state.query) params.set('q', state.query);
  if (!reset && state.nextCursor) params.set('cursor', state.nextCursor);

  try {
    const data = await api(`/api/messages?${params}`);
    if (requestId !== state.requestId) return;

    state.messages = reset
      ? data.messages
      : state.messages.concat(data.messages);
    state.nextCursor = data.nextCursor;

    renderMessages();
  } catch (error) {
    if (error.status === 401) {
      location.replace('/login?next=/dashboard');
      return;
    }
    if (requestId !== state.requestId) return;

    els.container.innerHTML = `<div class="empty-letterbox">
      <div class="empty-icon">${icon('mail-open')}</div>
      <div class="empty-title">Could not open the letterbox</div>
      <div class="empty-text">${escapeHtml(error.message || 'Please try again.')}</div>
      <button class="empty-share" id="retryBtn">Try again</button>
    </div>`;
    $('#retryBtn')?.addEventListener('click', () => loadMessages({ reset: true }));
  } finally {
    if (requestId === state.requestId) state.loading = false;
    updateLoadMore();
  }
}

/* ------------------------------------------------------------------ */
/* Rendering                                                          */
/* ------------------------------------------------------------------ */

function loadingHtml() {
  return `<div class="loading-screen">
    <div class="spinner"></div>
    <div class="loading-text">Opening your letterbox…</div>
  </div>`;
}

function cardHtml(letter, index) {
  const unread = !letter.readAt;
  const preview =
    [...letter.body].length > 160
      ? `${[...letter.body].slice(0, 160).join('')}…`
      : letter.body;
  const words = letter.body.trim().split(/\s+/).filter(Boolean).length;
  const chars = [...letter.body].length;
  const sessionLabel = letter.sessionId || 'anonymous';

  return `<article class="letter-card${unread ? ' unread' : ''}" data-index="${index}" data-id="${letter.id}" tabindex="0" role="button" aria-label="${unread ? 'Unread letter' : 'Letter'} from ${escapeHtml(sessionLabel)}">
    <div class="letter-header">
      <div class="letter-meta">
        <div class="letter-date">${escapeHtml(formatDate(letter.createdAt))}</div>
        <div class="letter-session">${escapeHtml(sessionLabel)}</div>
      </div>
      <div class="letter-mark" aria-hidden="true">
        ${unread ? '<span class="letter-seal"></span>' : ''}
        ${icon(unread ? 'seal' : 'mail', 'icon letter-icon')}
      </div>
    </div>
    <div class="letter-preview">${escapeHtml(preview)}</div>
    <div class="letter-footer">
      <div class="letter-length">${words} words · ${chars} chars</div>
      <div class="read-btn">Read letter ${icon('arrow-right')}</div>
    </div>
  </article>`;
}

function emptyHtml() {
  const filtering = Boolean(state.query) || state.filter !== 'all';
  if (filtering) {
    return `<div class="empty-letterbox">
      <div class="empty-icon">${icon('search')}</div>
      <div class="empty-title">No letters match</div>
      <div class="empty-text">Try a different search or filter.</div>
    </div>`;
  }

  const link = `${location.origin}/${state.user.username}`;
  return `<div class="empty-letterbox">
    <div class="empty-icon">${icon('mail-open')}</div>
    <div class="empty-title">Your letterbox is empty</div>
    <div class="empty-text">Share your link and anonymous letters will land here.</div>
    <button class="empty-share" id="emptyShareBtn" title="Copy your link">
      ${icon('copy')}<span>${escapeHtml(link)}</span>
    </button>
  </div>`;
}

function wireCards() {
  els.container.querySelectorAll('.letter-card').forEach((card) => {
    const open = () => openLetter(Number(card.dataset.index));
    card.addEventListener('click', open);
    card.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open();
      }
    });
  });
}

function renderMessages() {
  if (!state.messages.length) {
    els.container.innerHTML = emptyHtml();
    const share = $('#emptyShareBtn');
    if (share) {
      share.addEventListener('click', async () => {
        const ok = await copyText(`${location.origin}/${state.user.username}`);
        toast(ok ? 'Your link is copied.' : 'Could not copy the link.', ok ? 'success' : 'error');
      });
    }
  } else {
    els.container.innerHTML = `<div class="letters-grid">${state.messages
      .map(cardHtml)
      .join('')}</div>`;
    wireCards();
  }
  updateLoadMore();
}

function updateLoadMore() {
  if (!els.loadMoreWrap) return;
  els.loadMoreWrap.hidden = !state.nextCursor;
}

/* ------------------------------------------------------------------ */
/* Letter modal                                                       */
/* ------------------------------------------------------------------ */

function openLetter(index) {
  const letter = state.messages[index];
  if (!letter) return;

  state.currentLetter = letter;
  els.modalText.textContent = letter.body;
  els.modalSession.textContent = `Session: ${letter.sessionId || 'anonymous'}`;
  els.modalDomain.textContent = `${location.host}/${state.user.username}`;
  els.archiveBtn.disabled = false;
  els.deleteBtn.disabled = false;
  setActionLabel(els.deleteBtn, 'Delete');
  setActionLabel(els.archiveBtn, letter.isArchived ? 'Restore' : 'Archive');

  els.modal.classList.add('show');
  document.body.classList.add('no-scroll');

  if (!letter.readAt) {
    letter.readAt = new Date().toISOString();
    const card = els.container.querySelector(`[data-id="${letter.id}"]`);
    if (card) {
      card.classList.remove('unread');
      const use = card.querySelector('.letter-icon use');
      if (use) use.setAttribute('href', '/assets/icons.svg#mail');
      const seal = card.querySelector('.letter-seal');
      if (seal) seal.remove();
    }
    api(`/api/messages/${letter.id}`, { method: 'PATCH', body: { read: true } }).catch(() => {
      // A failed read receipt is not worth interrupting the reader.
    });
  }
}

function closeLetter() {
  els.modal.classList.remove('show');
  document.body.classList.remove('no-scroll');
  state.currentLetter = null;
}

async function toggleArchive() {
  const letter = state.currentLetter;
  if (!letter) return;

  const next = !letter.isArchived;
  setActionBusy(els.archiveBtn, true, 'Saving…');
  try {
    await api(`/api/messages/${letter.id}`, {
      method: 'PATCH',
      body: { archived: next }
    });
    toast(next ? 'Letter archived.' : 'Letter restored.', 'success');
    closeLetter();
    await Promise.all([loadStats(), loadMessages({ reset: true })]);
  } catch (error) {
    toast(error.message, 'error');
    setActionBusy(els.archiveBtn, false);
    setActionLabel(els.archiveBtn, letter.isArchived ? 'Restore' : 'Archive');
  }
}

async function deleteLetter() {
  const letter = state.currentLetter;
  if (!letter) return;
  if (!confirm('Delete this letter? This cannot be undone.')) return;

  setActionBusy(els.deleteBtn, true, 'Deleting…');
  try {
    await api(`/api/messages/${letter.id}`, { method: 'DELETE' });
    toast('Letter deleted.', 'success');
    closeLetter();
    await Promise.all([loadStats(), loadMessages({ reset: true })]);
  } catch (error) {
    toast(error.message, 'error');
    setActionBusy(els.deleteBtn, false, 'Delete');
  }
}

async function saveAsImage() {
  const letter = state.currentLetter;
  if (!letter || typeof window.html2canvas !== 'function') {
    toast('Image export is not available right now.', 'error');
    return;
  }

  const card = $('#letterCard');
  const backgroundColor = getComputedStyle(card).backgroundColor || 'transparent';

  card.classList.add('capture-mode');

  try {
    const canvas = await window.html2canvas(card, {
      backgroundColor,
      scale: 2,
      useCORS: true,
      logging: false,
      height: card.scrollHeight,
      windowHeight: card.scrollHeight
    });

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `urochithi-letter-${Date.now()}.png`;
      anchor.click();
      URL.revokeObjectURL(url);
    });
    toast('Saved as an image.', 'success');
  } catch {
    toast('Could not save the image.', 'error');
  } finally {
    card.classList.remove('capture-mode');
  }
}

async function shareLetter() {
  const letter = state.currentLetter;
  if (!letter) return;

  const url = `${location.origin}/${state.user.username}`;
  const excerpt = [...letter.body].slice(0, 150).join('');
  const text = `An anonymous letter I received on Urochithi:\n\n"${excerpt}${[...letter.body].length > 150 ? '…' : ''}"\n\nSend yours: ${url}`;

  if (navigator.share) {
    try {
      await navigator.share({ title: 'Urochithi letter', text, url });
      return;
    } catch {
      // Fall through to copying.
    }
  }

  const ok = await copyText(text);
  toast(ok ? 'Letter text copied.' : 'Could not copy.', ok ? 'success' : 'error');
}

/* ------------------------------------------------------------------ */
/* CSV import                                                         */
/* ------------------------------------------------------------------ */

function openImport() {
  state.importRows = null;
  setBusy(els.importStart, false);
  els.importFile.value = '';
  if (els.importFileName) els.importFileName.textContent = 'No file chosen';
  els.importPreview.innerHTML = '';
  els.importProgress.textContent = '';
  els.importStatus.className = 'import-status';
  els.importStatus.textContent = '';
  els.importStart.disabled = true;
  els.importModal.classList.add('show');
  document.body.classList.add('no-scroll');
}

function closeImport() {
  els.importModal.classList.remove('show');
  document.body.classList.remove('no-scroll');
}

function previewImport(result) {
  const sample = result.rows
    .slice(0, 3)
    .map(
      (row) =>
        `<li><span>${escapeHtml(formatDate(row.timestamp))}</span> ${escapeHtml(
          [...row.message].slice(0, 90).join('') +
            ([...row.message].length > 90 ? '…' : '')
        )}</li>`
    )
    .join('');

  els.importPreview.innerHTML = `<p class="import-count"><strong>${result.rows.length.toLocaleString()}</strong> letters ready${
    result.skipped ? ` · ${result.skipped} skipped` : ''
  }</p>${sample ? `<ul class="import-sample">${sample}</ul>` : ''}`;
}

async function handleFile(file) {
  if (!file) return;

  state.importRows = null;
  if (els.importFileName) els.importFileName.textContent = file.name;
  els.importStart.disabled = true;
  els.importProgress.textContent = '';
  els.importStatus.className = 'import-status';
  els.importStatus.textContent = '';

  if (file.size > 4_000_000) {
    els.importStatus.className = 'import-status error';
    els.importStatus.textContent = 'That file is larger than 4 MB. Split it into smaller parts.';
    return;
  }

  try {
    const text = await file.text();
    const parsed = parseCsv(text);
    const result = mapImportRows(parsed);

    if (!result.rows.length) {
      throw new Error(
        result.errors[0]?.reason || 'No letters were found. Expected columns: Timestamp, Message, Session ID.'
      );
    }

    state.importRows = result.rows;
    previewImport(result);
    els.importStart.disabled = false;

    if (result.errors.length) {
      els.importStatus.className = 'import-status warning';
      els.importStatus.textContent = `${result.errors.length} row${
        result.errors.length === 1 ? '' : 's'
      } could not be read (see below).`;
    }
  } catch (error) {
    els.importPreview.innerHTML = '';
    els.importStatus.className = 'import-status error';
    els.importStatus.textContent = error.message;
  }
}

async function runImport() {
  const rows = state.importRows;
  if (!rows || !rows.length) return;

  els.importStart.disabled = true;
  setBusy(els.importStart, true, 'Importing…');

  const chunkSize = 500;
  const totals = { imported: 0, duplicates: 0, skipped: 0, invalid: 0 };

  try {
    for (let start = 0; start < rows.length; start += chunkSize) {
      const chunk = rows.slice(start, start + chunkSize);
      const result = await api('/api/import', { method: 'POST', body: { rows: chunk } });

      totals.imported += result.imported || 0;
      totals.duplicates += result.duplicates || 0;
      totals.skipped += result.skipped || 0;
      totals.invalid += result.invalid || 0;

      const done = Math.min(rows.length, start + chunk.length);
      els.importProgress.textContent = `Imported ${done.toLocaleString()} of ${rows.length.toLocaleString()}…`;
    }

    els.importProgress.textContent = '';
    els.importStatus.className = 'import-status success';
    els.importStatus.textContent = `${totals.imported.toLocaleString()} letters imported${
      totals.duplicates ? ` · ${totals.duplicates} already there` : ''
    }.`;
    toast('Import finished.', 'success');

    setTimeout(async () => {
      closeImport();
      await Promise.all([loadStats(), loadMessages({ reset: true })]);
    }, 900);
  } catch (error) {
    els.importStatus.className = 'import-status error';
    els.importStatus.textContent = error.message || 'The import stopped. Try again.';
    setBusy(els.importStart, false);
  }
}

/* ------------------------------------------------------------------ */
/* Events                                                             */
/* ------------------------------------------------------------------ */

function wireEvents() {
  $('#refreshBtn').addEventListener('click', () => {
    Promise.all([loadStats(), loadMessages({ reset: true })]);
  });

  $('#copyLinkBtn').addEventListener('click', async () => {
    const ok = await copyText(`${location.origin}/${state.user.username}`);
    toast(ok ? 'Your link is copied.' : 'Could not copy the link.', ok ? 'success' : 'error');
  });

  wireLogout($('#logoutBtn'));

  let searchTimer = null;
  els.search.addEventListener('input', (event) => {
    clearTimeout(searchTimer);
    const value = event.target.value;
    searchTimer = setTimeout(() => {
      state.query = value.trim();
      loadMessages({ reset: true });
    }, 350);
  });

  els.sort.addEventListener('change', () => {
    state.sort = els.sort.value;
    loadMessages({ reset: true });
  });

  els.filter.addEventListener('change', () => {
    state.filter = els.filter.value;
    loadMessages({ reset: true });
  });

  els.loadMore.addEventListener('click', () => loadMessages({ reset: false }));

  $('#closeModal').addEventListener('click', closeLetter);
  els.modal.addEventListener('click', (event) => {
    if (event.target === els.modal) closeLetter();
  });

  $('#copyBtn').addEventListener('click', async () => {
    if (!state.currentLetter) return;
    const ok = await copyText(state.currentLetter.body);
    toast(ok ? 'Letter copied.' : 'Could not copy.', ok ? 'success' : 'error');
  });

  $('#saveBtn').addEventListener('click', saveAsImage);
  $('#shareBtn').addEventListener('click', shareLetter);
  els.archiveBtn.addEventListener('click', toggleArchive);
  els.deleteBtn.addEventListener('click', deleteLetter);

  $('#importBtn').addEventListener('click', openImport);
  $('#closeImport').addEventListener('click', closeImport);
  $('#cancelImport').addEventListener('click', closeImport);
  els.importModal.addEventListener('click', (event) => {
    if (event.target === els.importModal) closeImport();
  });

  els.importFile.addEventListener('change', () => handleFile(els.importFile.files?.[0]));
  els.importStart.addEventListener('click', runImport);

  if (els.importDrop) {
    ['dragenter', 'dragover'].forEach((type) => {
      els.importDrop.addEventListener(type, (event) => {
        event.preventDefault();
        els.importDrop.classList.add('dragover');
      });
    });
    ['dragleave', 'dragend'].forEach((type) => {
      els.importDrop.addEventListener(type, () => els.importDrop.classList.remove('dragover'));
    });
    els.importDrop.addEventListener('drop', (event) => {
      event.preventDefault();
      els.importDrop.classList.remove('dragover');
      const file = event.dataTransfer?.files?.[0];
      if (file) handleFile(file);
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (els.modal.classList.contains('show')) closeLetter();
    else if (els.importModal.classList.contains('show')) closeImport();
  });
}

boot();
