// Theme boot + toggle. Classic script, loaded in <head> before CSS so the
// first paint is already the right colour.
(function () {
  var KEY = 'urochithi-theme';
  var root = document.documentElement;
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function stored() {
    try {
      return localStorage.getItem(KEY);
    } catch (error) {
      return null;
    }
  }

  function resolve() {
    var value = stored();
    if (value === 'light' || value === 'dark') return value;
    return media && media.matches ? 'dark' : 'light';
  }

  function syncLabels(theme) {
    var buttons = document.querySelectorAll('[data-theme-toggle]');
    var next = theme === 'dark' ? 'light' : 'dark';

    for (var i = 0; i < buttons.length; i += 1) {
      buttons[i].setAttribute('aria-label', 'Switch to ' + next + ' mode');
      buttons[i].setAttribute('title', 'Switch to ' + next + ' mode');
      buttons[i].setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
    }
  }

  function apply(theme, persist) {
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;

    if (persist) {
      try {
        localStorage.setItem(KEY, theme);
      } catch (error) {
        // Private mode; the choice lasts for this page only.
      }
    }

    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#14100d' : '#f4f1e8');

    syncLabels(theme);
  }

  // ?theme=dark is useful for screenshots and for sharing a one-off view;
  // it does not overwrite the saved preference.
  var forced = new URLSearchParams(location.search).get('theme');
  if (forced === 'light' || forced === 'dark') {
    apply(forced, false);
  } else {
    apply(resolve(), false);
  }

  document.addEventListener('click', function (event) {
    var button = event.target && event.target.closest
      ? event.target.closest('[data-theme-toggle]')
      : null;
    if (!button) return;

    event.preventDefault();
    var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    apply(next, true);
  });

  document.addEventListener('DOMContentLoaded', function () {
    apply(root.getAttribute('data-theme') || resolve(), false);
  });

  if (media && media.addEventListener) {
    media.addEventListener('change', function (event) {
      if (!stored()) apply(event.matches ? 'dark' : 'light', false);
    });
  }
})();
