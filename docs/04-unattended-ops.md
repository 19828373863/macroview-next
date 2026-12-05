# 04 — MacroView Next 无人值守自愈运维指南

本文档定义 MacroView Next（72 项核心宏观指标 + 80 国全球宽表 + 31 省市公报）的云端与本机无人值守运维架构、数据新鲜度 SLA、熔断降级机制与告警处置 SOP。

## 1. 云端 GitHub Actions 自愈流水线

工作流文件位于 `.github/workflows/update-data.yml`，采用以下设计：

- **双时段高频 + 周频解耦**：
  - 每日 UTC `02:30`（北京时间 `10:30`）与 `22:30`（北京时间 `06:30`）自动拉取 72 项核心指标与 31 省市校验，单次耗时 `< 60 秒`。
  - World Bank 80 国宽表与历史排位赛仅在**每周日 UTC** 或手动 `workflow_dispatch`（勾选 `force_global: true`）时重建，节省云端 Runner 配额。
- **双门禁零坏数据提交**：
  1. 门禁 1：`python3 -m unittest discover -s tests -v`
  2. 门禁 2：`python3 scripts/verify_release.py`（核验 72 项配置/manifest/series 一致性、0 NaN/Inf、日期严格递增、100% 百科覆盖、相对路径无根绝对前缀）
- **自愈告警闭环**：
  - 当 `data/health.json` 的 `overall_status == "critical"` 或任意指标 `consecutive_failures >= 3` 时，自动创建或追加评论至 `[Ops Alert] MacroView Data Pipeline Degraded` Issue（不重复刷屏）。
  - 当后续轮次自愈恢复为 `healthy` 时，自动在原 Issue 回复恢复报告并关闭 Issue。

## 2. 主备降级链与数据新鲜度 SLA

### 2.1 多源自动降级 (`fallback_upstreams`)
- 关键跨境指标配置了主备上游（例如 `us_10y_yield`：东方财富 → FRED `DGS10`；`us_10y2y_spread`：东方财富 → FRED `T10Y2Y`；`us_usdcny`：FRED `DEXCHUS` → DBnomics `ECB/EXR`）。
- 主源异常或校验不通过时自动切换备源并标记 `used_fallback: true`；全部源失败时触发**零破坏保护**，完整保留旧版历史 JSON 并递增 `consecutive_failures`。

### 2.2 频率新鲜度 SLA 标准

| 数据频次 | 绿色新鲜 (`fresh`) | 黄色预警 (`warn`) | 红色滞后 (`stale`) |
| :--- | :--- | :--- | :--- |
| 日频 (`D`) | `≤ 14 天` | `15 – 28 天` | `> 28 天` |
| 周频 (`W`) | `≤ 21 天` | `22 – 40 天` | `> 40 天` |
| 月频 (`M`) | `≤ 70 天` | `71 – 115 天` | `> 115 天` |
| 季频 (`Q`) | `≤ 150 天` | `151 – 220 天` | `> 220 天` |
| 年频 (`Y`) | `≤ 450 天` | `451 – 750 天` | `> 750 天` |

## 3. 本机 macOS 无人值守同步

- 手动执行一次完整同步（含防重入锁与 2MB 日志轮转写入 `logs/sync.log`）：
  ```bash
  ./scripts/run_unattended_sync.sh
  # 如需同时更新 World Bank 全球宽表：
  ./scripts/run_unattended_sync.sh --with-global
  ```
- 生成 macOS `launchd` 定时任务配置文件（每日 `06:40` 与 `10:40`）：
  ```bash
  ./scripts/install_local_cron.sh
  ```
  脚本仅生成 `~/Library/LaunchAgents/com.macroview.sync.plist` 并打印启停命令，由用户自主决定是否加载。

## 4. 告警处置 SOP 与未来本地扩展

1. **查看监控台**：点击网站页脚「● 系统健康 / 血缘监控台」弹窗，或直接查阅 `data/health.json`，定位具体出错的 `id` 与 `error`。
2. **单指标复测**：使用 `python3 scripts/fetch_all.py --only <indicator_id>` 快速复现与验证修复。
3. **可选本机商业数据源扩展（如 `ifind_local.py`）**：未来如需在本机接入同花顺 iFinD 等桌面终端数据源，可新增 `scripts/adapters/ifind_local.py` 并配置 `optional_local: true`；在云端 GitHub Actions 中通过 `--skip-adapters ifind_local` 自动跳过并保留磁盘已同步序列，确保云端 CI 100% 绿灯。

## 5. 多通道无人值守告警与晨报引擎 v2.0 (`scripts/notify_ops.py`)

- 每次同步完成后自动执行 `python3 scripts/notify_ops.py`，汇总 `data/health.json` 与 `data/manifest.json`（覆盖全部 100 项官方指标），原子生成 `data/ops_digest.json`（含健康总态、异常告警与全站近 5 年 `≥95%` / `≤5%` 极端宏观异动 Top 6）。
- **多通道 Webhook 自动识别**：在 GitHub Actions Secrets 或本机环境变量中配置 `OPS_WEBHOOK_URL`，脚本自动识别并格式化为：
  - **飞书（Feishu / Lark）**：`open.feishu.cn` / `larksuite.com`
  - **钉钉（DingTalk）**：`oapi.dingtalk.com`
  - **Slack**：`hooks.slack.com`
  - **通用 JSON Webhook**：其他任意 HTTPS 地址
- 本地离线演练命令：`python3 scripts/notify_ops.py --dry-run`。
