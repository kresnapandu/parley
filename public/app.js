// Confirmation for risky forms (CSP forbids inline handlers).
document.addEventListener('submit', (e) => {
  const msg = e.target.getAttribute?.('data-confirm');
  if (msg && !window.confirm(msg)) e.preventDefault();
});
