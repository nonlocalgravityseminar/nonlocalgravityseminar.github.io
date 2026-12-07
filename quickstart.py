#!/usr/bin/env python3
"""Build the site and serve a local-network preview with a working local admin.

Double-click 局域网预览.command on macOS, or run:

    python3 quickstart.py
    python3 quickstart.py --port 8080 --no-open
"""

import argparse
import base64
import errno
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import webbrowser
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
SITE = ROOT / "_site"
CACHE = ROOT / ".nlg"
DATA_FILE = ROOT / "data" / "seminar.json"
LOCAL_DATA = ROOT / ".local-admin"
LOCAL_ISSUES = LOCAL_DATA / "issues.json"
API_PREFIX = "/api/local-github"
API_LOCK = threading.Lock()
DEBUG = bool(os.environ.get("NLG_DEBUG"))

PUBLIC_FILES = (
    "index.html",
    "programme.html",
    "participants.html",
    "register.html",
    "submit-talk.html",
    "admin.html",
)


def debug(*args):
    if DEBUG:
        print("NLG:", *args, file=sys.stderr, flush=True)


def set_process_name():
    """Make the process show up as NLG in Activity Monitor (best effort)."""
    if sys.platform != "darwin":
        return
    try:
        import ctypes
        ctypes.CDLL(None).setprogname(b"NLG")
    except Exception:
        pass


def reexec_as_nlg():
    """On macOS, re-exec under a copy of Python named NLG.

    Activity Monitor derives the process name from the executable, so a
    symlink is not enough; a cached binary copy named NLG is.
    """
    if sys.platform != "darwin":
        return
    debug("start", sys.executable)
    if Path(sys.executable).name == "NLG":
        return

    candidates = [
        sys.executable,
        str(Path(sys.base_prefix) / "bin" / "python3"),
        "/opt/anaconda3/bin/python3",
        "/opt/homebrew/bin/python3",
        "/usr/local/bin/python3",
    ]
    seen = set()
    script = str(Path(__file__).resolve())
    for candidate in candidates:
        try:
            source = Path(candidate).resolve()
        except OSError:
            continue
        if source in seen or not source.is_file() or not os.access(source, os.X_OK):
            continue
        seen.add(source)

        try:
            prefix = subprocess.run(
                [str(source), "-c", "import sys; print(sys.base_prefix)"],
                capture_output=True, text=True, timeout=10
            )
        except (OSError, subprocess.SubprocessError):
            continue
        debug("candidate", source, "prefix", prefix.returncode,
              prefix.stdout.strip()[:80], prefix.stderr.strip()[:80])
        if prefix.returncode != 0 or not prefix.stdout.strip():
            continue

        target = CACHE / "NLG"
        temporary = CACHE / "NLG.tmp"
        try:
            CACHE.mkdir(parents=True, exist_ok=True)
            temporary.unlink(missing_ok=True)
            shutil.copy2(source, temporary)
            os.chmod(temporary, 0o755)
            env = dict(os.environ)
            env["PYTHONHOME"] = prefix.stdout.strip()
            check = subprocess.run(
                [str(temporary), "-c", "import sys"],
                capture_output=True, timeout=10, env=env
            )
            debug("check", check.returncode, check.stderr.decode()[:120] if check.stderr else "")
            if check.returncode != 0:
                temporary.unlink(missing_ok=True)
                continue
            os.replace(temporary, target)
            debug("exec", target)
            os.execve(str(target), [str(target), script, *sys.argv[1:]], env)
        except (OSError, subprocess.SubprocessError) as error:
            debug("error", repr(error))
            try:
                temporary.unlink(missing_ok=True)
            except OSError:
                pass
            continue


def lan_address():
    """Best-effort primary IPv4 address of this machine."""
    for target in ("8.8.8.8", "1.1.1.1"):
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.connect((target, 80))
            address = sock.getsockname()[0]
            if address and not address.startswith("127."):
                return address
        except OSError:
            pass
        finally:
            sock.close()
    try:
        address = socket.gethostbyname(socket.gethostname())
        return None if address.startswith("127.") else address
    except OSError:
        return None


def build():
    print("正在构建页面……", flush=True)
    result = subprocess.run([sys.executable, "build.py"], cwd=ROOT)
    if result.returncode != 0:
        raise SystemExit("构建失败，请检查上面的错误信息。")


def assemble():
    missing = [name for name in PUBLIC_FILES if not (ROOT / name).is_file()]
    if missing:
        raise SystemExit("缺少页面：" + "、".join(missing) + "。请先运行 python3 build.py。")
    if SITE.exists():
        shutil.rmtree(SITE)
    SITE.mkdir()
    for name in PUBLIC_FILES:
        shutil.copy2(ROOT / name, SITE / name)
    for page in ROOT.glob("speaker-*.html"):
        shutil.copy2(page, SITE / page.name)
    for name in ("assets", "calendar"):
        source = ROOT / name
        if source.is_dir():
            shutil.copytree(source, SITE / name)
    for name in (".nojekyll",):
        source = ROOT / name
        if source.is_file():
            shutil.copy2(source, SITE / name)


