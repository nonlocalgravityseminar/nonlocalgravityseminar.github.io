(() => {
  'use strict';

  const form = document.querySelector('form[data-form]');
  if (!form) return;

  const status = document.querySelector('.form-status');
  const button = form.querySelector('button[type="submit"]');
  const started = form.querySelector('input[name="started"]');
  const email = form.querySelector('input[type="email"]');
  if (started) started.value = String(Date.now());
  let busy = false;

  function language() {
    return document.documentElement.lang.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  }

  function say(english, chinese) {
    if (!status) return;
    if (window.seminarLanguage) {
      window.seminarLanguage.setMessage(status, english, chinese);
    } else {
      status.textContent = language() === 'zh' ? chinese : english;
    }
  }

  function clearStatus() {
    if (!status) return;
    status.textContent = '';
    status.classList.remove('error', 'success');
  }

  function resetTurnstile() {
    if (window.turnstile) {
      try { window.turnstile.reset(); } catch { /* Widget may not be ready. */ }
    }
  }

  function fail(english, chinese, field) {
    say(english, chinese);
    if (status) status.classList.add('error');
    if (field) {
      field.setAttribute('aria-invalid', 'true');
      field.focus();
    }
    resetTurnstile();
  }

  function succeeded(english, chinese) {
    say(english, chinese);
    if (status) status.classList.add('success');
    form.hidden = true;
  }

  function text(name) {
    const field = form.elements[name];
    return field ? field.value.trim() : '';
  }

  function validEmail(field) {
    const value = field.value.trim();
    return value && !field.validity.typeMismatch;
  }

  function validate() {
    if (form.dataset.form === 'register') {
      if (!text('name')) {
        return {en: 'Please enter your name.', zh: '请填写姓名。', field: form.elements.name};
      }
    } else {
      if (!text('title')) {
        return {en: 'Please enter a talk title.', zh: '请填写报告题目。', field: form.elements.title};
      }
      if (!text('speaker')) {
        return {en: 'Please enter the speaker name.', zh: '请填写报告人姓名。', field: form.elements.speaker};
      }
    }
    if (!validEmail(email)) {
      return {en: 'Please enter a valid email address.', zh: '请填写有效的邮箱地址。', field: email};
    }
    if (form.dataset.form === 'talk' && !text('abstract')) {
      return {en: 'Please enter an abstract.', zh: '请填写摘要。', field: form.elements.abstract};
    }
    return null;
  }

  function payload() {
    const data = {
      website: text('website'),
      started: Number(started ? started.value : 0)
    };
    const turnstile = form.querySelector('[name="cf-turnstile-response"]');
    if (turnstile) data.turnstileToken = turnstile.value || '';
    if (form.dataset.form === 'register') {
      data.name = text('name');
      data.email = text('email');
      data.affiliation = text('affiliation');
      data.public = Boolean(form.elements.public && form.elements.public.checked);
    } else {
      data.title = text('title');
      data.speaker = text('speaker');
      data.affiliation = text('affiliation');
      data.email = text('email');
      data.preferredDate = text('preferredDate');
      data.abstract = text('abstract');
      data.references = text('references');
      data.notes = text('notes');
    }
    return data;
  }

  function unavailable() {
    fail('Submissions are temporarily unavailable. Please try again later.',
         '提交服务暂时不可用，请稍后再试。');
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    clearStatus();

    const age = started ? Date.now() - Number(started.value) : Infinity;
    if (text('website')) {
      // Honeypot: pretend it worked.
      succeeded(...(form.dataset.form === 'register'
        ? ['Thank you. Your registration has been received.',
           '谢谢，报名已收到。']
        : ['Thank you. Your proposal has been received.',
           '谢谢，报告提案已收到。']));
      return;
    }
    if (age < 2000) {
      fail('Please take a moment, then submit again.', '请稍候片刻再提交。');
      return;
    }

    const problem = validate();
    if (problem) {
      fail(problem.en, problem.zh, problem.field);
      return;
    }

    if (form.querySelector('.cf-turnstile')) {
      const token = form.querySelector('[name="cf-turnstile-response"]');
      if (!token || !token.value) {
        fail('Please complete the verification.', '请完成人机验证。');
        return;
      }
    }

    const endpoint = (form.dataset.endpoint || '').replace(/\/+$/, '');
    if (!endpoint) {
      unavailable();
      return;
    }

    busy = true;
    button.disabled = true;
    say(form.dataset.form === 'register' ? 'Submitting…' : 'Submitting…',
        '正在提交…');

    try {
      const response = await fetch(endpoint + (form.dataset.form === 'register' ? '/register' : '/talk'), {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Accept: 'application/json'},
        body: JSON.stringify(payload())
      });
      let result = {};
      try {
        result = await response.json();
      } catch {
        // The status code below still tells us whether it worked.
      }
      if (response.ok && result.ok === true) {
        if (form.dataset.form === 'register') {
          succeeded('Thank you. Your registration has been received. The organizers will review it before anything is published.',
                    '谢谢，报名已收到。组织者审核后才会公开。');
        } else {
          succeeded('Thank you. Your proposal has been received. The organizers will be in touch.',
                    '谢谢，报告提案已收到，组织者会与你联系。');
        }
        return;
      }
      if (response.status === 429) {
        fail('Too many submissions. Please try again later.',
             '提交过于频繁，请稍后再试。');
      } else {
        fail('We could not confirm your submission. Please try again.',
             '未能确认提交，请重试。');
      }
    } catch {
      fail('We could not confirm your submission. Check your connection and try again.',
           '未能确认提交，请检查网络后重试。');
    } finally {
      busy = false;
      button.disabled = false;
    }
  });

  form.addEventListener('input', event => {
    event.target.removeAttribute('aria-invalid');
    clearStatus();
  });
})();
