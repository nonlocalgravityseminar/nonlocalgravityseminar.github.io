# Nonlocal Gravity Seminar

非局域引力研讨会的静态网站。公开页面由 `data/seminar.json` 生成；报名和报告提案通过 Cloudflare Worker 写入一个**私有 GitHub 仓库的 Issues**，管理员在站内 `/admin.html` 审核后，才把内容提交回公开仓库并重新发布。

## 架构

```text
访客 ── 报名 / 提交报告 ──► Cloudflare Worker ──► 私有仓库 nonlocal-gravity-data 的 Issue
                                   │
                                   └─(可选) Resend 邮件提醒

管理员 ── /admin.html + GitHub token ──► 读取 Issue
                                   └──► 写入公开仓库 data/seminar.json
                                              │
                                              └──► GitHub Actions 重新构建 GitHub Pages
```

- **公开仓库**：网页、`data/seminar.json`、构建脚本、Worker 源码（不含任何隐私数据）。
- **私有仓库**：只存原始提交（姓名、邮箱、摘要等）。邮箱永远不进入公开仓库。
- **Cloudflare Worker**：收表单、校验、创建 Issue；免费额度足够一个研讨会使用。
- **管理员后台**：`admin.html`，用 fine-grained GitHub token 登录；token 只存在当前标签页的 `sessionStorage`，关闭标签页即清除。

## 目录

| 路径 | 作用 |
| --- | --- |
| `data/seminar.json` | 唯一内容数据源：站点信息、报告、参与者、GitHub / Worker 配置 |
| `build.py` | 生成 `index.html`、`programme.html`、`participants.html`、`register.html`、`submit-talk.html`、`admin.html` 和 `calendar/*.ics` |
| `assets/site.css` | 全站样式 |
| `assets/language.js` | 按访问者系统语言自动中英切换；手动切换只保留在当前标签页 |
| `assets/timezone.js` | 全站报告时间按访客自动检测或选择的时区显示 |
| `assets/forms.js` | 报名与报告提案表单 |
| `assets/admin.js` | 管理后台：读取 Issue、审核、写回数据 |
| `quickstart.py` | 构建并启动局域网静态预览（只读） |
| `局域网预览.command` | macOS 双击启动局域网预览 |
| `.nlg/` | 生成的进程名缓存（约 6 MB，gitignored，可安全删除） |
| `worker/` | Cloudflare Worker（表单接收端） |
| `.github/workflows/pages.yml` | 推送 `main` 后自动构建并发布 GitHub Pages |
| `calendar/` | 由 `build.py` 生成的 `.ics` 日历文件 |
| `backup-original/` | 改造前的旧版本快照，**不参与发布** |

## 本地预览

```sh
python3 build.py
python3 -m http.server 8000
```

打开 <http://localhost:8000/>。首页、日程（时间按本地时区显示）、参与者、报名页、报告提交页都可以直接看。

- 表单在 `site.formEndpoint` 为空时会提示“暂时不可用”，这是正常的；接入 Worker 后即可提交。
- 管理后台在 `site.github` 未配置时会禁用登录；配置后可用。
- 日历文件在 `calendar/` 下，也可以被浏览器直接订阅或导入。

## 局域网快速预览

想在手机、平板或另一台电脑上看，而不只是本机：

1. 双击 `局域网预览.command`（或运行 `python3 quickstart.py`）。
2. 终端会打印类似：

   ```text
   本机：      http://127.0.0.1:8000/
   本地后台：  http://127.0.0.1:8000/admin-local.html
   局域网：    http://192.168.1.23:8000/
   局域网后台：http://192.168.1.23:8000/admin-local.html
   ```

3. 让手机和电脑连同一个 Wi-Fi，在手机浏览器打开“局域网”那一行地址。

说明：

- 启动时会自动运行 `build.py`，把公开页面组装到 `_site/` 再提供服务；`backup-original/`、`worker/` 等目录不会直接暴露。
- 局域网预览带一个**本地管理后台**：`/admin-local.html`（建议直接保存这个地址；页脚不再放管理入口）。无需 GitHub token，自动登录；审核、编辑报告、删除报告、修改站点内容都会写入本地 `data/seminar.json`，然后自动重建 `_site/`。另一台电脑刷新页面即可看到效果。
- 本地后台只在这个局域网预览中开放，**任何能访问该端口的人都能修改本地数据**；请只在可信网络使用。首次启动会在 `.local-admin/` 生成两条示例待审提交；删掉 `.local-admin/` 后重启可重新生成。
- 默认监听 `0.0.0.0:8000`；端口被占用会自动往后找。可用 `--port 8080` 指定。
- 需要 Python 3；如果 macOS 提示找不到 `python3`，先安装 Xcode Command Line Tools 或 Homebrew Python。
- 启动后进程名显示为 **NLG**：在“活动监视器”里搜索 **NLG** 即可。实现方式是在 `.nlg/` 里缓存一个名为 `NLG` 的 Python 解释器副本（约 6 MB）；`.nlg/` 已加入 `.gitignore`，删掉后下次启动会自动重建，不影响网站。
- macOS 第一次运行可能弹出“是否允许 Python 接受传入网络连接”，选择允许。
- 本地后台不需要 GitHub，但**报名和报告提交表单**仍然需要按后文配置 Cloudflare Worker；线上正式管理后台也仍然使用 GitHub token。
- 常用参数：`--no-open`（不自动开浏览器）、`--no-build`（跳过重新构建，修改页面后想快速重启时用）。

