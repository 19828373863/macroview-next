# MacroView Next 零服务器多人登录配置指南（Supabase + GitHub Pages）

本方案全程免费（`$0/月`）、前端零外链 CDN，约 3 分钟即可上线多人注册、登录、找回密码与跨设备云同步。

## 第 1 步：创建免费 Supabase 项目（1 分钟）
1. 登录 Supabase 控制台，新建一个 Free Plan 项目（建议选择新加坡或东京节点，国内直连延迟较低）。
2. 打开左侧 **SQL Editor**，将仓库内 `supabase/schema.sql` 的全部内容粘贴并点击 **Run**。
   - 会自动创建 `public.user_states` 表并开启严格 **Row Level Security（RLS）**：任何已登录用户只能读写自己的行，无法窥探或篡改他人数据。

## 第 2 步：填写前端公开连接配置（1 分钟）
1. 在 Supabase 项目 **Project Settings -> API**（或 Data API / API Keys）中复制：
   - **Project URL**（形如 `https://xxxx.supabase.co`）
   - **Publishable / anon public key**（浏览器公开钥匙；切勿填 `service_role` 私钥！）
2. 填入仓库 `data/auth_config.json`：
   ```json
   {
     "provider": "supabase",
     "supabase_url": "https://你的项目ID.supabase.co",
     "supabase_anon_key": "你的_publishable_或_anon_key"
   }
   ```
3. 在 Supabase **Authentication -> URL Configuration** 中配置：
   - **Site URL**：你的 GitHub Pages 首页地址（如 `https://<用户名>.github.io/<仓库名>/`）
   - **Redirect URLs**：加入上述线上地址及本地调试地址 `http://127.0.0.1:8092/`，确保**邮箱确认与找回密码**跳转生效。

## 第 3 步：推送 GitHub 并开启自动运维与防休眠（1 分钟）
1. 将本地代码推送到 GitHub 仓库，并在 **Settings -> Pages** 选择 `Deploy from a branch` -> `main` -> `/ (root)`。
2. 在 GitHub 仓库 **Settings -> Secrets and variables -> Actions** 新增 2 个可选 Secret：
   - `SUPABASE_URL`：同上 Project URL
   - `SUPABASE_ANON_KEY`：同上 anon / publishable key
3. 仓库内 `.github/workflows/update-data.yml` 每天早晚两次自动同步 112 项宏观数据时，会顺带 ping 一次 Supabase 健康检查端点，彻底避免免费版 7 天无访问自动休眠。
4. （可选）再配置 `OPS_WEBHOOK_URL`（飞书 / 钉钉 / Slack Webhook）即可接收每日宏观晨报与数据异常告警。
