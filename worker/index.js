const MAX_BODY = 32 * 1024;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers
    }
  });
}

function text(value, limit, multiline = false) {
  if (typeof value !== 'string') return '';
  let result = value.replace(/\r\n?/g, '\n');
  result = multiline
    ? result.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    : result.replace(/[\u0000-\u001F\u007F]/g, ' ');
  return result.trim().slice(0, limit);
}

function base64(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value + 'T00:00:00Z'));
}

function issueBody(submission) {
  const marker = '<!-- nonlocal-submission:' + base64(JSON.stringify(submission)) + ' -->';
  const lines = [marker, ''];
  if (submission.type === 'registration') {
    lines.push(
      '### New registration',
      '',
      '- **Name:** ' + submission.name,
      '- **Email:** `' + submission.email + '`',
      '- **Affiliation:** ' + (submission.affiliation || '—'),
      '- **Public list:** ' + (submission.public ? 'yes' : 'no'),
      '- **Submitted:** ' + submission.submittedAt
    );
  } else {
    lines.push(
      '### New talk proposal',
      '',
      '- **Title:** ' + submission.title,
      '- **Speaker:** ' + submission.speaker,
      '- **Email:** `' + submission.email + '`',
      '- **Affiliation:** ' + (submission.affiliation || '—'),
      '- **Preferred date:** ' + (submission.preferredDate || '—'),
      '- **Submitted:** ' + submission.submittedAt,
      '',
      '#### Abstract',
      '',
      submission.abstract
    );
    if (submission.references) {
      lines.push('', '#### References', '', submission.references);
    }
    if (submission.notes) {
      lines.push('', '#### Notes', '', submission.notes);
    }
  }
  return lines.join('\n');
}

async function notify(env, submission, issueUrl) {
  if (!env.RESEND_API_KEY || !env.ADMIN_EMAIL) return;
  const isTalk = submission.type === 'talk';
  const subject = isTalk
    ? 'New talk proposal: ' + submission.title
    : 'New registration: ' + submission.name;
  const lines = isTalk
    ? [
        'Talk: ' + submission.title,
        'Speaker: ' + submission.speaker,
        'Email: ' + submission.email,
        'Affiliation: ' + (submission.affiliation || '—'),
        'Preferred date: ' + (submission.preferredDate || '—'),
        '',
        submission.abstract,
        '',
        'Review and approve: ' + issueUrl
      ]
    : [
        'Name: ' + submission.name,
        'Email: ' + submission.email,
        'Affiliation: ' + (submission.affiliation || '—'),
        'Public list: ' + (submission.public ? 'yes' : 'no'),
        '',
        'Review and approve: ' + issueUrl
      ];
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + env.RESEND_API_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM || 'Nonlocal Gravity Seminar <onboarding@resend.dev>',
      to: [env.ADMIN_EMAIL],
      subject,
      text: lines.join('\n')
    })
  });
  if (!response.ok) {
    console.error('Resend rejected the notification:', response.status, await response.text());
  }
}

async function createIssue(env, submission) {
  const repo = String(env.GITHUB_REPO || '');
  if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) {
    throw new Error('GITHUB_REPO must be owner/repository');
  }
  if (!env.GITHUB_TOKEN) {
    throw new Error('GITHUB_TOKEN is not configured');
  }
  const title = submission.type === 'registration'
    ? '[Registration] ' + submission.name
    : '[Talk] ' + submission.title;
  const response = await fetch('https://api.github.com/repos/' + repo + '/issues', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + env.GITHUB_TOKEN,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'nonlocal-gravity-seminar-forms',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({title: title.slice(0, 240), body: issueBody(submission)})
  });
  if (!response.ok) {
    throw new Error('GitHub issue creation failed: ' + response.status + ' ' + await response.text());
  }
  return response.json();
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    const allowed = String(env.ALLOWED_ORIGINS || '')
      .split(',')
      .map(value => value.trim().replace(/\/+$/, ''))
      .filter(Boolean);
    const url = new URL(request.url);

    if (!allowed.length) {
      return json({error: 'This form endpoint is not configured.'}, 503, {});
    }
    if (origin && !allowed.includes(origin)) {
      return json({error: 'Origin not allowed.'}, 403, {});
    }

    const headers = {
      'Access-Control-Allow-Origin': origin || allowed[0],
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Accept',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin'
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, {status: 204, headers});
    }
    if (request.method === 'GET' && url.pathname === '/health') {
      return json({ok: true}, 200, headers);
    }
    if (request.method !== 'POST') {
      return json({error: 'Method not allowed.'}, 405, headers);
    }
    if (url.pathname !== '/register' && url.pathname !== '/talk') {
      return json({error: 'Not found.'}, 404, headers);
    }
    if (!(request.headers.get('Content-Type') || '').toLowerCase().includes('application/json')) {
      return json({error: 'Send JSON.'}, 415, headers);
    }
    if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY) {
      return json({error: 'Submission is too long.'}, 413, headers);
    }

    let body;
    try {
      const raw = await request.text();
      if (raw.length > MAX_BODY) {
        return json({error: 'Submission is too long.'}, 413, headers);
      }
      body = JSON.parse(raw);
    } catch {
      return json({error: 'Invalid JSON.'}, 400, headers);
    }
    if (!body || typeof body !== 'object') {
      return json({error: 'Invalid submission.'}, 400, headers);
    }

    // Honeypot and a minimum time on the form; both silently succeed.
    if (text(body.website, 100) ||
        !Number.isFinite(Number(body.started)) ||
        Date.now() - Number(body.started) < 2000) {
      return json({ok: true}, 200, headers);
    }

    const email = text(body.email, 254).toLowerCase();
    if (!EMAIL.test(email)) {
      return json({error: 'Enter a valid email address.'}, 400, headers);
    }

    let submission;
    if (url.pathname === '/register') {
      const name = text(body.name, 100);
      if (!name) {
        return json({error: 'Enter your name.'}, 400, headers);
      }
      submission = {
        type: 'registration',
        name,
        email,
        affiliation: text(body.affiliation, 200),
        public: body.public === true,
        submittedAt: new Date().toISOString()
      };
    } else {
      const title = text(body.title, 300);
      const speaker = text(body.speaker, 200);
      const abstract = text(body.abstract, 16000, true);
      const preferredDate = text(body.preferredDate, 10);
      if (!title || !speaker || !abstract) {
        return json({error: 'Enter a title, speaker and abstract.'}, 400, headers);
      }
      if (preferredDate && !validDate(preferredDate)) {
        return json({error: 'Enter a valid preferred date.'}, 400, headers);
      }
      submission = {
        type: 'talk',
        title,
        speaker,
        email,
        affiliation: text(body.affiliation, 200),
        preferredDate,
        abstract,
        references: text(body.references, 16000, true),
        notes: text(body.notes, 2000, true),
        submittedAt: new Date().toISOString()
      };
    }

    let issue;
    try {
      issue = await createIssue(env, submission);
    } catch (error) {
      console.error(error);
      return json({error: 'The submission could not be saved. Please try again later.'}, 502, headers);
    }

    if (env.RESEND_API_KEY && env.ADMIN_EMAIL) {
      ctx.waitUntil(notify(env, submission, issue.html_url).catch(error => {
        console.error('Email notification failed:', error);
      }));
    }
    return json({ok: true}, 200, headers);
  }
};
