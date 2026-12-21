// Show only the fields relevant to the selected question type.
(() => {
  const kind = document.getElementById('kind');
  if (!kind) return;
  const sync = () => {
    document.querySelectorAll('[data-for]').forEach((el) => { el.hidden = el.dataset.for !== kind.value; });
  };
  kind.addEventListener('change', sync);
  sync();
})();
