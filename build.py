#!/usr/bin/env python3
"""Generate the static seminar website from data/seminar.json.

The published pages are plain HTML. Registration and talk proposals are
received by a Cloudflare Worker, reviewed in admin.html, and published back
into data/seminar.json by the administrator.
"""

import hashlib
import json
import re
import sys
import unicodedata
from datetime import date, datetime, timedelta, timezone
from html import escape
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
DATA_FILE = ROOT / "data" / "seminar.json"
CALENDAR_DIR = ROOT / "calendar"

MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun",
          "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
SECTIONS = {
    "upcoming": ("Upcoming talks", "近期报告"),
    "archive": ("Past talks", "往期报告"),
}
NAV = (
    ("programme.html", "Programme", "日程"),
    ("participants.html", "Participants", "参与者"),
)
FORM_HINT_REFERENCES = ("One citation per line. To add a link, use "
                        "“Citation | https://…”.")
FORM_HINT_REFERENCES_ZH = "每行一条文献。附链接时使用“引文 | https://…”。"


def attr(value):
    return escape(str(value), quote=True)


def instant(day, start, zone):
    """An ISO instant that JavaScript can convert to any timezone."""
    if not start:
        return day
    offset = "Z" if zone == "UTC" else zone[3:]
    return f"{day}T{start}{offset}"


def references_html(references):
    if not references:
        return ""
    items = []
    for reference in references:
        text = escape(reference["text"])
        url = reference.get("url", "")
        if url:
            text = f'<a href="{attr(url)}">{text}</a>'
        items.append(f"<li lang=\"\">{text}</li>")
    return '<h4 data-zh="参考文献">References</h4><ol>' + "".join(items) + "</ol>"


def talk_html(talk):
    day = date.fromisoformat(talk["date"])
    start = talk.get("start", "")
    end = talk.get("end", "")
    zone = talk.get("timezone") or "UTC"
    timestamp = instant(talk["date"], start, zone)
    when = f'<time datetime="{attr(timestamp)}"'
    time_span = ""
    if start:
        end_timestamp = instant(talk["date"], end, zone)
        when += f' data-start="{attr(timestamp)}" data-end="{attr(end_timestamp)}"'
        time_span = (f'<span class="talk-time" data-start="{attr(timestamp)}" '
                     f'data-end="{attr(end_timestamp)}">{escape(start)}–{escape(end)} '
                     f'{escape(zone)}</span>')
    when += f'><span class="date-day">{day.day}</span>'
    month_zh = f"{day.year}年{day.month}月"
    when += (f'<span class="date-month" data-zh="{month_zh}">'
             f'{MONTHS[day.month - 1]} {day.year}</span></time>{time_span}')

    speaker = escape(talk["speaker"])
    if talk.get("affiliation"):
        speaker += f'<span class="speaker-affiliation"> · {escape(talk["affiliation"])}</span>'

    plain = " ".join(talk.get("abstract", "").split())
    summary = escape(plain[:190].rstrip() + "…") if len(plain) > 190 else escape(plain)
    summary_html = f'<p class="talk-summary" lang="">{summary}</p>' if summary else ""

    abstract = escape(talk.get("abstract", "")).replace("\n", "<br>\n")
    references = references_html(talk.get("references", []))
    details = ""
    if abstract or references:
        details = '<details><summary data-zh="报告详情">Talk details</summary>'
        if abstract:
            details += f'<h4 data-zh="摘要">Abstract</h4><p lang="">{abstract}</p>'
        details += references + "</details>"

    aside = ""
    if talk["section"] == "upcoming":
        aside = (f'<a class="talk-aside" href="./calendar/{attr(talk["id"])}.ics" '
                 f'download data-zh="加入日历">Add to calendar</a>')
    else:
        aside = '<span class="talk-aside" data-zh="往期">Archived</span>'

    return f"""<article class="talk" id="{attr(talk['id'])}">
<div class="when">{when}</div>
<div class="talk-body">
<h3 lang="">{escape(talk["title"])}</h3>
<p class="speaker" lang="">{speaker}</p>
{summary_html}
{details}
{aside}
</div></article>"""


def section_html(key, talks, *, empty_en, empty_zh, action="", hidden=False):
    title_en, title_zh = SECTIONS[key]
    cards = "\n".join(talk_html(talk) for talk in talks)
    if not cards:
        cards = f'<p class="empty-state" data-zh="{attr(empty_zh)}">{escape(empty_en)}</p>'
    hidden_attr = " hidden" if hidden else ""
    return f"""<section class="section schedule-section" id="{key}" aria-labelledby="{key}-title"{hidden_attr}>
<div class="section-head">
  <div>
    <h2 id="{key}-title" data-zh="{title_zh}">{title_en}</h2>
  </div>
  {action}
</div>
<div class="talk-list">
{cards}
</div>
</section>"""


def ordered(talks, key):
    group = [talk for talk in talks if talk["section"] == key]
    return sorted(group, key=lambda talk: (talk["date"], talk.get("start", "")),
                  reverse=key == "archive")


