(() => {
  'use strict';

  const configNode = document.getElementById('admin-config');
  if (!configNode) return;
  const config = JSON.parse(configNode.textContent);
  const API = config.apiBase || 'https://api.github.com';
  const TOKEN_KEY = 'nonlocal-admin-token';

  const elements = {
    loginPanel: document.getElementById('login-panel'),
    panel: document.getElementById('admin-panel'),
    tokenForm: document.getElementById('token-form'),
    tokenInput: document.getElementById('admin-token'),
    loginStatus: document.getElementById('login-status'),
    user: document.getElementById('admin-user'),
    refresh: document.getElementById('refresh'),
    signout: document.getElementById('signout'),
    tabs: document.querySelector('.admin-tabs'),
    status: document.getElementById('admin-status'),
    submissions: document.getElementById('submissions'),
    managePanel: document.getElementById('manage-panel'),
    contentPanel: document.getElementById('content-panel'),
    setup: document.getElementById('admin-setup'),
    demoLink: document.getElementById('admin-demo-link')
  };
  if (!elements.tokenForm) return;

  let token = '';
  let user = '';
  let entries = [];
  let seminar = null;
  let activeTab = 'registration';
  const demoMode = new URLSearchParams(location.search).get('demo') === '1';
  let language = document.documentElement.lang.toLowerCase().startsWith('zh') ? 'zh' : 'en';

  const ready = Boolean(config.siteRepo && config.dataRepo);

  function t(english, chinese) {
    return language === 'zh' ? chinese : english;
  }

  function locale() {
    return language === 'zh' ? 'zh-CN' : 'en-US';
  }

  function setLoginStatus(text, kind) {
    if (!elements.loginStatus) return;
    elements.loginStatus.textContent = text || '';
    elements.loginStatus.classList.toggle('error', kind === 'error');
    elements.loginStatus.classList.toggle('success', kind === 'success');
  }

  function setStatus(text, kind) {
    if (!elements.status) return;
    elements.status.textContent = text || '';
    elements.status.classList.toggle('error', kind === 'error');
    elements.status.classList.toggle('success', kind === 'success');
  }

  const WEEKDAYS = [
    ['Monday', 'Monday', '周一'],
    ['Tuesday', 'Tuesday', '周二'],
    ['Wednesday', 'Wednesday', '周三'],
    ['Thursday', 'Thursday', '周四'],
    ['Friday', 'Friday', '周五'],
    ['Saturday', 'Saturday', '周六'],
    ['Sunday', 'Sunday', '周日']
  ];

  function weekdayInfo(value) {
    return WEEKDAYS.find(item => item[0] === value) || WEEKDAYS[4];
  }

  function scheduleText(day, start, end, programme) {
    const info = weekdayInfo(day);
    const plural = info[1] + 's';
    const en = programme
      ? `Talks are usually held online on ${plural}, ${start}–${end} UTC, and consist of a 50-minute talk followed by Q&A.`
      : `Talks are usually held online on ${plural}, ${start}–${end} UTC.`;
    const zh = programme
      ? `报告通常每${info[2]} ${start}–${end} UTC 在线举行，每场 50 分钟报告加问答。`
      : `报告通常每${info[2]} ${start}–${end} UTC 在线举行。`;
    return [en, zh];
  }

  function siteDefaultTime() {
    return (seminar && seminar.site && seminar.site.defaultTalkTime)
      || {start: '12:00', end: '13:00', timezone: 'UTC'};
  }

  function updateUserLabel() {
    if (elements.user) {
      elements.user.textContent = user ? t('Signed in as ', '已登录：') + user : '';
    }
  }

  function errorText(error) {
    if (error.status === 401) {
      return t('GitHub rejected the token. Check that it is valid and has not expired.',
               'GitHub 拒绝了该 token，请检查是否有效或已过期。');
    }
    if (error.status === 403) {
      return t('GitHub denied the request. Check the token permissions and the API rate limit.',
               'GitHub 拒绝了请求，请检查 token 权限和 API 限额。');
    }
    if (error.status === 404) {
      return t('Repository not found, or the token cannot access it.',
               '找不到仓库，或 token 无权访问。');
    }
    if (error.status === 409 || error.status === 422) {
      return t('The data file changed while approving. Refresh and try again.',
               '审核期间数据文件已变化，请刷新后重试。');
    }
    return t('GitHub request failed.', 'GitHub 请求失败。') +
      (error.message ? ' (' + error.message + ')' : '');
  }

  async function gh(path, options = {}) {
    const headers = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(API + path, {
      method: options.method || 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    });
    if (!response.ok) {
      let message = '';
      try {
        message = (await response.json()).message || '';
      } catch {
        // The error message is optional.
      }
      const error = new Error(message || 'HTTP ' + response.status);
      error.status = response.status;
      throw error;
    }
    if (response.status === 204) return null;
    return response.json();
  }

  function decodeBase64(value) {
    const binary = atob(value.replace(/\s/g, ''));
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  function encodeBase64(value) {
    const bytes = new TextEncoder().encode(value);
    let binary = '';
    for (let index = 0; index < bytes.length; index += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
    }
    return btoa(binary);
  }

  function parseSubmission(issue) {
    const match = (issue.body || '').match(/<!--\s*nonlocal-submission:\s*([A-Za-z0-9+/=]+)\s*-->/);
    if (!match) return null;
    try {
      const submission = JSON.parse(decodeBase64(match[1]));
      if (submission && (submission.type === 'registration' || submission.type === 'talk')) {
        return submission;
      }
    } catch {
      // Fall through to the unreadable card.
    }
    return null;
  }

  function formatDate(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    try {
      return new Intl.DateTimeFormat(locale(), {dateStyle: 'medium', timeStyle: 'short'}).format(date);
    } catch {
      return date.toISOString();
    }
  }

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function detail(list, label, value, options = {}) {
    if (!value && !options.always) return;
    const row = node('div', 'submission-field');
    row.append(node('dt', '', label));
    const cell = node('dd', '');
    if (options.email && value) {
      const link = node('a', '', value);
      link.href = 'mailto:' + value;
      cell.append(link);
    } else {
      cell.textContent = value || '—';
    }
    row.append(cell);
    list.append(row);
  }

  let fieldCounter = 0;

  function scheduleField(label, input) {
    const wrapper = node('div', 'schedule-field');
    const labelNode = node('label', '', label);
    fieldCounter += 1;
    const id = 'schedule-' + input.dataset.name + '-' + fieldCounter;
    labelNode.htmlFor = id;
    input.id = id;
    wrapper.append(labelNode, input);
    return wrapper;
  }

  function makeInput(type, name, value, extra = {}) {
    const input = document.createElement('input');
    input.type = type;
    input.value = value || '';
    input.dataset.name = name;
    input.className = 'schedule-input';
    Object.assign(input, extra);
    return input;
  }

  function renderRegistration(entry) {
    const submission = entry.submission;
    const card = node('article', 'submission');
    card.dataset.number = String(entry.issue.number);
    const head = node('header', 'submission-head');
    head.append(node('h3', '', submission.name || t('Registration', '报名')),
                node('span', 'submission-badge', t('Registration', '报名')));
    card.append(head);

    const list = node('dl', 'submission-details');
    detail(list, t('Name', '姓名'), submission.name);
    detail(list, t('Email', '邮箱'), submission.email, {email: true});
    detail(list, t('Affiliation', '单位'), submission.affiliation);
    detail(list, t('Public list', '公开名单'), submission.public ? t('Yes', '是') : t('No', '否'), {always: true});
    detail(list, t('Submitted', '提交时间'), formatDate(entry.issue.created_at));
    card.append(list);

    const actions = node('div', 'submission-actions');
    const approve = node('button', '', submission.public
      ? t('Approve & publish', '通过并发布')
      : t('Approve (keep private)', '通过（不公开）'));
    approve.type = 'button';
    approve.dataset.action = 'approve';
    const reject = node('button', 'secondary', t('Reject', '拒绝'));
    reject.type = 'button';
    reject.dataset.action = 'reject';
    actions.append(approve, reject);
    if (demoMode) {
      approve.disabled = true;
      reject.disabled = true;
    }
    card.append(actions);
    return card;
  }

  function renderTalk(entry) {
    const submission = entry.submission;
    const card = node('article', 'submission');
    card.dataset.number = String(entry.issue.number);
    const head = node('header', 'submission-head');
    head.append(node('h3', '', submission.title || t('Talk proposal', '报告提案')),
                node('span', 'submission-badge', t('Talk proposal', '报告提案')));
    card.append(head);

    const list = node('dl', 'submission-details');
    detail(list, t('Speaker', '报告人'), submission.speaker);
    detail(list, t('Email', '邮箱'), submission.email, {email: true});
    detail(list, t('Affiliation', '单位'), submission.affiliation);
    detail(list, t('Preferred date', '期望日期'), submission.preferredDate);
    detail(list, t('Submitted', '提交时间'), formatDate(entry.issue.created_at));
    card.append(list);

    if (submission.abstract) {
      card.append(node('h4', '', t('Abstract', '摘要')),
                  node('p', 'submission-abstract', submission.abstract));
    }
    if (submission.references) {
      card.append(node('h4', '', t('References', '参考文献')),
                  node('pre', 'submission-references', submission.references));
    }
    if (submission.notes) {
      card.append(node('h4', '', t('Notes', '备注')),
                  node('p', 'submission-notes', submission.notes));
    }

    const defaults = siteDefaultTime();
    const schedule = node('div', 'schedule-fields');
    schedule.append(
      scheduleField(t('Date', '日期'), makeInput('date', 'date', submission.preferredDate || '', {required: true})),
      scheduleField(t('Start', '开始'), makeInput('time', 'start', defaults.start || '12:00')),
      scheduleField(t('End', '结束'), makeInput('time', 'end', defaults.end || '13:00')),

      scheduleField(t('Section', '栏目'), (() => {
        const select = document.createElement('select');
        select.dataset.name = 'section';
        select.className = 'schedule-input';
        for (const [value, label] of [['upcoming', t('Upcoming talks', '近期报告')],
                                      ['archive', t('Past talks', '往期报告')]]) {
          const option = document.createElement('option');
          option.value = value;
          option.textContent = label;
          select.append(option);
        }
        return select;
      })())
    );
    card.append(schedule);
    card.append(node('p', 'field-hint', t('Times are entered and stored in UTC.', '时间以 UTC 填写和保存。')));

    const actions = node('div', 'submission-actions');
    const approve = node('button', '', t('Approve & publish', '通过并发布'));
    approve.type = 'button';
    approve.dataset.action = 'approve';
    const reject = node('button', 'secondary', t('Reject', '拒绝'));
    reject.type = 'button';
    reject.dataset.action = 'reject';
    actions.append(approve, reject);
    if (demoMode) {
      approve.disabled = true;
      reject.disabled = true;
    }
    card.append(actions);
    return card;
  }

  function renderUnreadable(entry) {
    const card = node('article', 'submission');
    const head = node('header', 'submission-head');
    head.append(node('h3', '', t('Unreadable submission', '无法解析的提交')),
                node('span', 'submission-badge', t('Check on GitHub', '请在 GitHub 查看')));
    const link = node('a', '', t('Open issue #', '打开 Issue #') + entry.issue.number);
    link.href = 'https://github.com/' + config.dataRepo + '/issues/' + entry.issue.number;
    link.target = '_blank';
    link.rel = 'noopener';
    card.append(head, link);
    return card;
  }

  function render() {
    if (!elements.submissions) return;
    if (activeTab !== 'registration' && activeTab !== 'talk') return;
    const visible = entries.filter(entry => !entry.submission || entry.submission.type === activeTab);
    elements.submissions.replaceChildren();
    if (!visible.length) {
      elements.submissions.append(node('p', 'empty-state', t('No pending submissions.', '暂无待审核提交。')));
      return;
    }
    for (const entry of visible) {
      if (!entry.submission) {
        elements.submissions.append(renderUnreadable(entry));
      } else if (entry.submission.type === 'registration') {
        elements.submissions.append(renderRegistration(entry));
      } else {
        elements.submissions.append(renderTalk(entry));
      }
    }
  }

  async function loadIssues() {
    if (!elements.submissions) return;
    elements.submissions.replaceChildren(node('p', 'empty-state', t('Loading…', '正在加载…')));
    try {
      const issues = await gh('/repos/' + config.dataRepo + '/issues?state=open&per_page=100');
      entries = issues
        .filter(issue => !issue.pull_request)
        .filter(issue => (issue.title || '').startsWith('[Registration]') ||
                         (issue.title || '').startsWith('[Talk]'))
        .map(issue => ({issue, submission: parseSubmission(issue)}));
      render();
    } catch (error) {
      elements.submissions.replaceChildren();
      setStatus(errorText(error), 'error');
    }
  }

  function showPanel() {
    elements.loginPanel.hidden = true;
    elements.panel.hidden = false;
    updateUserLabel();
  }

  function showLogin() {
    elements.panel.hidden = true;
    elements.loginPanel.hidden = false;
  }

  async function start(value, persist) {
    token = value;
    setLoginStatus(t('Checking token…', '正在验证 token…'));
    try {
      const me = await gh('/user');
      await Promise.all([
        gh('/repos/' + config.dataRepo),
        gh('/repos/' + config.siteRepo)
      ]);
      user = me.login;
      if (persist) {
        try {
          sessionStorage.setItem(TOKEN_KEY, token);
        } catch {
          // Session storage can be unavailable.
        }
      }
      setLoginStatus('');
      showPanel();
      await loadIssues();
    } catch (error) {
      token = '';
      user = '';
      try {
        sessionStorage.removeItem(TOKEN_KEY);
      } catch {
        // Ignore.
      }
      showLogin();
      setLoginStatus(errorText(error), 'error');
    }
  }

  function parseReferences(value) {
    const references = [];
    for (const line of (value || '').split('\n')) {
      const text = line.trim();
      if (!text) continue;
      const separator = text.lastIndexOf('|');
      if (separator > 0) {
        const label = text.slice(0, separator).trim();
        const url = text.slice(separator + 1).trim();
        if (label && /^https?:\/\//i.test(url)) {
          references.push({text: label, url});
          continue;
        }
      }
      references.push({text, url: ''});
    }
    return references;
  }

  function nextTalkId(talks, day) {
    const used = new Set(talks.map(talk => talk.id));
    const base = 'talk-' + day;
    let id = base;
    let suffix = 2;
    while (used.has(id)) {
      id = base + '-' + suffix;
      suffix += 1;
    }
    return id;
  }

  async function updateSeminar(mutate, message) {
    const path = '/repos/' + config.siteRepo + '/contents/data/seminar.json';
    const file = await gh(path + '?ref=' + encodeURIComponent(config.branch || 'main'));
    const data = JSON.parse(decodeBase64(file.content));
    mutate(data);
    const content = encodeBase64(JSON.stringify(data, null, 2) + '\n');
    await gh(path, {
      method: 'PUT',
      body: {message, content, sha: file.sha, branch: config.branch || 'main'}
    });
  }


  async function loadSeminar() {
    const path = '/repos/' + config.siteRepo + '/contents/data/seminar.json?ref=' +
      encodeURIComponent(config.branch || 'main');
    const file = await gh(path);
    seminar = JSON.parse(decodeBase64(file.content));
  }

  function contentField(labelText, control) {
    const wrap = node('div', 'content-field');
    const label = node('label', '', labelText);
    fieldCounter += 1;
    control.id = 'admin-field-' + fieldCounter;
    label.htmlFor = control.id;
    wrap.append(label, control);
    return wrap;
  }

  function textArea(fieldName, value, rows) {
    const area = document.createElement('textarea');
    area.rows = rows || 3;
    area.value = value || '';
    area.dataset.field = fieldName;
    return area;
  }

  function textInput(fieldName, value, type = 'text') {
    const input = document.createElement('input');
    input.type = type;
    input.value = value || '';
    input.dataset.field = fieldName;
    return input;
  }

  function referencesText(references) {
    return (Array.isArray(references) ? references : [])
      .map(reference => reference.url ? reference.text + ' | ' + reference.url : reference.text)
      .join('\n');
  }

  function aboutRow(english = '', chinese = '') {
    const row = node('div', 'about-row');
    const englishArea = textArea('about-en', english, 4);
    englishArea.dataset.about = 'en';
    const chineseArea = textArea('about-zh', chinese, 4);
    chineseArea.dataset.about = 'zh';
    const remove = node('button', 'secondary', t('Remove', '删除'));
    remove.type = 'button';
    remove.addEventListener('click', () => row.remove());
    row.append(
      contentField(t('English', '英文'), englishArea),
      contentField('中文', chineseArea),
      remove
    );
    return row;
  }

  function organizerRow(person = {}) {
    const row = node('div', 'organizer-row');
    const email = textInput('organizer-email', person.email, 'email');
    email.placeholder = 'name@example.org';
    row.append(
      contentField(t('Name', '姓名'), textInput('organizer-name', person.name)),
      contentField(t('Affiliation (English)', '单位（英文）'), textInput('organizer-affiliation', person.affiliation)),
      contentField(t('Affiliation (Chinese)', '单位（中文）'), textInput('organizer-affiliationZh', person.affiliationZh)),
      contentField(t('Email (optional)', '邮箱（可选）'), email)
    );
    const remove = node('button', 'secondary', t('Remove', '删除'));
    remove.type = 'button';
    remove.addEventListener('click', () => row.remove());
    row.append(remove);
    return row;
  }

  function webmasterRow(person = {}) {
    const row = node('div', 'webmaster-row');
    const email = textInput('webmaster-email', person.email, 'email');
    email.placeholder = 'name@example.org';
    row.append(
      contentField(t('Name', '姓名'), textInput('webmaster-name', person.name)),
      contentField(t('Affiliation (English)', '单位（英文）'), textInput('webmaster-affiliation', person.affiliation)),
      contentField(t('Affiliation (Chinese)', '单位（中文）'), textInput('webmaster-affiliationZh', person.affiliationZh)),
      contentField(t('Role (English)', '角色（英文）'), textInput('webmaster-role', person.role)),
      contentField(t('Role (Chinese)', '角色（中文）'), textInput('webmaster-roleZh', person.roleZh)),
      contentField(t('Email (optional)', '邮箱（可选）'), email)
    );
    const remove = node('button', 'secondary', t('Remove', '删除'));
    remove.type = 'button';
    remove.addEventListener('click', () => row.remove());
    row.append(remove);
    return row;
  }

  function renderContent() {
    if (!elements.contentPanel) return;
    const panel = elements.contentPanel;
    panel.replaceChildren();
    if (!seminar) {
      panel.append(node('p', 'empty-state', t('Site data is unavailable.', '暂时无法读取站点数据。')));
      return;
    }
    const site = seminar.site || {};
    const form = document.createElement('form');
    form.className = 'site-form admin-form';
    form.append(node('h2', '', t('Site content', '站点内容')));
    form.append(node('p', 'field-hint', t(
      'Edit both language versions. Talks are edited separately under Manage talks.',
      '中英两种版本都可以编辑。报告内容在“报告管理”里单独编辑。')));

    const tagline = node('fieldset', 'content-pair');
    tagline.append(node('legend', '', t('Hero tagline', '首页标语')));
    const taglineGrid = node('div', 'content-grid');
    taglineGrid.append(
      contentField(t('English', '英文'), textArea('tagline', site.tagline, 2)),
      contentField('中文', textArea('taglineZh', site.taglineZh, 2))
    );
    tagline.append(taglineGrid);
    form.append(tagline);

    const about = node('fieldset', 'content-pair');
    about.append(node('legend', '', t('About the seminar', '关于研讨会')));
    const rows = node('div', 'about-rows');
    const length = Math.max((site.about || []).length, (site.aboutZh || []).length);
    for (let index = 0; index < length; index += 1) {
      rows.append(aboutRow((site.about || [])[index] || '', (site.aboutZh || [])[index] || ''));
    }
    about.append(rows);
    const add = node('button', 'secondary', t('Add paragraph', '添加段落'));
    add.type = 'button';
    add.addEventListener('click', () => rows.append(aboutRow()));
    about.append(add);
    form.append(about);

    const organizersField = node('fieldset', 'content-pair');
    organizersField.append(node('legend', '', t('Organizers', '组织者')));
    const organizerList = node('div', 'organizer-rows');
    for (const person of (site.organizers || [])) organizerList.append(organizerRow(person));
    organizersField.append(organizerList);
    const addOrganizer = node('button', 'secondary', t('Add organizer', '添加组织者'));
    addOrganizer.type = 'button';
    addOrganizer.addEventListener('click', () => organizerList.append(organizerRow()));
    organizersField.append(addOrganizer);
    form.append(organizersField);

    const webmasterField = node('fieldset', 'content-pair');
    webmasterField.append(node('legend', '', t('Website administrators', '网站管理员')));
    const webmasterList = node('div', 'webmaster-rows');
    const webmasters = Array.isArray(site.webmasters)
      ? site.webmasters
      : (site.webmaster ? [site.webmaster] : []);
    for (const person of webmasters) webmasterList.append(webmasterRow(person));
    webmasterField.append(webmasterList);
    const addWebmaster = node('button', 'secondary', t('Add website administrator', '添加网站管理员'));
    addWebmaster.type = 'button';
    addWebmaster.addEventListener('click', () => webmasterList.append(webmasterRow()));
    webmasterField.append(addWebmaster);
    form.append(webmasterField);

    const defaults = site.defaultTalkTime || {};
    const talkTimeField = node('fieldset', 'content-pair');
    talkTimeField.append(node('legend', '', t('Default report time (UTC)', '默认报告时间（UTC）')));
    const talkTimeGrid = node('div', 'content-grid');
    const weekdaySelect = document.createElement('select');
    weekdaySelect.dataset.field = 'defaultTalkDay';
    for (const [value, english, chinese] of WEEKDAYS) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = t(english, chinese);
      if (value === (defaults.day || 'Friday')) option.selected = true;
      weekdaySelect.append(option);
    }
    talkTimeGrid.append(
      contentField(t('Weekday', '星期'), weekdaySelect),
      contentField(t('Start', '开始'), textInput('defaultTalkStart', defaults.start || '12:00', 'time')),
      contentField(t('End', '结束'), textInput('defaultTalkEnd', defaults.end || '13:00', 'time'))
    );
    talkTimeField.append(talkTimeGrid);
    talkTimeField.append(node('p', 'field-hint', t(
      'Enter times in UTC. This is only the default for new reports and the schedule note. Existing reports keep their own times. Visitors see local time.',
      '请以 UTC 填写。这里只作为新报告的默认时间和日程说明；已有报告保留自己的时间。访客看到的是本地时区时间。')));
    form.append(talkTimeField);

    const actions = node('div', 'form-actions admin-actions');
    const save = node('button', '', t('Save site content', '保存站点内容'));
    save.type = 'submit';
    if (demoMode) save.disabled = true;
    actions.append(save);
    form.append(actions);

    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (demoMode) return;
      const value = name => form.querySelector('[data-field="' + name + '"]').value.trim();
      const taglineEn = value('tagline');
      const taglineZh = value('taglineZh');
      const defaultDay = value('defaultTalkDay') || 'Friday';
      const defaultStart = value('defaultTalkStart');
      const defaultEnd = value('defaultTalkEnd');
      const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
      if (!clock.test(defaultStart) || !clock.test(defaultEnd) || defaultEnd <= defaultStart) {
        setStatus(t('Enter valid start and end times; the end must be later than the start.',
                    '请填写有效的开始和结束时间，结束时间应晚于开始时间。'), 'error');
        return;
      }
      if (!taglineEn || !taglineZh) {
        setStatus(t('Enter the tagline in both languages.', '请填写两种语言的首页标语。'), 'error');
        return;
      }
      const pairs = Array.from(rows.querySelectorAll('.about-row')).map(row => ({
        en: row.querySelector('[data-about="en"]').value.trim(),
        zh: row.querySelector('[data-about="zh"]').value.trim()
      })).filter(pair => pair.en || pair.zh);
      for (const pair of pairs) {
        if (!pair.en || !pair.zh) {
          setStatus(t('Each about paragraph needs both English and Chinese text.',
                      '每段“关于研讨会”都需要同时填写英文和中文。'), 'error');
          return;
        }
      }
      const organizers = Array.from(organizerList.querySelectorAll('.organizer-row')).map(row => ({
        name: row.querySelector('[data-field="organizer-name"]').value.trim(),
        affiliation: row.querySelector('[data-field="organizer-affiliation"]').value.trim(),
        affiliationZh: row.querySelector('[data-field="organizer-affiliationZh"]').value.trim(),
        email: row.querySelector('[data-field="organizer-email"]').value.trim()
      })).filter(person => person.name || person.affiliation || person.affiliationZh || person.email);
      for (const person of organizers) {
        if (!person.name) {
          setStatus(t('Each organizer needs a name.', '每位组织者都需要姓名。'), 'error');
          return;
        }
        if (person.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.email)) {
          setStatus(t('Enter a valid email for the organizer.', '请填写有效的组织者邮箱。'), 'error');
          return;
        }
      }
      const webmasters = Array.from(webmasterList.querySelectorAll('.webmaster-row')).map(row => ({
        name: row.querySelector('[data-field="webmaster-name"]').value.trim(),
        affiliation: row.querySelector('[data-field="webmaster-affiliation"]').value.trim(),
        affiliationZh: row.querySelector('[data-field="webmaster-affiliationZh"]').value.trim(),
        role: row.querySelector('[data-field="webmaster-role"]').value.trim(),
        roleZh: row.querySelector('[data-field="webmaster-roleZh"]').value.trim(),
        email: row.querySelector('[data-field="webmaster-email"]').value.trim()
      })).filter(person => person.name || person.affiliation || person.affiliationZh || person.role || person.roleZh || person.email);
      for (const person of webmasters) {
        if (!person.name) {
          setStatus(t('Each website administrator needs a name.', '每位网站管理员都需要姓名。'), 'error');
          return;
        }
        if (person.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.email)) {
          setStatus(t('Enter a valid email for the website administrator.', '请填写有效的网站管理员邮箱。'), 'error');
          return;
        }
      }
      save.disabled = true;
      try {
        await updateSeminar(data => {
          data.site = data.site || {};
          data.site.tagline = taglineEn;
          data.site.taglineZh = taglineZh;
          data.site.about = pairs.map(pair => pair.en);
          data.site.aboutZh = pairs.map(pair => pair.zh);
          const [scheduleEn, scheduleZh] = scheduleText(defaultDay, defaultStart, defaultEnd, false);
          const [programmeEn, programmeZh] = scheduleText(defaultDay, defaultStart, defaultEnd, true);
          data.site.scheduleNote = scheduleEn;
          data.site.scheduleNoteZh = scheduleZh;
          data.site.programmeNote = programmeEn;
          data.site.programmeNoteZh = programmeZh;
          data.site.defaultTalkTime = {day: defaultDay, start: defaultStart, end: defaultEnd, timezone: 'UTC'};
          data.site.organizers = organizers;
          data.site.webmasters = webmasters;
          delete data.site.webmaster;
        }, 'Update site content');
        await loadSeminar();
        renderContent();
        setStatus(t('Site content saved. The public site will update shortly.',
                    '站点内容已保存，网站稍后更新。'), 'success');
      } catch (error) {
        setStatus(error.message && !error.status ? error.message : errorText(error), 'error');
        save.disabled = false;
      }
    });

    panel.append(form);
  }

  function renderManage() {
    if (!elements.managePanel) return;
    const panel = elements.managePanel;
    panel.replaceChildren();
    if (!seminar) {
      panel.append(node('p', 'empty-state', t('Site data is unavailable.', '暂时无法读取站点数据。')));
      return;
    }
    panel.append(node('h2', '', t('Manage talks', '报告管理')));
    panel.append(node('p', 'field-hint', t(
      'Edit the original text of a talk or remove it. Published talks remain in the language in which they were entered.',
      '编辑报告原文或删除报告。报告内容保持录入时的语言，不做自动翻译。')));
    const talks = Array.isArray(seminar.talks) ? seminar.talks.slice() : [];
    talks.sort((a, b) => (b.date + (b.start || '')).localeCompare(a.date + (a.start || '')));
    if (!talks.length) {
      panel.append(node('p', 'empty-state', t('No talks yet.', '暂无报告。')));
      return;
    }
    const list = node('div', 'manage-list');
    const defaults = siteDefaultTime();
    for (const talk of talks) {
      const shownStart = talk.start || defaults.start;
      const shownEnd = talk.end || defaults.end;
      const shownZone = talk.timezone || defaults.timezone || 'UTC';
      const item = node('article', 'manage-talk');
      const info = node('div', 'manage-info');
      info.append(
        node('p', 'manage-date', talk.date + (shownStart ? ' · ' + shownStart + '–' + shownEnd + ' ' + shownZone : '')),
        node('h3', '', talk.title),
        node('p', 'manage-speaker', [talk.speaker, talk.affiliation].filter(Boolean).join(' · '))
      );
      const actions = node('div', 'manage-actions');
      const edit = node('button', '', t('Edit', '编辑'));
      edit.type = 'button';
      edit.dataset.edit = talk.id;
      const remove = node('button', 'secondary', t('Delete', '删除'));
      remove.type = 'button';
      remove.dataset.delete = talk.id;
      if (demoMode) remove.disabled = true;
      actions.append(edit, remove);
      item.append(info, actions);
      list.append(item);
    }
    panel.append(list);
  }

  function renderTalkForm(talk) {
    if (!elements.managePanel) return;
    const panel = elements.managePanel;
    panel.replaceChildren();
    const form = document.createElement('form');
    form.className = 'site-form admin-form';
    form.append(node('h2', '', t('Edit talk', '编辑报告')));
    form.append(node('p', 'field-hint', 'ID: ' + talk.id));

    const top = node('div', 'field-row');
    top.append(
      contentField(t('Title', '题目'), textInput('title', talk.title)),
      contentField(t('Speaker', '报告人'), textInput('speaker', talk.speaker))
    );
    form.append(top);
    form.append(contentField(t('Affiliation', '单位'), textInput('affiliation', talk.affiliation)));

    const schedule = node('div', 'field-row');
    schedule.append(
      contentField(t('Date', '日期'), textInput('date', talk.date, 'date')),
      contentField(t('Start', '开始'), textInput('start', talk.start, 'time')),
      contentField(t('End', '结束'), textInput('end', talk.end, 'time'))
    );
    form.append(schedule);
    form.append(node('p', 'field-hint', t('Times are entered and stored in UTC.', '时间以 UTC 填写和保存。')));

    const section = document.createElement('select');
    section.dataset.field = 'section';
    for (const [value, label] of [['upcoming', t('Upcoming talks', '近期报告')],
                                  ['archive', t('Past talks', '往期报告')]]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      if (talk.section === value) option.selected = true;
      section.append(option);
    }
    form.append(contentField(t('Section', '栏目'), section));

    form.append(contentField(t('Abstract', '摘要'), textArea('abstract', talk.abstract, 6)));
    form.append(contentField(t('References', '参考文献'), textArea('references', referencesText(talk.references), 5)));
    form.append(node('p', 'field-hint', t('One citation per line. Use “Citation | https://…” for a link.',
                                            '每行一条文献；附链接时使用“引文 | https://…”。')));

    const actions = node('div', 'form-actions admin-actions');
    const save = node('button', '', t('Save talk', '保存报告'));
    save.type = 'submit';
    const back = node('button', 'secondary', t('Back', '返回'));
    back.type = 'button';
    back.addEventListener('click', renderManage);
    const remove = node('button', 'secondary', t('Delete', '删除'));
    remove.type = 'button';
    remove.dataset.delete = talk.id;
    if (demoMode) {
      save.disabled = true;
      remove.disabled = true;
    }
    actions.append(save, back, remove);
    form.append(actions);

    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (demoMode) return;
      const value = name => form.querySelector('[data-field="' + name + '"]').value.trim();
      const title = value('title');
      const speaker = value('speaker');
      const date = value('date');
      const start = value('start');
      const end = value('end');
      const sectionValue = value('section');
      if (!title || !speaker) {
        setStatus(t('Enter a title and speaker.', '请填写题目和报告人。'), 'error');
        return;
      }
      try {
        validateSchedule(date, start, end, 'UTC');
      } catch (error) {
        setStatus(error.message, 'error');
        return;
      }
      const updated = {
        title,
        speaker,
        affiliation: value('affiliation'),
        section: sectionValue,
        date,
        start,
        end,
        timezone: 'UTC',
        abstract: form.querySelector('[data-field="abstract"]').value.trim(),
        references: parseReferences(form.querySelector('[data-field="references"]').value)
      };
      save.disabled = true;
      try {
        await updateSeminar(data => {
          const target = (data.talks || []).find(item => item.id === talk.id);
          if (!target) throw new Error(t('This talk no longer exists.', '这场报告已不存在。'));
          Object.assign(target, updated);
        }, 'Edit talk ' + talk.id);
        await loadSeminar();
        renderManage();
        setStatus(t('Talk saved. The public site will update shortly.',
                    '报告已保存，网站稍后更新。'), 'success');
      } catch (error) {
        setStatus(error.message && !error.status ? error.message : errorText(error), 'error');
        save.disabled = false;
      }
    });

    panel.append(form);
  }

  function validateSchedule(date, start, end, timezone) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        Number.isNaN(Date.parse(date + 'T00:00:00Z')) ||
        new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date) {
      throw new Error(t('Choose a valid date.', '请选择有效日期。'));
    }
    if ((start && !end) || (!start && end)) {
      throw new Error(t('Enter both start and end times, or leave both blank.',
                        '请同时填写开始和结束时间，或同时留空。'));
    }
    if (start && end && end <= start) {
      throw new Error(t('The end time must be later than the start time.',
                        '结束时间应晚于开始时间。'));
    }
    if (!/^UTC(?:[+-](?:0[0-9]|1[0-3]):[0-5][0-9]|14:00)?$/.test(timezone)) {
      throw new Error(t('Enter UTC or an offset such as UTC+08:00.',
                        '请填写 UTC 或类似 UTC+08:00 的偏移量。'));
    }
  }

  async function deleteTalk(talkId) {
    if (demoMode) return;
    if (!confirm(t('Delete this talk? This cannot be undone.', '确定删除这场报告？此操作不可撤销。'))) {
      return;
    }
    await updateSeminar(data => {
      data.talks = (data.talks || []).filter(talk => talk.id !== talkId);
    }, 'Delete talk ' + talkId);
    await loadSeminar();
    renderManage();
    setStatus(t('Talk deleted. The public site will update shortly.',
                '报告已删除，网站稍后更新。'), 'success');
  }

  function demoEntries() {
    const created = new Date().toISOString();
    return [
      {
        issue: {number: 1, created_at: created, html_url: '#'},
        submission: {type: 'registration', name: 'Ada Lovelace', email: 'ada@example.org',
                     affiliation: 'Analytical Engine', public: true}
      },
      {
        issue: {number: 2, created_at: created, html_url: '#'},
        submission: {type: 'talk', title: 'Nonlocal kernels and memory', speaker: 'Grace Hopper',
                     email: 'grace@example.org', affiliation: 'US Navy', preferredDate: '2027-01-15',
                     abstract: 'A sample talk proposal for the admin interface preview.',
                     references: 'Reference | https://arxiv.org/abs/1234.5678', notes: 'Online'}
      }
    ];
  }

  function demoSeminar() {
    return {
      site: {
        tagline: 'An online series on nonlocal modifications of gravity, from ultraviolet completion to cosmic expansion.',
        taglineZh: '聚焦非局域引力修改的在线系列研讨会：从紫外完备到宇宙膨胀。',
        about: ['The Nonlocal Gravity Seminar is a regular online seminar series bringing together researchers working on nonlocal modifications of gravity and related topics.'],
        aboutZh: ['非局域引力研讨会是一个定期在线举行的系列研讨会，汇集研究非局域引力修改及相关课题的研究者。'],
        scheduleNote: 'Talks are usually held online on Fridays, 12:00–13:00 UTC.',
        scheduleNoteZh: '报告通常每周五 12:00–13:00 UTC 在线举行。'
      },
      talks: [{
        id: 'demo-talk', section: 'upcoming', date: '2027-01-15', start: '12:00', end: '13:00',
        timezone: 'UTC', title: 'Nonlocal kernels and memory', speaker: 'Grace Hopper',
        affiliation: 'US Navy', abstract: 'A sample abstract for the admin interface preview.',
        references: [{text: 'Reference', url: 'https://arxiv.org/abs/1234.5678'}]
      }],
      participants: []
    };
  }

  async function selectTab(tab) {
    activeTab = tab;
    if (elements.tabs) {
      elements.tabs.querySelectorAll('button[data-tab]').forEach(item => {
        item.setAttribute('aria-selected', String(item.dataset.tab === tab));
      });
    }
    const isSubmission = tab === 'registration' || tab === 'talk';
    if (elements.submissions) elements.submissions.hidden = !isSubmission;
    if (elements.managePanel) elements.managePanel.hidden = tab !== 'manage';
    if (elements.contentPanel) elements.contentPanel.hidden = tab !== 'content';
    if (isSubmission) {
      render();
      return;
    }
    if (!demoMode) {
      try {
        await loadSeminar();
      } catch (error) {
        setStatus(errorText(error), 'error');
        return;
      }
    }
    if (tab === 'manage') {
      renderManage();
    } else {
      renderContent();
    }
  }

  async function refreshCurrent() {
    if (demoMode) return;
    if (activeTab === 'manage' || activeTab === 'content') {
      try {
        await loadSeminar();
        if (activeTab === 'manage') renderManage(); else renderContent();
        setStatus('');
      } catch (error) {
        setStatus(errorText(error), 'error');
      }
    } else {
      await loadIssues();
    }
  }

  async function closeIssue(number, comment, rejected = false) {
    if (comment) {
      await gh('/repos/' + config.dataRepo + '/issues/' + number + '/comments', {
        method: 'POST',
        body: {body: comment}
      });
    }
    await gh('/repos/' + config.dataRepo + '/issues/' + number, {
      method: 'PATCH',
      body: {state: 'closed', state_reason: rejected ? 'not_planned' : 'completed'}
    });
  }

  async function approveRegistration(entry) {
    const submission = entry.submission;
    if (submission.public) {
      await updateSeminar(data => {
        data.participants = Array.isArray(data.participants) ? data.participants : [];
        const name = (submission.name || '').trim();
        if (!name) return;
        const duplicate = data.participants.some(person =>
          (person.name || '').trim().toLocaleLowerCase() === name.toLocaleLowerCase());
        if (duplicate) return;
        const person = {name};
        if (submission.affiliation) person.affiliation = submission.affiliation.trim();
        data.participants.push(person);
      }, 'Publish participant from issue #' + entry.issue.number);
    }
    await closeIssue(entry.issue.number,
      submission.public ? 'Registration approved and published.' : 'Registration approved without a public listing.');
    setStatus(t('Registration approved. The public site will update shortly.',
                '报名已通过，网站稍后更新。'), 'success');
  }

  async function approveTalk(entry, card) {
    const submission = entry.submission;
    const date = card.querySelector('[data-name="date"]').value;
    const start = card.querySelector('[data-name="start"]').value;
    const end = card.querySelector('[data-name="end"]').value;
    const section = card.querySelector('[data-name="section"]').value;

    validateSchedule(date, start, end, 'UTC');

    await updateSeminar(data => {
      data.talks = Array.isArray(data.talks) ? data.talks : [];
      data.talks.push({
        id: nextTalkId(data.talks, date),
        section,
        date,
        start,
        end,
        timezone: 'UTC',
        title: submission.title,
        speaker: submission.speaker,
        affiliation: submission.affiliation || '',
        abstract: submission.abstract || '',
        references: parseReferences(submission.references)
      });
    }, 'Publish talk proposal from issue #' + entry.issue.number);

    await closeIssue(entry.issue.number, 'Talk approved and scheduled for ' + date + '.');
    setStatus(t('Talk published. The public site will update shortly.',
                '报告已发布，网站稍后更新。'), 'success');
  }

  async function reject(entry) {
    await closeIssue(entry.issue.number, 'Rejected by the organizers.', true);
    setStatus(t('Submission rejected.', '提交已拒绝。'), 'success');
  }

  if (elements.submissions) {
    elements.submissions.addEventListener('click', async event => {
      const button = event.target.closest('button[data-action]');
      if (!button) return;
      const card = button.closest('.submission');
      if (!card) return;
      const entry = entries.find(item => item.issue.number === Number(card.dataset.number));
      if (!entry || !entry.submission) return;

      const buttons = card.querySelectorAll('button');
      buttons.forEach(item => { item.disabled = true; });
      card.setAttribute('aria-busy', 'true');
      setStatus('');
      try {
        if (button.dataset.action === 'reject') {
          await reject(entry);
        } else if (entry.submission.type === 'registration') {
          await approveRegistration(entry);
        } else {
          await approveTalk(entry, card);
        }
        await loadIssues();
      } catch (error) {
        setStatus(error.message && !error.status ? error.message : errorText(error), 'error');
        buttons.forEach(item => { item.disabled = false; });
        card.removeAttribute('aria-busy');
      }
    });
  }

  if (elements.tabs) {
    elements.tabs.addEventListener('click', event => {
      const button = event.target.closest('button[data-tab]');
      if (!button) return;
      selectTab(button.dataset.tab);
    });
  }

  if (elements.managePanel) {
    elements.managePanel.addEventListener('click', async event => {
      const edit = event.target.closest('button[data-edit]');
      if (edit) {
        const talk = (seminar && seminar.talks || []).find(item => item.id === edit.dataset.edit);
        if (talk) renderTalkForm(talk);
        return;
      }
      const remove = event.target.closest('button[data-delete]');
      if (remove) {
        try {
          await deleteTalk(remove.dataset.delete);
        } catch (error) {
          setStatus(error.message && !error.status ? error.message : errorText(error), 'error');
        }
      }
    });
  }

  if (elements.refresh) {
    elements.refresh.addEventListener('click', () => { refreshCurrent(); });
  }

  if (elements.signout) {
    elements.signout.addEventListener('click', () => {
      token = '';
      user = '';
      entries = [];
      try {
        sessionStorage.removeItem(TOKEN_KEY);
      } catch {
        // Ignore.
      }
      showLogin();
      setLoginStatus('');
      setStatus('');
      elements.tokenInput.value = '';
    });
  }

  if (elements.tokenForm) {
    elements.tokenForm.addEventListener('submit', event => {
      event.preventDefault();
      if (!ready) return;
      const value = elements.tokenInput.value.trim();
      if (!value) {
        setLoginStatus(t('Enter a GitHub token.', '请填写 GitHub token。'), 'error');
        return;
      }
      start(value, true);
    });
  }

  document.addEventListener('seminar:language', event => {
    language = event.detail.language === 'zh' ? 'zh' : 'en';
    updateUserLabel();
    if (demoMode) elements.user.textContent = t('Demo preview', '演示预览');
    if (config.local) elements.user.textContent = t('Local preview', '本地预览');
    setStatus('');
    setLoginStatus('');
    if (activeTab === 'manage') {
      renderManage();
    } else if (activeTab === 'content') {
      renderContent();
    } else {
      render();
    }
  });

  if (demoMode) {
    elements.loginPanel.hidden = true;
    elements.panel.hidden = false;
    if (elements.setup) elements.setup.hidden = true;
    if (elements.demoLink) elements.demoLink.hidden = true;
    elements.refresh.hidden = true;
    elements.signout.hidden = true;
    elements.user.textContent = t('Demo preview', '演示预览');
    entries = demoEntries();
    seminar = demoSeminar();
    selectTab('registration');
    setStatus(t('Demo preview — sample data only. Configure GitHub to enable review and editing.',
                '演示预览——仅为示例数据；配置 GitHub 后才能审核和编辑。'));
    return;
  }

  if (config.local) {
    if (elements.setup) elements.setup.hidden = true;
    if (elements.demoLink) elements.demoLink.hidden = true;
    if (elements.loginPanel) elements.loginPanel.hidden = true;
    start('local', false).then(() => {
      elements.user.textContent = t('Local preview', '本地预览');
      setStatus(t('Local preview — changes are saved to data/seminar.json and rebuild the LAN preview.',
                  '本地预览——改动会写入 data/seminar.json 并重新构建局域网预览。'));
    });
    return;
  }

  if (!ready) {
    elements.tokenInput.disabled = true;
    elements.tokenForm.querySelector('button[type="submit"]').disabled = true;
    return;
  }

  let saved = '';
  try {
    saved = sessionStorage.getItem(TOKEN_KEY) || '';
  } catch {
    // Session storage can be unavailable.
  }
  if (saved) {
    start(saved, false);
  }
})();
