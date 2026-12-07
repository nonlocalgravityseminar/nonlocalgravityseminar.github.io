(() => {
  'use strict';

  const input = document.getElementById('participant-search');
  if (!input) return;
  const cards = Array.from(document.querySelectorAll('.people .person'));
  const count = document.querySelector('[data-people-count]');
  const empty = document.querySelector('[data-participant-empty]');

  const apply = () => {
    const query = input.value.trim().toLocaleLowerCase();
    let shown = 0;
    for (const card of cards) {
      const match = !query || card.textContent.toLocaleLowerCase().includes(query);
      card.hidden = !match;
      if (match) shown += 1;
    }
    if (count) count.textContent = String(shown);
    if (empty) empty.hidden = shown > 0;
  };

  input.addEventListener('input', apply);
  apply();
})();