def header(site, page_key):
    links = []
    for href, label, label_zh in NAV:
        current = ' aria-current="page"' if page_key == href else ""
        links.append(f'<a href="./{href}"{current} data-zh="{label_zh}">{label}</a>')
    current = ' aria-current="page"' if page_key == "register.html" else ""
    links.append(f'<a class="register-link" href="./register.html"{current} '
                 f'data-zh="报名">Register</a>')
    return f"""<header class="site-header">
  <a class="brand" href="./index.html">
    <img class="brand-mark" src="./assets/mark.svg" width="40" height="40" alt="">
    <span class="brand-name" data-zh="{attr(site["nameZh"])}">{escape(site["name"])}</span>
  </a>
  <nav class="site-nav" aria-label="Seminar navigation" data-zh-aria-label="研讨会导航">
    {"".join(links)}
  </nav>
  <div class="language-switch" role="group" aria-label="Language" data-zh-aria-label="界面语言">
    <button type="button" data-lang="en" lang="en" aria-pressed="true">EN</button>
    <button type="button" data-lang="zh" lang="zh-CN" aria-pressed="false">中文</button>
  </div>
</header>"""


def footer(site):
    return f"""<footer class="site-footer">
  <p class="footer-copy">© {site["year"]} {escape(site["name"])} · <span data-zh="线上系列研讨会">Online seminar series</span></p>
</footer>"""


def page(site, *, page_key, title_en, title_zh, description_en, description_zh,
         body, scripts=(), robots=False):
    script_tags = "".join(f'  <script src="./assets/{name}" defer></script>\n'
                          for name in ("language.js", *scripts))
    robots_tag = '  <meta name="robots" content="noindex">\n' if robots else ""
    credits = "" if page_key == "admin.html" else organizers_html(site)
    stem = page_key.removesuffix(".html")
    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" data-zh-content="{attr(description_zh)}" content="{attr(description_en)}">
{robots_tag}  <title data-zh="{attr(title_zh)}">{escape(title_en)}</title>
  <link rel="icon" type="image/svg+xml" href="./assets/mark.svg">
  <link rel="stylesheet" href="./assets/site.css">
  <link rel="stylesheet" href="./assets/theme.css">
{script_tags}</head>
<body class="public-page page-{stem}">
{header(site, page_key)}
<main class="site-main">
{body}
{credits}
</main>
{footer(site)}
</body>
</html>
"""


def page_intro(eyebrow_en, eyebrow_zh, title_en, title_zh, lede_en, lede_zh):
    eyebrow = ""
    if eyebrow_en:
        eyebrow = f'<p class="eyebrow" data-zh="{eyebrow_zh}">{eyebrow_en}</p>'
    lede = ""
    if lede_en:
        lede = f'<p class="page-lede" data-zh="{attr(lede_zh)}">{escape(lede_en)}</p>'
    return f"""<div class="page-intro">
{eyebrow}
<h1 data-zh="{attr(title_zh)}">{escape(title_en)}</h1>
{lede}
</div>"""


def paragraphs(english, chinese):
    return "\n".join(
        f'<p data-zh="{attr(zh)}">{escape(en)}</p>'
        for en, zh in zip(english, chinese)
    )


def organizers_html(site):
    organizers = site.get("organizers") or []
    webmasters = site.get("webmasters") or []
    if not isinstance(webmasters, list):
        webmasters = []
    if not webmasters and site.get("webmaster"):
        webmasters = [site.webmaster]
    webmasters = [person for person in webmasters if isinstance(person, dict) and person.get("name")]
    if not organizers and not webmasters:
        return ""

    def person_line(name, affiliation="", affiliation_zh="", role="", role_zh="", email=""):
        if email:
            name_html = f'<a class="credit-name" href="mailto:{attr(email)}">{escape(name)}</a>'
        else:
            name_html = f'<span class="credit-name">{escape(name)}</span>'
        line = name_html
        affiliation_en = escape(affiliation or "")
        affiliation_zh = escape(affiliation_zh or affiliation or "")
        if affiliation_en:
            line += (f' <span class="credit-affiliation" '
                     f'data-zh="（{affiliation_zh}）">({affiliation_en})</span>')
        if role:
            line += (f'<span class="credit-sep" aria-hidden="true">·</span>'
                     f'<span class="credit-role" data-zh="{escape(role_zh)}">'
                     f'{escape(role)}</span>')
        return f'<li class="credit-person">{line}</li>'

    lines = []
    for person in organizers:
        lines.append(person_line(
            person["name"],
            person.get("affiliation", ""),
            person.get("affiliationZh", ""),
            email=person.get("email", ""),
        ))
    for webmaster in webmasters:
        lines.append(person_line(
            webmaster["name"],
            webmaster.get("affiliation", ""),
            webmaster.get("affiliationZh", ""),
            webmaster.get("role") or "Website administrator",
            webmaster.get("roleZh") or "网站管理员",
            email=webmaster.get("email", ""),
        ))
    return f"""<section class="credits" aria-label="Organizers" data-zh-aria-label="组织者">