### 打不开时

- **本机打不开**：确认终端最后显示的是 `http://127.0.0.1:端口/`，并且窗口没有关闭；地址里的端口要用终端实际打印的那个（默认 8000，被占用时会自动变成 8001、8002……）。
- **手机打不开**：Mac 和手机必须在**同一个局域网**。如果 Mac 只插了网线、Wi-Fi 关闭，手机连 Wi-Fi 时通常不在同一网段，这时 `10.x.x.x` 这类有线地址手机访问不到。打开 Mac 的 Wi-Fi，连接和手机相同的 Wi-Fi，然后重新双击启动；终端打印的“局域网”地址会变成 Wi-Fi 网段的地址。
- **双击后窗口一闪而过**：打开“终端”，执行：

  ```sh
  cd ~/Desktop/website
  ./局域网预览.command
  ```

  这样能看到具体错误。若提示无法访问桌面文件夹，到 **系统设置 → 隐私与安全性 → 文件与文件夹** 允许 Terminal 访问“桌面”。

- **报错 `can't open file 'quickstart.py': [Errno 1] Operation not permitted`**：这是 macOS 的隐私保护，不是文件权限。到 **系统设置 → 隐私与安全性 → 完全磁盘访问权限**，点 `+` 添加“终端 / Terminal”并打开开关；然后 **Command-Q 完全退出 Terminal**，重新打开再运行。若使用 iTerm、VS Code 或 Xcode 的终端，要给对应的 App 授权。
- 不想改隐私设置的话，可以把整个 `website` 文件夹移到 `~/Sites/` 这类不受桌面保护的位置，再双击运行。

## 修改内容

只改 `data/seminar.json`，然后运行 `python3 build.py`。

常用字段：

```json
{
  "site": {
    "name": "Nonlocal Gravity Seminar",
    "nameZh": "非局域引力研讨会",
    "year": 2026,
    "tagline": "…",
    "taglineZh": "…",
    "formEndpoint": "https://your-worker.workers.dev",
    "github": {
      "siteRepo": "USER/nonlocal-gravity",
      "dataRepo": "USER/nonlocal-gravity-data",
      "branch": "main"
    }
  },
  "talks": [
    {
      "id": "talk-2026-12-11",
      "section": "upcoming",
      "date": "2026-12-11",
      "start": "12:00",
      "end": "13:00",
      "timezone": "UTC",
      "title": "…",
      "speaker": "…",
      "affiliation": "",
      "abstract": "…",
      "references": [{"text": "…", "url": "https://arxiv.org/abs/…"}]
    }
  ],
  "participants": [{"name": "…", "affiliation": "…"}]
}
```

- `section` 只能是 `upcoming`（近期）或 `archive`（往期）。
- `timezone` 是数据里的**原始时区**（通常填 `UTC`，也可填 `UTC+08:00`）；页面显示时会统一换算成访客的本地时区。
- `start` / `end` 同时留空表示只显示日期。
- `references` 也可以由管理员从 “引文 | https://…” 的文本自动解析。
- `site.organizers` 为空时不显示组织者区块；`youtubeUrl` / `contactEmail` 为空时相应链接自动隐藏。

### 双语规则

- 界面文字（导航、标题、按钮、提示）通过 `data-zh` 属性切换。
- 界面默认跟随访问者系统语言：`navigator.language` 以 `zh` 开头显示中文，否则显示英文。页首的 English / 中文 只临时覆盖当前标签页；关闭标签页或新开标签页会恢复系统语言。
- 报告的题目、报告人、摘要、参考文献，以及参与者姓名/单位，全部按录入原文输出（`lang=""`），**不做机器翻译**。报告人提交的内容在管理员审核与发布过程中也保持原文。
- 日期月份会跟随界面语言切换。
- 首页和日程页的所有报告时间都按访客时区显示：默认自动检测；手动选择的时区只保留在当前标签页，关闭标签页后下次打开恢复自动。
- 首页 Hero 和 Details 卡片里的“下一场报告”会显示下一场报告的实际本地日期和时间（随选择器实时更新），不再只显示“Local times”这类说明。
- 没有 JavaScript 时会回退为 UTC，并显示提示。