def submission_body(submission):
    payload = base64.b64encode(
        json.dumps(submission, ensure_ascii=False).encode("utf-8")
    ).decode("ascii")
    return f"<!-- nonlocal-submission:{payload} -->\n"


def seed_local_issues():
    """Create a couple of sample pending submissions for the local admin."""
    LOCAL_DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
    if LOCAL_ISSUES.exists():
        return
    created = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    issues = [
        {
            "number": 1,
            "title": "[Registration] Ada Lovelace",
            "state": "open",
            "created_at": created,
            "html_url": "#",
            "body": submission_body({
                "type": "registration",
                "name": "Ada Lovelace",
                "email": "ada@example.org",
                "affiliation": "Analytical Engine",
                "public": True,
            }),
        },
        {
            "number": 2,
            "title": "[Talk] Nonlocal kernels and memory",
            "state": "open",
            "created_at": created,
            "html_url": "#",
            "body": submission_body({
                "type": "talk",
                "title": "Nonlocal kernels and memory",
                "speaker": "Grace Hopper",
                "email": "grace@example.org",
                "affiliation": "US Navy",
                "preferredDate": "2027-01-15",
                "abstract": "A sample talk proposal for the local admin preview.",
                "references": "Reference | https://arxiv.org/abs/1234.5678",
                "notes": "Online",
            }),
        },
    ]
    LOCAL_ISSUES.write_text(json.dumps(issues, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def read_local_issues():
    try:
        return json.loads(LOCAL_ISSUES.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []


def write_local_issues(issues):
    LOCAL_DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
    LOCAL_ISSUES.write_text(json.dumps(issues, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def write_local_admin():
    """Create _site/admin-local.html with a config that points at the local API."""
    source = SITE / "admin.html"
    if not source.is_file():
        return
    html = source.read_text(encoding="utf-8")
    config = json.dumps({
        "siteRepo": "local/site",
        "dataRepo": "local/data",
        "branch": "main",
        "apiBase": API_PREFIX,
        "local": True,
    }, ensure_ascii=False)
    replacement = f'<script type="application/json" id="admin-config">{config}</script>'
    html = re.sub(
        r'<script type="application/json" id="admin-config">.*?</script>',
        replacement,
        html,
        count=1,
        flags=re.S,
    )
    (SITE / "admin-local.html").write_text(html, encoding="utf-8")


def patch_admin_links():
    """Point the footer Admin link in the LAN preview at the local admin."""
    for page in SITE.glob("*.html"):
        original = page.read_text(encoding="utf-8")
        updated = original.replace('href="./admin.html"', 'href="./admin-local.html"')
        if updated != original:
            page.write_text(updated, encoding="utf-8")


def refresh_site():
    build()
    assemble()
    write_local_admin()
    patch_admin_links()


class PreviewHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(SITE), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def log_message(self, format, *args):
        # Keep the terminal readable; errors still reach the browser.
        pass

    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def read_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length > 2_000_000:
            raise ValueError("Body too large")
        raw = self.rfile.read(length) if length else b""
        if not raw:
            return {}
        return json.loads(raw.decode("utf-8"))

    def local_api(self, method):
        path = urlsplit(self.path).path[len(API_PREFIX):] or "/"
        try:
            body = self.read_json() if method in ("POST", "PUT", "PATCH") else {}
        except (ValueError, json.JSONDecodeError):
            return self.send_json(400, {"message": "Invalid JSON"})

        with API_LOCK:
            if method == "GET" and path == "/user":
                return self.send_json(200, {"login": "local-preview"})
            if method == "GET" and path in ("/repos/local/site", "/repos/local/data"):
                repo = "local/site" if path.endswith("/site") else "local/data"
                return self.send_json(200, {"full_name": repo})
            if method == "GET" and path == "/repos/local/data/issues":
                issues = [issue for issue in read_local_issues() if issue.get("state") == "open"]
                issues.sort(key=lambda issue: issue.get("number", 0), reverse=True)
                return self.send_json(200, issues)
            if method == "GET" and path == "/repos/local/site/contents/data/seminar.json":
                if not DATA_FILE.is_file():
                    return self.send_json(404, {"message": "Missing data/seminar.json"})
                content = base64.b64encode(DATA_FILE.read_bytes()).decode("ascii")
                return self.send_json(200, {
                    "content": content,
                    "sha": "local",
                    "encoding": "base64",
                })
            if method == "PUT" and path == "/repos/local/site/contents/data/seminar.json":
                try:
                    encoded = body.get("content", "")
                    decoded = base64.b64decode(encoded)
                    parsed = json.loads(decoded.decode("utf-8"))
                except (ValueError, UnicodeDecodeError, json.JSONDecodeError):
                    return self.send_json(400, {"message": "Invalid seminar data"})
                previous = DATA_FILE.read_text(encoding="utf-8")
                try:
                    DATA_FILE.write_text(
                        json.dumps(parsed, ensure_ascii=False, indent=2) + "\n",
                        encoding="utf-8",
                    )
                    refresh_site()
                except BaseException as error:
                    DATA_FILE.write_text(previous, encoding="utf-8")
                    try:
                        refresh_site()
                    except BaseException:
                        pass
                    debug("local admin rebuild failed", repr(error))
                    return self.send_json(422, {"message": "The data did not pass validation"})
                return self.send_json(200, {
                    "content": {"sha": "local"},
                    "commit": {"sha": "local"},
                })
            comment = re.fullmatch(r"/repos/local/data/issues/(\d+)/comments", path)
            if method == "POST" and comment:
                return self.send_json(201, {"id": int(comment.group(1))})
            issue_path = re.fullmatch(r"/repos/local/data/issues/(\d+)", path)
            if method == "PATCH" and issue_path:
                number = int(issue_path.group(1))
                issues = read_local_issues()
                for issue in issues:
                    if issue.get("number") == number:
                        issue["state"] = body.get("state", "closed")
                        write_local_issues(issues)
                        return self.send_json(200, issue)
                return self.send_json(404, {"message": "Issue not found"})
            return self.send_json(404, {"message": "Not found"})

    def do_GET(self):
        path = urlsplit(self.path).path
        if path.startswith(API_PREFIX):
            return self.local_api("GET")
        if path in ("/admin", "/admin/"):
            self.send_response(302)
            self.send_header("Location", "/admin-local.html")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        super().do_GET()

    def do_POST(self):
        if urlsplit(self.path).path.startswith(API_PREFIX):
            return self.local_api("POST")
        self.send_error(405)

    def do_PUT(self):
        if urlsplit(self.path).path.startswith(API_PREFIX):
            return self.local_api("PUT")
        self.send_error(405)

    def do_PATCH(self):
        if urlsplit(self.path).path.startswith(API_PREFIX):
            return self.local_api("PATCH")
        self.send_error(405)


PreviewHandler.extensions_map[".ics"] = "text/calendar; charset=utf-8"


def make_server(host, start_port):
    for port in range(start_port, start_port + 20):
        try:
            server = ThreadingHTTPServer((host, port), PreviewHandler)
            return server, server.server_port
        except OSError as error:
            if error.errno in (errno.EADDRINUSE, errno.EACCES):
                continue
            raise
    raise SystemExit(f"端口 {start_port}–{start_port + 19} 都被占用，请用 --port 换一个端口。")


def main():
    parser = argparse.ArgumentParser(description="局域网预览非局域引力研讨会网站")
    parser.add_argument("--port", type=int, default=8000, help="起始端口，默认 8000")
    parser.add_argument("--host", default="0.0.0.0", help="监听地址，默认 0.0.0.0（局域网可访问）")
    parser.add_argument("--no-open", action="store_true", help="不要自动打开浏览器")
    parser.add_argument("--no-build", action="store_true", help="跳过重新构建，直接预览现有页面")
    args = parser.parse_args()

    reexec_as_nlg()
    set_process_name()

    if not args.no_build:
        build()
    assemble()
    seed_local_issues()
    write_local_admin()
    patch_admin_links()
    server, port = make_server(args.host, args.port)

    local_url = f"http://127.0.0.1:{port}/"
    address = lan_address()
    lan_url = f"http://{address}:{port}/" if address and args.host not in ("127.0.0.1", "localhost") else None

    print()
    print("Nonlocal Gravity Seminar — 局域网预览")
    print("=" * 44)
    print(f"本机：      {local_url}")
    print(f"本地后台：  {local_url}admin-local.html")
    if lan_url:
        print(f"局域网：    {lan_url}")
        print(f"局域网后台：{lan_url}admin-local.html")
        print("其他设备连同一个局域网后，用浏览器打开上面的地址。")
    hostname = socket.gethostname()
    if lan_url and hostname and not hostname.startswith("127."):
        print(f"主机名：    http://{hostname}:{port}/")
    print()
    print("本地后台无需 GitHub token：审核、编辑、删除会写入 data/seminar.json 并重建 _site/。")
    print("本地后台只在这个局域网预览中开放，请只在可信网络使用。")
    print("报名/报告提交表单仍需配置 Cloudflare Worker。")
    print("按 Control-C 停止。")
    print()
    sys.stdout.flush()

    if not args.no_open:
        webbrowser.open(local_url)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止。")
    finally:
        server.server_close()


if __name__ == "__main__":
    raise SystemExit(main())