<p class="credit-label"><a class="credit-admin-link" href="./admin.html" data-zh="组织者">Organizers</a><span data-zh="：">:</span></p>
<ul class="credit-list">
{"".join(lines)}
</ul>
</section>"""

def turnstile_parts(site):
    key = (site.get("turnstileSiteKey") or "").strip()
    if not key:
        return "", ""
    widget = (f'<div class="cf-turnstile" data-sitekey="{attr(key)}" '
              f'data-theme="light"></div>')
    script = ('<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" '
              'async defer></script>')
    return widget, script


def honeypot():
    return ('<div class="hp" aria-hidden="true"><label>Website'
            '<input name="website" tabindex="-1" autocomplete="off"></label></div>'
            '<input type="hidden" name="started" value="">')


def ics_text(value):
    return (value.replace("\\", "\\\\")
                 .replace("\n", "\\n")
                 .replace(",", "\\,")
                 .replace(";", "\\;"))


def ics_stamp(day, start, zone):
    suffix = "+00:00" if zone == "UTC" else zone[3:]
    value = datetime.fromisoformat(f"{day}T{start}{suffix}")
    return value.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def write_calendars(talks):
    CALENDAR_DIR.mkdir(exist_ok=True)
    wanted = set()
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    for talk in talks:
        day = date.fromisoformat(talk["date"])
        start = talk.get("start", "")
        end = talk.get("end", "")
        zone = talk.get("timezone") or "UTC"
        lines = [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//Nonlocal Gravity Seminar//EN",
            "CALSCALE:GREGORIAN",
            "BEGIN:VEVENT",
            f"UID:{talk['id']}@nonlocal-gravity-seminar",
            f"DTSTAMP:{stamp}",
        ]
        if start:
            lines.append(f"DTSTART:{ics_stamp(talk['date'], start, zone)}")
            lines.append(f"DTEND:{ics_stamp(talk['date'], end or start, zone)}")
        else:
            lines.append(f"DTSTART;VALUE=DATE:{day:%Y%m%d}")
            lines.append(f"DTEND;VALUE=DATE:{(day + timedelta(days=1)):%Y%m%d}")
        description = f"Speaker: {talk['speaker']}"
        if talk.get("affiliation"):
            description += f" ({talk['affiliation']})"
        if talk.get("abstract"):
            description += "\n\n" + talk["abstract"]
        lines += [
            f"SUMMARY:{ics_text(talk['title'])}",
            f"DESCRIPTION:{ics_text(description)}",
            "LOCATION:Online",
            "STATUS:CONFIRMED",
            "END:VEVENT",
            "END:VCALENDAR",
        ]
        name = talk["id"] + ".ics"
        (CALENDAR_DIR / name).write_text("\r\n".join(lines) + "\r\n", encoding="utf-8")
        wanted.add(name)
    for old in CALENDAR_DIR.glob("*.ics"):
        if old.name not in wanted:
            old.unlink()


def effective_talks(talks, site):
    default = site.get("defaultTalkTime") or {}
    result = []
    for talk in talks:
        item = dict(talk)
        # Existing talks keep their explicit times. The global default only
        # fills in new talks that do not have a time yet.
        if not item.get("start") and default.get("start"):
            item["start"] = default["start"]
            item["end"] = default.get("end") or ""
            item["timezone"] = default.get("timezone") or "UTC"
        result.append(item)
    return result


def build_index(site, talks):
    upcoming = ordered(talks, "upcoming")
    next_talk = upcoming[0] if upcoming else None
    if next_talk:
        day = date.fromisoformat(next_talk["date"])
        start = next_talk.get("start", "")
        end = next_talk.get("end", "")
        zone = next_talk.get("timezone") or "UTC"
        start_attr = instant(next_talk["date"], start, zone) if start else ""
        end_attr = instant(next_talk["date"], end, zone) if start and end else ""
        date_attr = next_talk["date"]
        time_label = f"{start}–{end} {zone}" if end else (f"{start} {zone}" if start else "")
        hero_label = f"{day.day} {MONTHS[day.month - 1]}"
        if time_label:
            hero_label += " · " + time_label
        hero_when = (f'<span class="hero-when" data-next-talk data-date="{date_attr}" '
                     f'data-start="{attr(start_attr)}" data-end="{attr(end_attr)}">'
                     f'{escape(hero_label)}</span>')
        details_when = f"""<div class="next-talk" data-next-talk data-date="{date_attr}" data-start="{attr(start_attr)}" data-end="{attr(end_attr)}">
<p class="next-talk-label" data-zh="下一场报告">Next talk</p>
<p class="next-talk-date" data-next-date>{day.day} {MONTHS[day.month - 1]} {day.year}</p>
<p class="next-talk-time" data-next-time>{escape(time_label)}</p>
</div>"""
    else:
        hero_when = '<span data-zh="暂无近期报告">No talk scheduled</span>'
        details_when = '<p class="empty-state" data-zh="暂无近期报告。">No talks scheduled yet.</p>'

    hero = f"""<section class="hero" aria-labelledby="hero-title">
  <img class="hero-art" src="./assets/kernel.svg" alt="" width="900" height="900">
  <div class="hero-copy">
    <p class="eyebrow eyebrow-light" data-zh="在线系列研讨会 · 2026">Online seminar series · 2026</p>
    <h1 id="hero-title" data-zh="{attr(site["nameZh"])}">{escape(site["name"])}</h1>
    <p class="hero-lede" data-zh="{attr(site["taglineZh"])}">{escape(site["tagline"])}</p>
    <div class="hero-actions">
      <a class="button button-primary" href="./register.html" data-zh="报名参会">Register</a>
      <a class="button button-ghost" href="./programme.html" data-zh="查看日程">View programme</a>
    </div>
    <p class="hero-meta">
      <span data-zh="下一场">Next talk</span>
      {hero_when}
      <span data-zh="50 分钟报告 + 问答">50-min talk + Q&amp;A</span>
      <span data-zh="线上">Online</span>
    </p>
  </div>
