# MacroView Next — 部署与上线指南

MacroView Next 采用**零后端、零外链 CDN、纯静态分片 JSON** 架构，已内置 **50 项官方真实宏观指标、7 大机构级分析模型、50/50 宏观知识百科与一键 PDF/Markdown 研报生成器**，任何静态托管平台均可实现 `$0/月` 全球边缘加速部署。

## 1. 本地预览与数据刷新

在项目根目录执行：

```bash
# 启动本地静态预览服务
python3 -m http.server 8080
```

浏览器打开本地 `8080` 端口即可访问完整生产版 `index.html`。如需手动刷新本地数据：

```bash
python3 -m unittest discover -s tests -v
python3 scripts/fetch_all.py
python3 scripts/build_global_economy.py
python3 scripts/build_cn_provinces.py
```

## 2. GitHub Pages 一键上线（推荐，免费）

1. 初始化仓库并推送到 GitHub：
   ```bash
   git init
   git add .
   git commit -m "feat: initial MacroView Next release"
   git branch -M main
   git remote add origin <你的 GitHub 仓库地址>
   git push -u origin main
   ```
2. 在 GitHub 仓库 **Settings → Pages** 中：
   - Source 选择 **Deploy from a branch**；
   - Branch 选择 `main`，目录选择 `/ (root)`，保存即可自动发布。
3. （可选）在 **Settings → Secrets and variables → Actions** 中添加 `FRED_API_KEY`（在圣路易斯联储官网免费申请），启用 `.github/workflows/update-data.yml` 每日自动更新（北京时间 `10:30` 与 `06:30` 双时段执行，未配置 Key 时亦会自动回退 FRED 公开 CSV）。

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
