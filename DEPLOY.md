# MacroView Next v2.2 — 生产部署与无人值守上线指南

MacroView Next 采用**零外链 CDN、纯静态分片 JSON + 同源边缘函数**架构（发布文件约 `1,118` 个，远低于静态托管平台 `5,000` 文件上限），支持 **Tencent EdgeOne Pages**、**Cloudflare Pages** 与 **GitHub Pages** 部署。

---

## 1. 上线前一键预检命令

每次发布前在仓库根目录运行双门禁校验：

```bash
python3 -m unittest discover -s tests -v
python3 scripts/verify_release.py
```

输出 `[VERIFY_RELEASE PASSED]` 且全部测试 `OK` 即可推送上线。

---

## 2. EdgeOne Pages / Cloudflare Pages 全功能上线（推荐，含 `/api/v1` 与云同步）

部署至 EdgeOne Pages（如 `https://wherepageslead.site`）或 Cloudflare Pages 时，可同时获得静态前端与两个边缘函数能力：
- `edge-functions/api/v1/[[path]].js`：对外开放宏观数据 REST API（`/api/v1/indicators`、`/api/v1/batch`、`/api/v1/global`、`/api/v1/cn/provinces`、`/api/v1/cn/cities-house`、`/api/v1/cn/yield-curves`，支持 JSON / CSV）。
- `edge-functions/api/sb/[[path]].js`：Supabase 登录与多端收藏/工坊预设同源安全代理（`/api/sb/*`）。

### 构建与目录配置
- **Framework preset**: `None`（无需构建命令）
- **Build output directory**: `/`（仓库根目录）
- **Edge Functions 目录**：EdgeOne Pages 原生识别根目录 `edge-functions/`。（若部署到 Cloudflare Pages，可将 `edge-functions/` 软链或复制为 `functions/`）。

### 生产环境变量（可选）
| 变量名 | 用途 |
| :--- | :--- |
| `SUPABASE_URL` | `/api/sb/*` 代理转发的 Supabase 项目地址（未设置时使用默认上游） |
| `MACROVIEW_API_KEYS` | 可选，逗号分隔的 API Key 列表；未配置时 `/api/v1/*` 默认公开只读开放，配置后需请求头携带 `X-API-Key` 或 `Authorization: Bearer <key>` |

### 响应头与 Notion 小组件跨域嵌入注意
仓库根目录已内置 `_headers` 规则：
- `/index.html` 设置 `X-Frame-Options: SAMEORIGIN` 保护主站；
- `/embed.html` 设置 `Content-Security-Policy: frame-ancestors *`（**切勿在 CDN 控制台对 `/embed.html` 强制覆盖 `X-Frame-Options: DENY/SAMEORIGIN`**，否则云端 Notion `/embed` 与外部网页 `<iframe>` 将无法嵌入）；
- 建议在边缘控制台为 `/api/v1/*` 开启单 IP 速率限制（例如 `60–120 req/min`）并遵循 `Cache-Control: public, max-age=300` 边缘缓存。

---

## 3. GitHub Pages 纯静态部署（免服务器备选）

1. 在 GitHub 仓库 **Settings → Pages** 中选择 `Deploy from a branch` → `main` 分支 `/ (root)` 目录。
2. 全站前端与 `embed.html` 严格使用 `./web/` 与 `./data/` 相对路径，原生兼容子路径部署；纯静态托管下可直接访问 `./data/manifest_lite.json`、`./data/series/<id>.json` 与 `./data/openapi.json`。

---

## 4. GitHub Actions 每日无人值守数据同步

`.github/workflows/update-data.yml` 已配置每日双时段自动拉取（北京时间 `06:30` 欧美日夜间数据、`10:30` 中国宏观早间发布），自动执行单测门禁、6 分片口径库重编、`verify_release.py` 校验及异常自动开/关 GitHub Ops Issue。

在 GitHub 仓库 **Settings → Secrets and variables → Actions** 中按需配置：
- `FRED_API_KEY`：FRED 官方 API Key（未配置时自动降级公开 CSV 通道）；
- `OPS_WEBHOOK_URL`：飞书 / 钉钉 / Slack 运维晨报与异常告警 Webhook；
- `SUPABASE_URL` / `SUPABASE_ANON_KEY`：可选，用于定时保活 Supabase 免费实例。