</section>"""

    about = f"""<div class="about">
<div class="section-head"><div>
<h2 id="about-title" data-zh="关于研讨会">About the seminar</h2>
</div></div>
<div class="about-text">
{paragraphs(site["about"], site["aboutZh"])}
</div>
</div>"""

    details = f"""<aside class="details-card">
<p class="eyebrow" data-zh="详情">Details</p>
<h2 data-zh="时间与形式">When we meet</h2>
{details_when}
<p class="field-hint" data-zh="{attr(site["scheduleNoteZh"])}">{escape(site["scheduleNote"])}</p>
<div class="tz-inline">
  <label for="timezone-home" data-zh="显示时区">Show times in</label>
  <select id="timezone-home" data-timezone><option value="UTC">UTC</option></select>
</div>
<noscript><p class="field-hint">Times are shown in UTC. Enable JavaScript to use your local timezone.<br><span lang="zh-CN">时间以 UTC 显示。启用 JavaScript 可按本地时区显示。</span></p></noscript>
<a class="button button-dark" href="./register.html" data-zh="报名参会">Register</a>
<a class="details-link" href="./programme.html" data-zh="查看完整日程 →">See the full programme →</a>
</aside>"""

    upcoming = ordered(talks, "upcoming")
    archive = ordered(talks, "archive")
    first_upcoming = upcoming[:2]
    extra_upcoming = upcoming[2:]
    if first_upcoming:
        upcoming_cards = "\n".join(talk_html(talk) for talk in first_upcoming)
    else:
        upcoming_cards = '<p class="empty-state" data-zh="暂无近期报告。">No talks are scheduled yet.</p>'
    upcoming_section = f"""<section class="section schedule-section" id="upcoming" aria-labelledby="upcoming-title">
<div class="section-head">
  <div>
    <h2 id="upcoming-title"><a class="section-title-link" href="./programme.html#upcoming" data-zh="近期报告">Upcoming talks</a></h2>
  </div>
</div>
<div class="talk-list">
{upcoming_cards}
</div>"""
    upcoming_section += "</section>"

    archive_link = ""
    if archive:
        archive_link = ('<p class="section-toggle"><a class="button button-outline archive-button" '
                        'href="./programme.html#archive" data-zh="查看全部往期报告">View all past talks</a></p>')

    cta = f"""<p class="cta-line">
<span data-zh="免费注册，面向所有职业阶段的研究者。">Registration is free and open to researchers at all career stages.</span>
<a href="./register.html" data-zh="报名参会 →">Register →</a>
</p>"""

    body = f"""{hero}
<div class="home-grid">
{about}
{details}
</div>
{upcoming_section}
{archive_link}
{cta}"""
    return page(
        site,
        page_key="index.html",
        title_en=site["name"],
        title_zh=site["nameZh"],
        description_en=site["description"],
        description_zh=site["descriptionZh"],
        body=body,
        scripts=("timezone.js",)
    )


def build_programme(site, talks):
    archive = ordered(talks, "archive")
    archive_control = ""
    archive_section = ""
    if archive:
        archive_control = """<p class="section-toggle">
  <button type="button" class="button button-outline archive-button" data-programme-archive-toggle aria-expanded="false">
    <span class="toggle-more" data-zh="查看往期报告">View past talks</span>
    <span class="toggle-less" data-zh="收起往期报告">Hide past talks</span>
  </button>
</p>"""
        archive_cards = "\n".join(talk_html(talk) for talk in archive)
        page_count = (len(archive) + 4) // 5
        page_buttons = "\n".join(
            f'<button type="button" class="page-button" data-page="{n}" '
            f'aria-label="Page {n}" data-zh-aria-label="第 {n} 页"'
            + (' aria-current="page"' if n == 1 else '')
            + f'>{n}</button>'
            for n in range(1, page_count + 1)
        )
        archive_section = f"""<section class="section schedule-section" id="archive" aria-labelledby="archive-title" hidden>
<div class="section-head">
  <div>
    <h2 id="archive-title" data-zh="往期报告">Past talks</h2>
  </div>
</div>
<div class="archive-search">
  <label for="archive-search" data-zh="搜索往期报告">Search past talks</label>
  <input id="archive-search" type="search" autocomplete="off" placeholder="Search by title or speaker" data-zh-placeholder="按题目或报告人搜索">
</div>
<p class="empty-state" data-archive-empty hidden data-zh="没有匹配的往期报告。">No matching past talks.</p>
<div class="talk-list" data-archive-list>
{archive_cards}
</div>
<nav class="archive-pagination" data-archive-pagination aria-label="Past talks pages" data-zh-aria-label="往期报告分页">
{page_buttons}
</nav>
</section>"""

    body = f"""{page_intro("", "", "Programme", "日程", "", "")}
<div class="tz-control">
  <label for="timezone-select" data-zh="显示时区">Show times in</label>
  <select id="timezone-select" data-timezone><option value="UTC">UTC</option></select>
