// Timer kuis + sinyal anti-contek. Server tetap jadi penentu: jawaban yang terlambat dihitung salah.
(() => {
  const box = document.querySelector('.quiz');
  const form = document.getElementById('quiz-form');
  if (!box || !form) return;

  const limit = Number(box.dataset.limit);
  const deadline = Date.now() + Number(box.dataset.remaining) * 1000;
  const timerEl = document.getElementById('timer');
  const bar = document.getElementById('bar');
  let submitted = false;

  const tick = () => {
    const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    timerEl.textContent = left;
    bar.style.width = `${(left / limit) * 100}%`;
    box.classList.toggle('hurry', left <= Math.min(10, limit / 4));
    if (left <= 0 && !submitted) {
      // Waktu habis: kirim apa pun yang ada agar lanjut ke soal berikutnya.
      submitted = true;
      form.querySelectorAll('[required]').forEach((el) => el.removeAttribute('required'));
      form.submit();
      return;
    }
    if (left > 0) setTimeout(tick, 250);
  };
  tick();

  form.addEventListener('submit', () => { submitted = true; });

  const count = (name) => { const el = form.elements[name]; el.value = String(Number(el.value) + 1); };
  for (const ev of ['paste', 'drop']) {
    form.addEventListener(ev, (e) => { e.preventDefault(); count('paste_attempts'); });
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) count('tab_switches'); });
})();
