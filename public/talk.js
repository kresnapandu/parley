// Tarik giliran baru setiap beberapa detik selama rembuk masih berjalan.
(() => {
  const list = document.getElementById('transcript');
  if (!list || list.dataset.status !== 'active') return;
  let count = Number(list.dataset.count);
  const id = list.dataset.talk;

  const poll = async () => {
    try {
      const r = await fetch(`/api/talks/${id}?after=${count}`, { credentials: 'same-origin' });
      if (!r.ok) return;
      const data = await r.json();
      if (data.count > count) {
        list.insertAdjacentHTML('beforeend', data.html);
        count = data.count;
        document.getElementById('empty')?.remove();
        list.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      if (data.status !== 'active') { window.location.reload(); return; }
    } catch { /* coba lagi di putaran berikutnya */ }
    setTimeout(poll, 4000);
  };
  setTimeout(poll, 4000);
})();