</div>
<p class="note" data-zh="{attr(site["programmeNoteZh"])}">{escape(site["programmeNote"])}</p>
<noscript><p class="field-hint">Times are shown in UTC. Enable JavaScript to display them in your timezone.<br><span lang="zh-CN">时间以 UTC 显示。启用 JavaScript 可按你的时区显示。</span></p></noscript>
{section_html("upcoming", ordered(talks, "upcoming"),
              empty_en="No talks are scheduled yet. Check back soon.",
              empty_zh="暂无近期报告，请稍后再来。")}
{archive_control}
{archive_section}
<div class="section-cta">
  <a class="button button-outline" href="./submit-talk.html" data-zh="提交报告提案">Propose a talk</a>
</div>"""
    return page(
        site,
        page_key="programme.html",
        title_en="Programme · " + site["name"],
        title_zh="日程 · " + site["nameZh"],
        description_en="The seminar programme, with talk times converted to your local timezone.",
        description_zh="研讨会日程，报告时间会自动换算为你的本地时区。",
        body=body,
        scripts=("timezone.js", "programme.js"),
    )


def merged_participants(participants, talks):
    merged = []
    seen = {}
    def add(name, affiliation=""):
        name = (name or "").strip()
        if not name:
            return
        key = name.casefold()
        affiliation = (affiliation or "").strip()
        if key in seen:
            person = seen[key]
            if affiliation and not person.get("affiliation"):
                person["affiliation"] = affiliation
            return
        person = {"name": name}
        if affiliation:
            person["affiliation"] = affiliation
        seen[key] = person
        merged.append(person)
    for person in participants:
        add(person.get("name"), person.get("affiliation", ""))
    for talk in talks:
        add(talk.get("speaker"), talk.get("affiliation", ""))
    return merged


def speaker_slug(name):
    normalized = unicodedata.normalize("NFKD", name)
    ascii_name = normalized.encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_name.lower()).strip("-")
    if not slug:
        slug = hashlib.sha1(name.casefold().encode("utf-8")).hexdigest()[:10]
    return slug


def build_speaker_pages(site, talks, participants):
    people = {person["name"].casefold(): person for person in merged_participants(participants, talks)}
    groups = {}
    for talk in talks:
        name = (talk.get("speaker") or "").strip()
        if name:
            groups.setdefault(name.casefold(), []).append(talk)

    links = {}
    wanted = set()
    used_slugs = set()
    for key, speaker_talks in groups.items():
        person = people.get(key, {"name": speaker_talks[0]["speaker"]})
        name = person["name"]
        base_slug = speaker_slug(name)
        slug = base_slug
        counter = 2
        while slug in used_slugs:
            slug = f"{base_slug}-{counter}"
            counter += 1
        used_slugs.add(slug)
        filename = f"speaker-{slug}.html"
        wanted.add(filename)
        links[key] = filename

        ordered_talks = sorted(speaker_talks, key=lambda talk: (talk["date"], talk["id"]), reverse=True)
        cards = "\n".join(talk_html(talk) for talk in ordered_talks)
        affiliation = ""
        if person.get("affiliation"):
            affiliation = f'<p class="speaker-affiliation" lang="">{escape(person["affiliation"])}</p>'
        description_en = f"Talks by {name} in the Nonlocal Gravity Seminar."
        description_zh = f"{name} 在非局域引力研讨会中的报告。"
        body = f"""{page_intro("", "", name, name, description_en, description_zh)}
<p class="speaker-back"><a href="./participants.html" data-zh="← 返回参与者">← All participants</a></p>
{affiliation}
<div class="talk-list speaker-talks">
{cards}
</div>"""
        html = page(
            site,
            page_key=filename,
            title_en=f"{name} · {site['name']}",
            title_zh=f"{name} · {site['nameZh']}",
            description_en=description_en,
            description_zh=description_zh,
            body=body,
            scripts=("timezone.js",),
        )
        (ROOT / filename).write_text(html, encoding="utf-8")

    for old in ROOT.glob("speaker-*.html"):
        if old.name not in wanted:
            old.unlink()
    return links


def build_participants(site, participants, talks, speaker_links=None):
    people = merged_participants(participants, talks)
    if people:
        cards = []
        for person in people:
            name = person["name"]
            monogram = name.strip()[:1] or "·"
            affiliation = (f'<p class="person-affiliation" lang="">{escape(person["affiliation"])}</p>'
                           if person.get("affiliation") else "")
            href = (speaker_links or {}).get(name.casefold())
            if href:
                open_tag = f'<a class="person person-link" href="./{attr(href)}">'
                arrow = '<span class="person-arrow" aria-hidden="true">→</span>'
                close_tag = "</a>"
            else:
                open_tag = '<article class="person">'
                arrow = ""
                close_tag = "</article>"
            cards.append(f"""{open_tag}
  <span class="person-mark" aria-hidden="true">{escape(monogram)}</span>
  <div><p class="person-name" lang="">{escape(name)}</p>{affiliation}</div>
  {arrow}
{close_tag}""")
        listing = '<div class="people">' + "\n".join(cards) + "</div>"
        count = ('<p class="people-count" aria-live="polite">'
                 f'<span data-people-count>{len(people)}</span> '
                 '<span data-zh="人">people</span></p>')
        search = f"""<div class="people-search">
  <label for="participant-search" data-zh="搜索参与者">Search participants</label>
  <input id="participant-search" type="search" autocomplete="off" placeholder="Search by name or affiliation" data-zh-placeholder="按姓名或单位搜索">
