// Show the real host in the claim form instead of a hardcoded domain.
const host = location.host;
for (const node of document.querySelectorAll('[data-site-prefix]')) {
  node.textContent = `${host}/`;
}
