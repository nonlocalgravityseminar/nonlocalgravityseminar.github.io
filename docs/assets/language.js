(() => {
  'use strict';

  const preference = 'nonlocal-seminar-language';
  const SESSION_KEY = 'nonlocal-seminar-language-session';

  // Previous versions stored a manual choice forever in a cookie/localStorage.
  // Clear it so the interface follows the visitor's system language on load.
  try {
    localStorage.removeItem(preference);
  } catch { /* Storage can be unavailable. */ }
  try {
    document.cookie = preference + '=; Path=/; Max-Age=0; SameSite=Lax';
  } catch { /* Cookies can be unavailable for local files. */ }

  function systemLanguage() {
    try {
      const list = navigator.languages && navigator.languages.length
        ? navigator.languages
        : [navigator.language || ''];
      const primary = String(list[0] || '').toLowerCase();
      return primary.startsWith('zh') ? 'zh' : 'en';
    } catch {
      return 'en';
    }
  }
  const messages = new Map(Object.entries({
    'Talk saved. The public schedule is up to date.': '已保存，首页的报告安排已更新。',
    'This talk could not be found.': '找不到这场报告。',
    'Reopen the admin page to continue.': '请重新打开管理页后继续。',
    'Too many sign-in attempts. Please try again in a few minutes.': '登录尝试次数过多，请稍后再试。',
    'Sign-in failed. Check your administrator password.': '登录失败，请核对管理员密码。',
    'This talk was updated in another window. Copy your changes before reopening the latest version.': '这场报告已在另一窗口更新。请复制你的改动，再打开最新版本。',
    'Check the form and try again.': '请检查表单后重试。',
    'The talk could not be saved. Check that the website folder is writable, then try again.': '保存失败。请检查网站文件夹的写入权限后重试。',
    'The schedule data is incomplete. Check index.html before saving.': '报告数据不完整，请检查 index.html 后再保存。',
    'Enter one citation per line. To include a link, use “Citation | https://example.org/paper”.': '每行填写一条文献。附链接时请使用“引文 | https://example.org/paper”的格式。',
    'One of the fields has an invalid value or exceeds its length limit.': '某个字段的格式不正确或内容过长。',
    'Remove non-printing characters from the field.': '请删除字段中无法显示的字符。',
    'Enter a talk title and speaker.': '请填写报告题目和报告人。',
    'Choose Upcoming talks or Past talks.': '请选择近期报告或往期报告。',
    'Enter a valid date in YYYY-MM-DD format.': '请填写有效日期，格式为 YYYY-MM-DD。',
    'Enter both times in HH:MM format or leave both blank.': '请同时填写开始和结束时间，格式为 HH:MM，或同时留空。',
    'The end time must be later on the same day.': '结束时间应晚于同一天的开始时间。',
    'Enter UTC or a UTC offset such as UTC+08:00.': '请填写 UTC 或 UTC 偏移量，例如 UTC+08:00。',
    'Reopen the new talk form before saving.': '请重新打开新增报告表单后保存。',
    'Enter your name and email address.': '请填写姓名和邮箱。',
    'Enter a name of up to 100 characters.': '请填写姓名，最多 100 个字符。',
    'Enter a valid email address.': '请填写有效的邮箱地址。',
    'Registration could not be saved. Please try again later.': '暂时无法保存报名，请稍后再试。',
    'Please submit the form from this website.': '请通过本网站的表单提交。',
    'Please use the registration form.': '请使用报名表单。',
    'The form is empty or too long.': '表单为空或内容过长。'
  }));

  const text = new Map();
  const attributes = [];
  const stableLabels = [
    'h1', 'h2', '.site-description',
    'p.note:not([role])', 'p.field-hint', 'p.note:not([role]) > span', 'p.field-hint > span'
  ].join(', ');

  function registerText(node, en, zh, reserveSpace) {
    let label = text.get(node);
    if (!label) {
      label = {visible: node};
      if (reserveSpace) {
        // Both translations share a grid cell. Only the active text is accessible.
        label.visible = document.createElement('span');
        label.visible.className = 'ui-visible';
        label.measure = document.createElement('span');
        label.measure.className = 'ui-measure';
        label.measure.setAttribute('aria-hidden', 'true');
        node.classList.add('ui-footprint');
        node.replaceChildren(label.visible, label.measure);
      }
      text.set(node, label);
    }
    label.en = en;
    label.zh = zh;
    return label;
  }

  function displayText(label, language) {
    if (label.visible.textContent !== label[language]) label.visible.textContent = label[language];
    if (label.measure) {
      const alternate = language === 'en' ? 'zh' : 'en';
      label.measure.lang = alternate === 'zh' ? 'zh-CN' : 'en';
      label.measure.dataset.copy = label[alternate];
    }
  }

  for (const node of document.querySelectorAll('[data-zh]')) {
    registerText(node, node.textContent, node.dataset.zh, node.matches(stableLabels));
  }
  for (const node of document.querySelectorAll('[data-ui-message]')) {
    const en = node.textContent;
    registerText(node, en, messages.get(en) || en, true);
  }
  for (const name of ['aria-label', 'content', 'placeholder']) {
    for (const node of document.querySelectorAll('[data-zh-' + name + ']')) {
      attributes.push({node, name, en: node.getAttribute(name), zh: node.getAttribute('data-zh-' + name)});
    }
  }

  function savedLanguage() {
    if (location.protocol === 'file:') {
      const parameter = new URL(location.href).searchParams.get('ui');
      if (parameter === 'en' || parameter === 'zh') return parameter;
    }
    try {
      const value = sessionStorage.getItem(SESSION_KEY);
      if (value === 'en' || value === 'zh') return value;
    } catch { /* Storage can be unavailable in private browsing. */ }
    return systemLanguage();
  }

  let current;
  function display(language) {
    current = language;
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
    for (const label of text.values()) displayText(label, language);
    for (const item of attributes) item.node.setAttribute(item.name, item[language]);
    for (const button of document.querySelectorAll('button[data-lang]')) {
      button.setAttribute('aria-pressed', String(button.dataset.lang === language));
    }
    if (location.protocol === 'file:') {
      // File origins need not share storage. Carry the preference on navigation links.
      for (const link of document.querySelectorAll('header a[href], footer a[href]')) {
        const url = new URL(link.href);
        if (url.protocol === 'file:' && url.pathname !== location.pathname) {
          url.searchParams.set('ui', language);
          link.href = url.href;
        }
      }
    }
    document.dispatchEvent(new CustomEvent('seminar:language', {detail: {language}}));
  }

  for (const button of document.querySelectorAll('button[data-lang]')) {
    button.addEventListener('click', () => {
      const language = button.dataset.lang;
      try { sessionStorage.setItem(SESSION_KEY, language); } catch { /* Private browsing. */ }
      if (location.protocol === 'file:') {
        const url = new URL(location.href);
        url.searchParams.set('ui', language);
        try { history.replaceState(null, '', url); } catch { /* File origin. */ }
      }
      display(language);
    });
  }

  window.seminarLanguage = {
    setMessage(node, en, zh = messages.get(en) || en) {
      displayText(registerText(node, en, zh, true), current);
    }
  };
  display(savedLanguage());
  window.addEventListener('pageshow', event => {
    if (event.persisted) display(savedLanguage());
  });
})();