</div>
<p class="empty-state" data-participant-empty hidden data-zh="没有匹配的参与者。">No matching participants.</p>"""
    else:
        listing = ('<p class="empty-state" data-zh="参与名单正在整理中。">'
                   'The participant list is being prepared.</p>')
        count = ""
        search = ""
    body = f"""{page_intro("", "", "Participants", "参与者", "", "")}
<div class="people-head">
  <h2 data-zh="{attr(site["participantsHeadingZh"])}">{escape(site["participantsHeading"])}</h2>
  {count}
</div>
{search}
{listing}
<p class="field-hint" data-zh="{attr(site["participantsNoteZh"])}">{escape(site["participantsNote"])}</p>"""
    return page(
        site,
        page_key="participants.html",
        title_en="Participants · " + site["name"],
        title_zh="参与者 · " + site["nameZh"],
        description_en="Speakers and attendees of the Nonlocal Gravity Seminar.",
        description_zh="非局域引力研讨会的报告人与参会者。",
        body=body,
        scripts=("participants.js",),
    )


def build_register(site):
    turnstile_widget, turnstile_script = turnstile_parts(site)
    note = ("Register once to attend the Nonlocal Gravity Seminar series. The organizers "
            "review every entry before it appears in the public participant list.")
    note_zh = ("填写一次即可登记参加非局域引力研讨会系列。每条报名都会由组织者确认后"
               "才出现在公开的参与者名单中。")
    steps = f"""<aside class="form-aside">
<p class="eyebrow" data-zh="接下来">What happens next</p>
<ol class="steps">
  <li><span class="step-number">01</span><div><p class="step-title" data-zh="提交表格">Submit the form</p><p class="step-text" data-zh="填写姓名、单位和邮箱。">Tell us your name, affiliation and email.</p></div></li>
  <li><span class="step-number">02</span><div><p class="step-title" data-zh="组织者审核">Organizers review</p><p class="step-text" data-zh="每条报名都会先经过审核。">Every entry is checked before publication.</p></div></li>
  <li><span class="step-number">03</span><div><p class="step-title" data-zh="出现在名单">Appear on the list</p><p class="step-text" data-zh="通过后才会加入参与者页面。">Approved names are added to the participants page.</p></div></li>
</ol>
</aside>"""
    body = f"""{turnstile_script}{page_intro("", "", "Registration", "参会注册", note, note_zh)}
<div class="form-layout">
<div class="form-card">
<form class="site-form" method="post" data-form="register" data-endpoint="{attr(site.get("formEndpoint", ""))}" novalidate>
  <div class="field-row">
    <div>
      <label for="reg-name" data-zh="姓名">Name</label>
      <input id="reg-name" name="name" autocomplete="name" maxlength="100" required>
    </div>
    <div>
      <label for="reg-affiliation" data-zh="单位（可选）">Affiliation (optional)</label>
      <input id="reg-affiliation" name="affiliation" autocomplete="organization" maxlength="200">
    </div>
  </div>
  <label for="reg-email" data-zh="邮箱">Email address</label>
  <input id="reg-email" name="email" type="email" autocomplete="email" maxlength="254" required>
  <p class="field-hint" data-zh="仅用于研讨会联络，不会公开。">Used only to contact you about the seminar. It is never published.</p>
  <label class="checkbox"><input type="checkbox" name="public" checked> <span data-zh="在公开的参与者页面列出我的姓名和单位。">List my name and affiliation on the public participants page.</span></label>
  <p class="field-hint" data-zh="组织者审核后才会公开。">Nothing is published until an organizer approves it.</p>
  {turnstile_widget}
  {honeypot()}
  <button type="submit" data-zh="提交报名">Submit registration</button>
</form>
<p class="form-status" role="status" aria-live="polite"></p>
<p class="form-switch"><span data-zh="想作报告？">Want to give a talk?</span> <a href="./submit-talk.html" data-zh="提交报告提案 →">Submit a talk proposal →</a></p>
</div>
{steps}
</div>"""
    return page(
        site,
        page_key="register.html",
        title_en="Registration · " + site["name"],
        title_zh="参会注册 · " + site["nameZh"],
        description_en="Register for the Nonlocal Gravity Seminar series.",
        description_zh="报名参加非局域引力研讨会系列。",
        body=body,
        scripts=("forms.js",),
    )


def build_submit_talk(site):
    turnstile_widget, turnstile_script = turnstile_parts(site)
    note = ("Propose a talk for the Nonlocal Gravity Seminar. The organizers will review "
            "your proposal and arrange a date. Titles, abstracts and references are "
            "published exactly as submitted.")
    note_zh = ("欢迎为非局域引力研讨会提交报告。组织者会审核并安排时间。题目、摘要和"
               "参考文献将按提交原文发布。")
    steps = f"""<aside class="form-aside">
<p class="eyebrow" data-zh="接下来">What happens next</p>
<ol class="steps">
  <li><span class="step-number">01</span><div><p class="step-title" data-zh="提交提案">Send your proposal</p><p class="step-text" data-zh="题目、摘要和参考文献，可使用你习惯的语言。">Title, abstract and references, in the language you prefer.</p></div></li>
  <li><span class="step-number">02</span><div><p class="step-title" data-zh="组织者审核">Organizers review</p><p class="step-text" data-zh="我们会与你联系安排报告时间。">We will contact you about scheduling.</p></div></li>
  <li><span class="step-number">03</span><div><p class="step-title" data-zh="按原文发布">Published as submitted</p><p class="step-text" data-zh="你的文字不会被翻译或改写。">Your text is not translated or edited.</p></div></li>