### 时间显示

- 数据里的 `timezone` 是报告原始时区；页面显示时统一换算为访客本地时间。
- 时区控件在首页 Details 卡片和日程页顶部，两处共用当前标签页的 `sessionStorage` 选择。
- 若访客的时区无法自动检测，默认使用 UTC，可手动选择。
- 日历 `.ics` 文件内部使用 UTC 时间，导入日历后会由日历应用按本地时区显示。
- 时区选择的第一项是“自动（检测到的时区）”。手动选择只保存在当前标签页（`sessionStorage`）；关闭标签页/浏览器，或重新选择“自动”，就会恢复自动检测。不设 1 小时过期。
- 页面不再显示“已选择 …（检测到 …）”这类对比状态；下拉框本身显示当前是 `Auto — …` 还是某个手动时区。
- 旧版本把手动选择存在 `localStorage` 里，可能让另一台电脑一直显示同一个时区。新版本会自动清掉这个旧值；在另一台电脑上硬刷新一次即可恢复本机时区。
- 局域网预览的 `/admin` 会自动跳转到本地管理后台 `/admin-local.html`；`/admin.html` 仍是需要 GitHub token 的线上后台页。

## 第一次部署

### 1. 公开站点仓库与 GitHub Pages

1. 新建公开仓库，例如 `nonlocal-gravity`。
2. 在本地网站目录执行：

   ```sh
   git init
   git add .
   git commit -m "Initial seminar site"
   git branch -M main
   git remote add origin git@github.com:USER/nonlocal-gravity.git
   git push -u origin main
   ```

3. 仓库 **Settings → Pages → Build and deployment → Source** 选 **GitHub Actions**。
4. 推送后 `.github/workflows/pages.yml` 会自动运行；站点地址通常是 `https://USER.github.io/nonlocal-gravity/`。

> 发布内容只包含网页、`assets/`、`calendar/` 和 `.nojekyll`；`backup-original/`、`worker/`、旧后端文件不会出现在 Pages 上。

### 2. 私有数据仓库

1. 新建**私有**仓库，例如 `nonlocal-gravity-data`，勾选初始化 README。
2. 用它存提交：Worker 会在里面创建标题为 `[Registration] …` / `[Talk] …` 的 Issue。
3. 在仓库 **Watch → All activity**，并确认 GitHub 通知邮箱已开启，这样每个新提交都会发邮件。

### 3. 两个 GitHub token

都在 **Settings → Developer settings → Personal access tokens → Fine-grained tokens** 创建，设置较短有效期。

| Token | 用途 | 权限 |
| --- | --- | --- |
| **Worker token** | Cloudflare Worker 创建 Issue | 仅 `nonlocal-gravity-data`：Issues **Read and write**、Metadata **Read** |
| **Admin token** | `/admin.html` 审核并发布 | `nonlocal-gravity-data`：Issues **Read and write**；`nonlocal-gravity`：Contents **Read and write**；两个仓库 Metadata **Read** |

不要把 token 写进任何文件或提交到仓库。

### 4. Cloudflare Worker

```sh
cd worker
npx wrangler login
```

编辑 `worker/wrangler.toml`：

```toml
[vars]
GITHUB_REPO = "USER/nonlocal-gravity-data"
ALLOWED_ORIGINS = "https://USER.github.io,http://127.0.0.1:8000"
```

然后设置密钥并部署：

```sh
npx wrangler secret put GITHUB_TOKEN     # 粘贴 Worker token
npx wrangler deploy
```

部署成功后会得到一个地址，例如：

```text
https://nonlocal-gravity-forms.USER.workers.dev
```

验证：

```sh
curl https://nonlocal-gravity-forms.USER.workers.dev/health
# {"ok":true}
```

### 5. 填回配置并发布

编辑 `data/seminar.json`：

```json
"formEndpoint": "https://nonlocal-gravity-forms.USER.workers.dev",
"github": {
  "siteRepo": "USER/nonlocal-gravity",
  "dataRepo": "USER/nonlocal-gravity-data",
  "branch": "main"
}
```

```sh
python3 build.py
git add .
git commit -m "Connect forms and admin"
git push
```

等 Actions 完成后，报名页和报告提交页就可以用了，`/admin.html` 也可以登录。

### 6. 邮件提醒

两种方式可以同时用：

