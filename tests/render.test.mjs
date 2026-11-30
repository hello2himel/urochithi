import test from 'node:test';
import assert from 'node:assert/strict';

import {
  renderError,
  renderLetterPage,
  renderNotFound
} from '../netlify/lib/render.mjs';

const origin = 'https://urochithi.test';

function user(overrides = {}) {
  return {
    username: 'samin',
    display_name: 'Samin',
    bio: 'Write to me.',
    avatar_emoji: '✉️',
    accepting_messages: true,
    ...overrides
  };
}

test('letter page renders the username, canonical URL, and OG tags', () => {
  const html = renderLetterPage(user(), { origin });

  assert.match(html, /to: @samin/);
  assert.ok(!html.includes('for Samin'), 'same name as handle is not repeated');
  assert.match(html, /https:\/\/urochithi\.test\/samin/);
  assert.match(html, /Send @samin an anonymous letter/);
  assert.match(html, /id="anonForm"/);
  assert.match(html, /class="postage-stamp"/);
  assert.match(html, /href="\/signup"/);
  assert.match(html, /id="sentModal"/);
  assert.match(html, /noindex/);
  assert.match(html, /og:image/);
});

test('user-controlled values are escaped everywhere', () => {
  const html = renderLetterPage(
    user({
      username: 'samin',
      display_name: '</script><script>alert(1)</script>',
      bio: '<b>hi</b>'
    }),
    { origin }
  );

  assert.ok(!html.includes('</script><script>alert(1)</script>'));
  assert.ok(!html.includes('<b>hi</b>'));
  assert.match(html, /&lt;\/script&gt;/);
  assert.match(html, /&lt;b&gt;hi&lt;\/b&gt;/);
});

test('a different display name is shown beside the handle', () => {
  const html = renderLetterPage(user({ display_name: 'Samin Ahmed' }), { origin });
  assert.match(html, /for Samin Ahmed/);
  assert.match(html, /to: @samin/);
});

test('a closed letterbox hides the form', () => {
  const html = renderLetterPage(user({ accepting_messages: false }), { origin });
  assert.match(html, /resting/);
  assert.ok(!html.includes('id="anonForm"'));
  assert.ok(!html.includes('id="sentModal"'));
});

test('unknown links get a claim call-to-action and a 404 status', () => {
  const result = renderNotFound({ origin, username: 'unclaimed', available: true });

  assert.equal(result.status, 404);
  assert.match(result.html, /No letterbox here/);
  assert.match(result.html, /\/signup\?u=unclaimed/);
});

test('error page is human-readable HTML', () => {
  const html = renderError(origin);
  assert.match(html, /The ink spilled/);
  assert.match(html, /Back home/);
});