</ol>
</aside>"""
    body = f"""{turnstile_script}{page_intro("", "", "Submit a talk", "提交报告", note, note_zh)}
<div class="form-layout">
<div class="form-card">
<form class="site-form" method="post" data-form="talk" data-endpoint="{attr(site.get("formEndpoint", ""))}" novalidate>
  <label for="talk-title" data-zh="题目">Title</label>
  <input id="talk-title" name="title" maxlength="300" required>
  <div class="field-row">
    <div>
      <label for="talk-speaker" data-zh="报告人">Speaker</label>
      <input id="talk-speaker" name="speaker" autocomplete="name" maxlength="200" required>
    </div>
    <div>
      <label for="talk-affiliation" data-zh="单位（可选）">Affiliation (optional)</label>
      <input id="talk-affiliation" name="affiliation" autocomplete="organization" maxlength="200">
    </div>
  </div>
  <label for="talk-email" data-zh="邮箱">Email address</label>
  <input id="talk-email" name="email" type="email" autocomplete="email" maxlength="254" required>
  <p class="field-hint" data-zh="仅用于与报告人联络，不会公开。">Used only to contact the speaker. It is never published.</p>
  <label for="talk-date" data-zh="期望日期（可选）">Preferred date (optional)</label>
  <input id="talk-date" name="preferredDate" type="date">
  <label for="talk-abstract" data-zh="摘要">Abstract</label>
  <textarea id="talk-abstract" name="abstract" rows="8" maxlength="16000" required></textarea>
  <label for="talk-references" data-zh="参考文献（可选）">References (optional)</label>
  <textarea id="talk-references" name="references" rows="5" maxlength="16000"></textarea>
  <p class="field-hint" data-zh="{attr(FORM_HINT_REFERENCES_ZH)}">{FORM_HINT_REFERENCES}</p>
  <label for="talk-notes" data-zh="备注（可选）">Anything else? (optional)</label>
  <textarea id="talk-notes" name="notes" rows="3" maxlength="2000"></textarea>
  <p class="field-hint" data-zh="例如期望时间、设备需求等。">For example preferred time or AV needs.</p>
  {turnstile_widget}
  {honeypot()}
  <button type="submit" data-zh="提交报告提案">Submit proposal</button>
</form>
<p class="form-status" role="status" aria-live="polite"></p>
<p class="form-switch"><span data-zh="只想参会？">Only attending?</span> <a href="./register.html" data-zh="参会注册 →">Register to attend →</a></p>
</div>
{steps}
</div>"""
    return page(
        site,
        page_key="submit-talk.html",
        title_en="Submit a talk · " + site["name"],
        title_zh="提交报告 · " + site["nameZh"],
        description_en="Propose a talk for the Nonlocal Gravity Seminar.",
        description_zh="为非局域引力研讨会提交报告提案。",
        body=body,
        scripts=("forms.js",),
    )


def build_admin(site):
    github = site.get("github", {})
    configured = bool(github.get("siteRepo") and github.get("dataRepo"))
    setup = ""
    if not configured:
        setup = ('<p class="form-status error" id="admin-setup" data-zh="尚未配置 GitHub 仓库。请先在 '
                 'data/seminar.json 的 site.github 中填写 siteRepo 和 dataRepo，然后重新构建。">'
                 'GitHub repositories are not configured yet. Fill in site.github.siteRepo '
                 'and site.github.dataRepo in data/seminar.json, then rebuild.</p>'
                 '<p class="field-hint" id="admin-demo-link"><a href="./admin.html?demo=1" '
                 'data-zh="预览管理界面">Preview the admin interface</a></p>')
    token_note = ("Sign in with a GitHub fine-grained token that can read issues in the "
                  "private data repository and write contents in the public site repository. "
                  "The token stays in this browser tab and is cleared when the tab closes.")
    token_note_zh = ("使用 GitHub fine-grained token 登录：需要对私有数据仓库的 Issues 读权限，"
                     "以及对公开站点仓库的 Contents 写权限。token 只保存在当前浏览器标签页，"
                     "关闭标签页后清除。")
    config = json.dumps({
        "siteRepo": github.get("siteRepo", ""),
        "dataRepo": github.get("dataRepo", ""),
        "branch": github.get("branch") or "main",
    }, ensure_ascii=False).replace("</", "<\\/")
    body = f"""{page_intro("", "", "Administration", "管理后台",
                           "Review registrations and talk proposals before they are published.",
                           "审核报名与报告提案，决定是否公开发布。")}
{setup}
<section class="admin-login" id="login-panel">
<h2 data-zh="管理员登录">Administrator sign-in</h2>
<p class="note" data-zh="{attr(token_note_zh)}">{token_note}</p>
<form id="token-form" class="site-form" novalidate>
  <label for="admin-token" data-zh="GitHub token">GitHub token</label>
  <input id="admin-token" name="token" type="password" autocomplete="off" spellcheck="false" required>
  <button type="submit" data-zh="登录">Sign in</button>
  <p class="form-status" id="login-status" role="status" aria-live="polite"></p>