1. **GitHub 通知（无需额外服务）**：管理员 Watch 私有数据仓库，GitHub 会把新 Issue 发到邮箱。
2. **Resend（可选，更及时）**：注册 Resend，创建 API key，然后：

   ```sh
   cd worker
   npx wrangler secret put RESEND_API_KEY
   npx wrangler secret put ADMIN_EMAIL
   npx wrangler secret put EMAIL_FROM
   npx wrangler deploy
   ```

   `EMAIL_FROM` 需要是 Resend 已验证的域名；测试阶段可用
   `Nonlocal Gravity Seminar <onboarding@resend.dev>`，但只能发到 Resend 账户自己的邮箱。邮件发送失败不会影响 Issue 创建。

## 管理员使用

线上管理后台：打开 `https://USER.github.io/nonlocal-gravity/admin.html`，粘贴 **Admin token** 后使用。局域网预览则直接打开 `http://IP:8000/admin-local.html`，无需 token，改动只写本地。页脚不再放管理入口；请保存这个地址。

四个标签：

1. **Registrations／报名**：查看姓名、邮箱、单位、是否同意公开。点 **Approve & publish** 把姓名/单位写入参与者页；如果对方选择不公开，按钮是 **Approve (keep private)**，只关闭 Issue，不发布。
2. **Talk proposals／报告提案**：核对题目、摘要、文献，填写日期、起止时间、时区、栏目，点 **Approve & publish**。报告文字按提交原文写入。
3. **Manage talks／报告管理**：编辑已发布报告的题目、报告人、单位、日期时间、栏目、摘要和参考文献；也可以删除报告。报告正文保持原文，不做自动翻译。
4. **Site content／站点内容**：修改 Hero 标语、About 的每一段、Details 下的说明文字，每项都有 **English** 和 **中文** 两栏；可以增删 About 段落。

保存后 GitHub Actions 大约 1 分钟内重新发布网站。

### 预览管理界面（不需要 GitHub）

还没配置 GitHub 时，管理页会显示配置提示。点 **Preview the admin interface**，或直接打开：

```text
/admin.html?demo=1
```

会显示带示例数据的完整后台界面（报名、报告提案、报告管理、站点内容）；所有保存/删除按钮都是禁用的，只用于查看布局。配置好 token 后才是真实后台。

> 只有站点静态文字（标语、About、说明）是中英两份。报告正文按报告人提交时的原文保存和显示，不做机器翻译——这是之前确定的原则。

> token 只保存在当前标签页。关闭标签页或点 Sign out 后需要重新粘贴。建议给 token 设置 7–30 天有效期。

## 安全与隐私

- 报名邮箱只存在私有仓库 Issue 中，不进入公开页面或公开仓库。
- 报名者只有管理员批准且本人勾选公开后才会出现在参与者名单；所有已发布报告的报告人会**自动并入**参与者页，同名/同一人多次报告只显示一次。
- 点击参与者卡会打开该报告人的 **speaker collection**，列出他/她在本系列的全部报告；同一人多次报告共用这个页面。
- 参与者页支持按姓名或单位搜索；日程页的往期报告默认折叠，支持按题目/报告人搜索，并且每 5 条分页加载。
- Worker token 只有数据仓库的 Issues 写权限，即使泄露也不能改公开站点。
- 建议在 Cloudflare 控制台给 Worker 加一条 **Rate limiting** 规则（例如每个 IP 每分钟 10 次），防刷单。
- 表单已有蜜罐字段和“至少 2 秒”提交时间检查，但这不是验证码；公开后建议开启 Cloudflare 的托管规则或 Turnstile。
- 管理员页面是公开的静态页，但没有 token 无法读取私有 Issue。不要在公共电脑上登录。

## 已知限制

- GitHub Pages 是纯静态的，审核后需要等 Actions 重建，通常 1 分钟内生效。
- 目前不会给报名者自动发确认邮件；如需，可在 Worker 里复用 Resend。
- Zoom / 会议链接不存在仓库里，由组织者另行发送。
- 日历 `.ics` 由构建生成；改时间后需要重新构建并发布。

## 旧版备份

`backup-original/` 是改造前的完整快照（包括旧的 Python 本地服务器、管理员后台和 SQLite 报名）。它不参与新站构建，也不会发布到 GitHub Pages。需要旧版时按其中的 `README-BACKUP.md` 操作。

## 常见问题

**表单提示“暂时不可用”**
检查 `site.formEndpoint` 是否已填、是否执行过 `build.py` 并推送；Worker 是否部署成功。

**浏览器控制台报 CORS / 403**
`ALLOWED_ORIGINS` 必须包含页面的完整 origin（例如 `https://USER.github.io`，不带路径）。自定义域名也要加进去。

**管理员登录 401 / 403**
token 过期，或缺少 Issues / Contents 权限，或不属于对应仓库。

**通过后网站没变**
看公开仓库的 Actions 是否成功；确认 Pages 的 Source 是 GitHub Actions。

**邮件没收到**
检查私有仓库的 Watch 设置、垃圾邮件；用 Resend 时检查域名验证和 `EMAIL_FROM`。
