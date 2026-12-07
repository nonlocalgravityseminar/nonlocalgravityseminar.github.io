(() => {
  'use strict';

  const SESSION_KEY = 'nonlocal-seminar-timezone-session';
  const LEGACY_KEY = 'nonlocal-seminar-timezone';
  const AUTO = 'auto';
  const CITY_LABELS = {'Asia/Shanghai': 'Beijing'};
  const CURATED = [
    'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Zurich',
    'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
    'Asia/Shanghai', 'Asia/Tokyo', 'Asia/Kolkata', 'Asia/Singapore',
    'Australia/Sydney', 'Pacific/Auckland'
  ];

  const selects = Array.from(document.querySelectorAll('select[data-timezone]'));
  if (!selects.length) return;
  const times = Array.from(document.querySelectorAll('.talk-time[data-start]'));
  const nextTalks = Array.from(document.querySelectorAll('[data-next-talk]'));
  let language = document.documentElement.lang.toLowerCase().startsWith('zh') ? 'zh' : 'en';

  // Older builds kept a manual choice forever in localStorage. Drop it so
  // everyone returns to automatic detection after this update.
  try {
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    // Storage can be unavailable.
  }

  function supported(value) {
    if (!value) return false;
    try {
      new Intl.DateTimeFormat('en', {timeZone: value});
      return true;
    } catch {
      return false;
    }
  }

  function detectedZone() {
    try {
      const value = Intl.DateTimeFormat().resolvedOptions().timeZone;
      return supported(value) ? value : 'UTC';
    } catch {
      return 'UTC';
    }
  }

  function clearSession() {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // Storage can be unavailable.
    }
  }

  let detected = detectedZone();
  let manual = null;
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved && supported(saved.zone)) {
        manual = saved.zone;
      } else {
        clearSession();
      }
    }
  } catch {
    clearSession();
  }
  let zone = manual || detected;

  function label(value) {
    if (value === 'UTC') return 'UTC';
    const city = CITY_LABELS[value] || value.split('/').pop().replace(/_/g, ' ');
    return city + ' (' + value + ')';
  }

  function populate() {
    const zones = [];
    const add = value => {
      if (value && !zones.includes(value)) zones.push(value);
    };
    add(manual);
    add(detected);
    add('UTC');
    CURATED.forEach(add);
    for (const select of selects) {
      const options = [];
      const automatic = document.createElement('option');
      automatic.value = AUTO;
      automatic.textContent = language === 'zh'
        ? '自动 — ' + label(detected)
        : 'Auto — ' + label(detected);
      options.push(automatic);
      for (const value of zones) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label(value);
        options.push(option);
      }
      select.replaceChildren(...options);
      select.value = manual || AUTO;
    }
  }

  function locale() {
    return language === 'zh' ? 'zh-CN' : 'en-US';
  }

  function format(date, options) {
    return new Intl.DateTimeFormat(locale(), Object.assign({timeZone: zone}, options)).format(date);
  }

  function zoneName(date) {
    const parts = new Intl.DateTimeFormat(locale(), {
      timeZone: zone, timeZoneName: 'short', hour: '2-digit'
    }).formatToParts(date);
    const found = parts.find(part => part.type === 'timeZoneName');
    return found ? found.value : '';
  }

  function renderNext() {
    for (const element of nextTalks) {
      const startValue = element.dataset.start;
      if (!startValue) continue;
      const start = new Date(startValue);
      const end = new Date(element.dataset.end);
      if (Number.isNaN(start.getTime())) continue;

      let timeText = format(start, {hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
      if (!Number.isNaN(end.getTime())) {
        timeText += '–' + format(end, {hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
      }
      const abbreviation = zoneName(start);
      if (abbreviation) timeText += ' ' + abbreviation;

      const dateNode = element.querySelector('[data-next-date]');
      const timeNode = element.querySelector('[data-next-time]');
      if (dateNode || timeNode) {
        if (dateNode) {
          dateNode.textContent = format(start, {
            weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'
          });
        }
        if (timeNode) timeNode.textContent = timeText;
      } else {
        const compactDate = format(start, {day: 'numeric', month: 'short'});
        element.textContent = compactDate + ' · ' + timeText;
      }
      element.title = zone;
    }
  }

  function render() {
    for (const element of times) {
      const start = new Date(element.dataset.start);
      const end = new Date(element.dataset.end);
      if (Number.isNaN(start.getTime())) continue;

      let text = format(start, {hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
      if (!Number.isNaN(end.getTime())) {
        text += '–' + format(end, {hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
      }
      const abbreviation = zoneName(start);
      element.textContent = abbreviation ? text + ' ' + abbreviation : text;
      element.title = zone;

      const container = element.closest('.when');
      const day = container && container.querySelector('.date-day');
      const month = container && container.querySelector('.date-month');
      if (day) {
        const parts = new Intl.DateTimeFormat(locale(), {
          timeZone: zone, day: 'numeric'
        }).formatToParts(start);
        const value = parts.find(part => part.type === 'day');
        day.textContent = value ? value.value : format(start, {day: 'numeric'});
      }
      if (month) month.textContent = format(start, {month: 'short', year: 'numeric'});
    }
    renderNext();
    for (const select of selects) select.value = manual || AUTO;
  }

  function backToAutomatic() {
    manual = null;
    clearSession();
    detected = detectedZone();
    zone = detected;
  }

  function refreshDetection() {
    const next = detectedZone();
    if (next === detected) return;
    detected = next;
    zone = manual || detected;
    populate();
    render();
  }

  function apply(value) {
    if (value === AUTO) {
      backToAutomatic();
    } else if (supported(value)) {
      manual = value;
      zone = value;
      try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify({zone: value}));
      } catch {
        // Storage can be unavailable; the choice still applies to this page.
      }
    } else {
      return;
    }
    populate();
    render();
  }

  for (const select of selects) {
    select.addEventListener('change', () => apply(select.value));
  }

  document.addEventListener('seminar:language', event => {
    language = event.detail.language === 'zh' ? 'zh' : 'en';
    populate();
    render();
  });

  window.addEventListener('focus', refreshDetection);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshDetection();
  });

  populate();
  render();
})();