</form>
</section>
<section id="admin-panel" hidden>
  <div class="admin-toolbar">
    <span id="admin-user"></span>
    <button type="button" id="refresh" data-zh="刷新">Refresh</button>
    <button type="button" id="signout" class="secondary" data-zh="退出">Sign out</button>
  </div>
  <div class="admin-tabs" role="tablist">
    <button type="button" data-tab="registration" aria-selected="true" data-zh="报名">Registrations</button>
    <button type="button" data-tab="talk" aria-selected="false" data-zh="报告提案">Talk proposals</button>
    <button type="button" data-tab="manage" aria-selected="false" data-zh="报告管理">Manage talks</button>
    <button type="button" data-tab="content" aria-selected="false" data-zh="站点内容">Site content</button>
  </div>
  <p class="form-status" id="admin-status" role="status" aria-live="polite"></p>
  <div id="submissions" class="submissions"></div>
  <section id="manage-panel" class="admin-subpanel" hidden></section>
  <section id="content-panel" class="admin-subpanel" hidden></section>
</section>
<script type="application/json" id="admin-config">{config}</script>"""
    return page(
        site,
        page_key="admin.html",
        title_en="Administration · " + site["name"],
        title_zh="管理后台 · " + site["nameZh"],
        description_en="Review registrations and talk proposals.",
        description_zh="审核报名与报告提案。",
        body=body,
        scripts=("admin.js",),
        robots=True,
    )


def validate(data):
    site = data.get("site", {})
    for key in ("name", "nameZh", "year", "description", "descriptionZh",
                "about", "aboutZh", "scheduleNote", "scheduleNoteZh",
                "programmeNote", "programmeNoteZh", "tagline", "taglineZh",
                "participantsHeading", "participantsHeadingZh",
                "participantsNote", "participantsNoteZh"):
        if key not in site:
            raise ValueError(f"site.{key} is missing")
    if len(site["about"]) != len(site["aboutZh"]):
        raise ValueError("site.about and site.aboutZh must have the same number of paragraphs")
    endpoint = site.get("formEndpoint", "")
    if endpoint:
        parsed = urlsplit(endpoint)
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            raise ValueError("site.formEndpoint must be an http(s) URL or empty")
    clock = r"(?:[01][0-9]|2[0-3]):[0-5][0-9]"
    zone_pattern = r"UTC(?:[+-](?:(?:0[0-9]|1[0-3]):[0-5][0-9]|14:00))?"
    seen = set()
    for talk in data.get("talks", []):
        for key in ("id", "section", "date", "title", "speaker"):
            if not talk.get(key):
                raise ValueError(f"A talk is missing its {key}")
        if talk["id"] in seen:
            raise ValueError(f"Duplicate talk id: {talk['id']}")
        seen.add(talk["id"])
        if talk["section"] not in SECTIONS:
            raise ValueError(f"Talk {talk['id']} has an unknown section: {talk['section']}")
        date.fromisoformat(talk["date"])
        start, end = talk.get("start", ""), talk.get("end", "")
        if (start and not re.fullmatch(clock, start)) or (end and not re.fullmatch(clock, end)):
            raise ValueError(f"Talk {talk['id']} has an invalid start or end time")
        if bool(start) != bool(end):
            raise ValueError(f"Talk {talk['id']} needs both start and end times, or neither")
        if start and end <= start:
            raise ValueError(f"Talk {talk['id']} ends before it starts")
        if not re.fullmatch(zone_pattern, talk.get("timezone") or "UTC"):
            raise ValueError(f"Talk {talk['id']} has an invalid timezone")
        references = talk.get("references", [])
        if not isinstance(references, list):
            raise ValueError(f"Talk {talk['id']} has invalid references")
        for reference in references:
            if not isinstance(reference, dict) or not reference.get("text"):
                raise ValueError(f"Talk {talk['id']} has an empty reference")
            url = reference.get("url", "")
            if url:
                parsed = urlsplit(url)
                if parsed.scheme not in ("http", "https") or not parsed.hostname:
                    raise ValueError(f"Talk {talk['id']} has an invalid reference URL: {url}")
    participants = data.get("participants", [])
    if not isinstance(participants, list):
        raise ValueError("participants must be a list")
    for person in participants:
        if not isinstance(person, dict) or not person.get("name"):
            raise ValueError("Every participant needs a name")
    return site


def main():
    try:
        data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    except FileNotFoundError:
        print(f"Missing data file: {DATA_FILE}", file=sys.stderr)
        return 1
    except json.JSONDecodeError as error:
        print(f"{DATA_FILE} is not valid JSON: {error}", file=sys.stderr)
        return 1
    try:
        site = validate(data)
    except ValueError as error:
        print(f"Invalid data: {error}", file=sys.stderr)
        return 1

    raw_talks = data.get("talks", [])
    talks = effective_talks(raw_talks, site)
    participants = data.get("participants", [])
    speaker_links = build_speaker_pages(site, talks, participants)
    pages = {
        "index.html": build_index(site, talks),
        "programme.html": build_programme(site, talks),
        "participants.html": build_participants(site, participants, talks, speaker_links),
        "register.html": build_register(site),
        "submit-talk.html": build_submit_talk(site),
        "admin.html": build_admin(site),
    }
    for name, html in pages.items():
        (ROOT / name).write_text(html, encoding="utf-8")
    write_calendars(talks)
    print(f"Built {len(pages)} pages and {len(speaker_links)} speaker collections from "
          f"{DATA_FILE.relative_to(ROOT)} ({len(talks)} talks, {len(participants)} participants).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
