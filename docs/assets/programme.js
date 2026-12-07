(() => {
  'use strict';

  const button = document.querySelector('[data-programme-archive-toggle]');
  const section = document.getElementById('archive');
  if (!button || !section) return;

  const setArchive = (open, scroll) => {
    button.setAttribute('aria-expanded', String(open));
    section.hidden = !open;
    if (open && scroll) {
      requestAnimationFrame(() => section.scrollIntoView({block: 'start'}));
    }
  };

  button.addEventListener('click', () => {
    setArchive(section.hidden, false);
  });

  const search = document.getElementById('archive-search');
  const empty = document.querySelector('[data-archive-empty]');
  const pagination = section.querySelector('[data-archive-pagination]');
  const pageButtons = Array.from(section.querySelectorAll('[data-page]'));
  const cards = Array.from(section.querySelectorAll('.talk'));
  const pageSize = 5;
  let page = 1;

  const apply = () => {
    const query = search ? search.value.trim().toLocaleLowerCase() : '';
    const matches = cards.filter(card => !query || card.textContent.toLocaleLowerCase().includes(query));
    const pageCount = Math.ceil(matches.length / pageSize);
    if (page > pageCount) page = Math.max(1, pageCount);

    cards.forEach(card => { card.hidden = true; });
    matches.slice((page - 1) * pageSize, page * pageSize).forEach(card => { card.hidden = false; });

    if (empty) empty.hidden = matches.length > 0;
    if (pagination) pagination.hidden = pageCount <= 1;
    for (const pageButton of pageButtons) {
      const number = Number(pageButton.dataset.page);
      pageButton.hidden = number > pageCount;
      if (number === page) {
        pageButton.setAttribute('aria-current', 'page');
      } else {
        pageButton.removeAttribute('aria-current');
      }
    }
  };

  if (search) {
    search.addEventListener('input', () => {
      page = 1;
      apply();
    });
  }
  for (const pageButton of pageButtons) {
    pageButton.addEventListener('click', () => {
      page = Number(pageButton.dataset.page);
      apply();
      section.scrollIntoView({block: 'start'});
    });
  }
  apply();

  if (location.hash === '#archive') {
    setArchive(true, true);
  }
  window.addEventListener('hashchange', () => {
    if (location.hash === '#archive') setArchive(true, true);
  });
})();
