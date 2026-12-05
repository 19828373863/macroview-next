# MacroView Next v2.0 — 部署与无人值守上线指南

MacroView Next 采用**零后端、零外链 CDN、纯静态分片 JSON** 架构（全量数据仅约 `7 MB`），已内置 **100 项官方真实宏观指标（331,331 条观测点，1920–2026）、80 国 46 年经济竞赛与 7 维主权风险台、31 省 9×8 瓦片地图、6 大主视图、13 大机构分析模型、6 课 18 题宏观学院、115 条全站百科、`⌘K` 全域指令面板、出版级制图工坊、一键机构研报 v2.0 及全套主备自愈与多通道无人值守运维引擎**，任何静态托管平台均可实现 `$0/月` 全球边缘加速部署。

## 1. 本地预览、数据刷新与发布门禁

在项目根目录执行：

```bash
# 启动本地静态预览服务
python3 -m http.server 8080 --bind 127.0.0.1
```

浏览器打开 `http://127.0.0.1:8080/` 即可访问完整生产版 `index.html`。手动刷新全量数据并执行发布前双门禁与晨报摘要：

```bash
python3 -m unittest discover -s tests -v
python3 scripts/fetch_all.py
python3 scripts/build_global_economy.py
python3 scripts/build_cn_provinces.py
python3 scripts/verify_release.py
python3 scripts/notify_ops.py --dry-run
```

> 本地 macOS 无人值守定时同步与 `launchd` 安装说明详见 `docs/04-unattended-ops.md`（可一键运行 `bash scripts/install_local_cron.sh`）。

## 2. GitHub Pages 一键上线（推荐，免费）

1. 推送本地已完成里程碑的 `main` 分支到你的 GitHub 仓库：
   ```bash
   git remote add origin <你的 GitHub 仓库地址>
   git push -u origin main --tags
   ```
2. 在 GitHub 仓库 **Settings → Pages** 中：
   - Source 选择 **Deploy from a branch**；
   - Branch 选择 `main`，目录选择 `/ (root)`，保存即可自动发布（全站资源严格采用 `./web/` 与 `./data/` 相对路径，原生兼容子路径部署）。
3. （可选）在 **Settings → Secrets and variables → Actions** 中配置：
   - `FRED_API_KEY`（免费申请；未配置时亦会自动回退 FRED 公开 CSV）；
   - `OPS_WEBHOOK_URL`（飞书 / 钉钉 / Slack / 自定义 Webhook，用于每日定时同步完成后自动推送运维晨报与异常告警）。
   - `.github/workflows/update-data.yml` 已实现日更/周更解耦、全量单测 + `verify_release.py` 发布门禁，以及连续失败自动创建/更新并在恢复后自动关闭 GitHub Ops Issue。

## 3. Cloudflare Pages 一键上线（国内/全球更稳，免费）

1. 登录 Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git**。
2. 选择你的 MacroView Next 仓库，构建配置留空：
   - **Framework preset**: `None`
   - **Build command**: 留空
   - **Build output directory**: `/`（仓库根目录）
3. 保存后每次 GitHub Actions 自动提交新数据，Cloudflare Pages 都会在 15 秒内自动完成全球 CDN 刷新。

## 4. 绑定自定义域名

- **GitHub Pages**：在 Pages 设置页填入自定义域名，并在域名 DNS 解析处添加 `CNAME` 指向 `<username>.github.io`，勾选 **Enforce HTTPS**。
- **Cloudflare Pages**：在项目 **Custom domains** 中输入域名，按提示添加 `CNAME` 记录即可自动签发免费 SSL 证书。
