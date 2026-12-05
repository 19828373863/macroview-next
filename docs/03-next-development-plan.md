# 03 — 下一步详细研发与验收规划（2026-12-05）

> 本文档基于对当前代码库（`config/`、`scripts/`、`data/`、`prototype/`）的实机盘点制定，明确当前研发断点、四阶段详细技术方案、验收清单与工程红线，可直接作为后续编码落地的执行蓝图。

## 1. 当前项目进度与断点诊断

### 1.1 已就绪资产
- **架构与数据源实测文档**：`docs/01-architecture-plan.md` 与 `docs/02-data-sources-verified.md` 已明确「声明式配置 + 离线 Python 抓取 + 静态分片 JSON」架构与免费合规数据源路线。
- **指标注册表（`config/indicators.yaml`）**：已声明 18 个初始指标（东方财富 13 个中国宏观与中美国债序列 + DBnomics 欧央行利率 1 个 + 美国财政部国债 1 个 + FRED 美国核心宏观 3 个）。
- **数据抓取框架（`scripts/`）**：已完成 `fetch_all.py`、`config_loader.py`、`validator.py`（ISO 日期归一化、行数跌幅 >20% 熔断保护、`.tmp` 原子写盘）以及 `eastmoney`、`dbnomics`、`us_treasury`、`fred` 四个适配器与 `http_client.py`（含 `curl` 回退）。
- **已落盘真实序列（`data/series/`）**：已成功抓取并生成 13 个东方财富指标 JSON（`cn_gdp_yoy`、`cn_cpi_yoy`、`cn_ppi_yoy`、`cn_pmi_mfg`、`cn_m2_yoy`、`cn_fx_reserve`、`cn_retail_yoy`、`cn_ind_yoy`、`cn_export_yoy`、`cn_lpr_5y`、`cn_10y_yield`、`us_10y_yield`、`us_10y2y_spread`，数据更新至 2026-11/12）。
- **现代前端原型（`prototype/macroview-demo.html`）**：已完成浅色/暗黑双主题（WCAG AAA 高对比度）、窄屏原生 `<dialog>` 抽屉、Canvas 双轴图表、历史明细表、CSV 导出与 AI 解读弹窗交互。

### 1.2 核心待解决断点
1. **`data/manifest.json` 尚未生成**：`fetch_all.py` 目前在全部 18 个指标串行执行完毕后才写一次 `manifest.json`；上次运行至后 5 个海外指标（`eu_ecb_rate`、`us_public_debt`、`us_cpi_yoy`、`us_fed_funds`、`us_unrate`）时因本机网络/TLS 阻塞中断，导致首屏必需的 `data/manifest.json` 缺失。
2. **核心指标覆盖度待扩充**：`docs/02-data-sources-verified.md` 中已实测秒通的 M1、社融/新增信贷、固定资产投资、非制造业 PMI、贸易顺差、黄金储备、SHIBOR 拆借利率等尚未录入 `config/indicators.yaml`（距离 Phase 1 目标 25–30 个核心指标尚差约 10–12 个）。
3. **前端原型仍绑定静态假数据**：`prototype/macroview-demo.html` 第 272 行 `const INDICATORS = [...]` 仍为内置模拟数据，尚未改为 `fetch` 真实 `manifest.json` 与 `series/*.json`，且缺少跨频率（季/月/日）双轴时间对齐算法。

## 2. 分阶段研发路线总览

| 研发阶段 | 核心目标 | 关键交付产物 | 技术栈与运行环境 | 预计工时 |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 1A：数据管线收尾与扩充** | 补齐 `manifest.json`，强化超时隔离，指标扩至 28+ | 完整 `data/manifest.json`、`data/series/*.json`、管线单测 | Python 3 标准库 + `requests` / `curl` 回退 | 1–1.5 小时 |
| **Phase 1B：前端真数据化与双轴引擎** | 移除硬编码假数据，实现跨频率对齐、区间筛选与利差计算 | 动态版前端工作台（`index.html` + 模块化 ES 脚本） | 原生 ES Module + Canvas + `python3 -m http.server` | 1.5–2 小时 |
| **Phase 2：全球宽表与云端自动化** | 新增全球百国对比、动态图及海外节点每日定时更新 | `global_economy.json`、`.github/workflows/`、线上静态站 | World Bank API + GitHub Actions + Cloudflare Pages | 3–4 小时 |
| **Phase 3：工程化迁移与 AI 原生能力** | 多路由组件化重构、ECharts 深度交互、流式 AI 解读与日历 | `Next.js` 静态导出工程、自定义公式制图器、财经日历模块 | Node LTS + Next.js + Tailwind + ECharts 5 + TanStack Table | 按需迭代 |

## 3. 各阶段详细技术实施方案

### 3.1 Phase 1A：数据管线加固、断点修复与指标扩充

1. **异常兜底写盘与本机快速参数（`scripts/fetch_all.py` & `scripts/adapters/http_client.py`）**
   - 新增 `--skip-adapters`（例如 `--skip-adapters fred` 供本机免代理极速调试）与 `--timeout` 参数。
   - 使用 `try...finally` 捕获 `KeyboardInterrupt` 或单适配器超时异常：只要存在任意已验证通过的新序列或磁盘缓存序列，退出前均原子写出有效的 `data/manifest.json`，彻底杜绝「有 `series/*.json` 无 `manifest.json`」的半成品状态。
   - 在 `manifest.json` 指标元数据中预计算 `chg`（较上期变动值）与 `percentile_5y`（近 5 年分位数），减轻前端首屏计算负担。

2. **高频序列过滤与体积裁剪（`scripts/adapters/eastmoney.py`）**
   - 当前日频国债 JSON 约 112–123 KB；后续接入 `RPT_IMP_INTRESTRATEN`（SHIBOR 总量逾 19.5 万行）时，若全表拉取会导致单文件膨胀至数 MB。
   - 在 `eastmoney.py` 的 `upstream` 配置中支持 `filters`（例如匹配期限品种代码或传入东方财富 API 原生 `filter=(INDICATOR_TYPE="001")` 参数）及 `min_date`（默认截取 `2000-01-01` 以来数据）。

3. **扩充 `config/indicators.yaml` 至 28–30 个核心指标**
   - **中国宏观与货币金融（东方财富实测源）**：
     - `cn_pmi_nonmfg`：中国官方非制造业商务活动 PMI（`RPT_ECONOMY_PMI` -> `NMAKE_INDEX`，荣枯线 `50.0`）
     - `cn_m1_yoy`：中国 M1 货币供应同比（`RPT_ECONOMY_CURRENCY_SUPPLY` -> `CURRENCY_SAME`，用于计算 M1-M2 剪刀差）
     - `cn_rmb_loan`：中国新增人民币贷款当月值（`RPT_ECONOMY_RMB_LOAN`）
     - `cn_fai_yoy`：中国城镇固定资产投资累计同比（`RPT_ECONOMY_ASSET_INVEST`）
     - `cn_trade_balance`：中国当月贸易差额（`RPT_ECONOMY_CUSTOMS`）
     - `cn_gold_reserve`：中国官方黄金储备（`RPT_ECONOMY_GOLD_CURRENCY`）
     - `cn_lpr_1y`：中国 1 年期 LPR（`RPTA_WEB_RATE` -> `LPR1Y`）
     - `cn_2y_yield`：中国 2 年期国债收益率（`RPTA_WEB_TREASURYYIELD`）
     - `cn_shibor_on`：SHIBOR 隔夜拆借利率（`RPT_IMP_INTRESTRATEN`）
   - **欧美与全球大宗汇率（ECB / FRED / DBnomics 源）**：
     - `eu_eurusd` / `eu_eurcny`：欧洲央行官方欧元兑美元、欧元兑人民币日频汇率
     - `us_core_cpi_yoy`：美国核心 CPI 同比（FRED `CPILFESL`，`transform: yoy_pct`）
     - `us_payems_chg`：美国非农就业人数月度环比变动（FRED `PAYEMS`，新增 `transform: mom_diff`）
     - `us_wti_crude`：WTI 原油现货价格（FRED `DCOILWTICO`）
     - `us_usdcny`：美元兑在岸人民币汇率（FRED `DEXCHUS`）

4. **FRED 版权合规与动态衰退阴影带（`scripts/adapters/fred.py`）**
   - 在配置 `FRED_API_KEY` 时请求 `fred/series` 元数据接口，自动检测并排除包含第三方 `copyright` 限制的序列，并在前端保留官方数据源归因。
   - 新增 `USREC`（NBER 美国衰退期 0/1 月频序列）解析逻辑，将连续取值为 `1` 的区间自动合并为 `[{"start": "YYYY-MM-DD", "end": "YYYY-MM-DD", "label": "..."}]` 写入 `manifest.json` 的 `recessions_us`，无网或未拉取时平滑回退至内置常量。

### 3.2 Phase 1B：前端原型真数据化与跨频率双轴时间引擎

建议保留 `prototype/macroview-demo.html` 作为纯静态视觉基线备份，在项目根目录新建面向生产部署的入口 `index.html` 与模块化脚本目录 `web/`（纯原生 ES Module，本机通过 `python3 -m http.server 8080` 直接运行）。

1. **异步数据仓库与状态容错（`web/store.js`）**
   - 启动时请求 `./data/manifest.json` 渲染左侧分组导航树、搜索框、重要指标过滤与顶栏最新更新时间。
   - 切换主指标或叠加对比指标时，按需请求 `./data/series/{id}.json` 并缓存至内存 `Map`；内置脉冲骨架屏、请求失败重试按钮，以及针对 `window.location.protocol === 'file:'` 的本地静态服务启动指引。

2. **跨频率双轴时间对齐引擎（`web/alignment.js`）**
   - **时间范围选择器**：支持 `1Y`、`3Y`、`5Y`、`10Y`、`MAX` 快捷窗口与自定义起止日期筛选。
   - **真实时间戳 X 轴与受限前向填充（LOCF）**：
     - 将日期解析为 UTC 毫秒时间戳，按真实时间跨度线性映射 Canvas X 轴坐标，避免日频与季频混排导致时间比例畸变。
     - 双轴叠加不同频率指标（如季频 GDP + 月频 PMI，或月频 CPI + 日频 10Y 国债）时，以时间窗口内两序列观测日期的有序并集为基准轴；对低频序列在首个观测日之后实施前向阶梯填充（LOCF），且超出该序列最新观测日超过 1 个标准周期后停止填充（置为 `null` 断线），防止尾部失真。
   - **利差 / 剪刀差一键计算模式**：当主副指标同单位（如均为 `%`）时，支持从「双轴对比」一键切换为「差值序列（主指标 - 副指标）」，直接绘制中美 10Y 利差、CPI-PPI 剪刀差、M1-M2 剪刀差并自动添加 `0` 轴参考线。

3. **明细表分页、BOM CSV 导出与实数 AI 提示词**
   - **明细表视图模式**：提供「仅看主指标原始期次」与「双指标对齐明细」切换，并对超过 200 行的日频序列实施分页加载，确保页面切换丝滑不卡顿。
   - **零乱码 CSV 导出**：文件头注入 `\uFEFF` UTF-8 BOM，导出当前筛选窗口内的完整对齐数据与指标元信息注释。
   - **URL 深度链接与实数 AI 解读**：将 `id`、`cmp`、`range`、`ctype`、`mode` 实时同步至 URL Query，复制链接即可复现相同分析视图；打开 AI 解读弹窗时，自动注入近 12 期真实读数、近 5 年分位数、极值点与叠加指标关系描述。

### 3.3 Phase 2：全球百国横向宽表、制图工作台与云端自动化

1. **全球经济截面管线（`scripts/adapters/worldbank.py`）**
   - 拉取 World Bank API v2 全球主要经济体核心截面与面板指标（名义 GDP `NY.GDP.MKTP.CD`、实际 GDP 增速 `NY.GDP.MKTP.KD.ZG`、人均 GDP `NY.GDP.PCAP.CD`、CPI 通胀 `FP.CPI.TOTL.ZG`、失业率 `SL.UEM.TOTL.ZS`、中央政府债务占 GDP 比重 `GC.DOD.TOTL.GD.ZS`），输出 `data/global_economy.json`。
   - 配套整理中国 31 省市年度公报静态数据集 `data/cn_provinces.json`。

2. **多视图工作台扩展**
   - **全球经济热力对比表**：支持按经济体分组（全球 Top 30、G7、G20、金砖、东盟）过滤、任意列排序、条件色阶底纹与行内迷你趋势线（Sparkline）。
   - **跨国历史动态排名图（Bar Chart Race）**：展示 1980 年至今全球主要经济体总量排位动态演进，支持倍速播放与年份拖拽。
   - **自由制图器**：支持最多 4 条宏观序列自由组合、左右双轴分配、自定义事件垂直标注线，以及一键导出高清 PNG 分享图卡（自动附带图例、最新值角标与数据源声明）。

3. **GitHub Actions + 静态边缘托管自动化（`.github/workflows/update-data.yml`）**
   - 初始化 Git 仓库与 `.gitignore`，配置每日两次定时调度（UTC `22:30` 拉取欧美隔夜更新，UTC `02:30` 拉取中国统计局/央行上午发布数据）及手动 `workflow_dispatch` 触发。
   - 在 GitHub Ubuntu 海外 Runner 中配置 `FRED_API_KEY` Secret，稳定跑通全量国内外数据源，通过 `validator.py` 校验后自动提交 `data/` 变更并部署至 Cloudflare Pages 或 GitHub Pages（零服务器成本）。

### 3.4 Phase 3：现代前端工程化与 AI 原生深水区

1. **Next.js 静态导出平滑迁移**
   - 本机安装 Node.js LTS 后，初始化 `Next.js (App Router, output: 'export')` + `Tailwind CSS` + `shadcn/ui` + `Apache ECharts 5`（按需 Tree-shaking 引入模块与 DataZoom 时间轴滑块）+ `TanStack Table`。
   - 100% 沿用 `data/manifest.json`、`data/series/{id}.json` 与 `data/global_economy.json` 数据契约，Python 抓取层无需任何重写。

2. **自定义公式引擎与智能投研能力**
   - 支持自定义算术表达式（例如 `cn_m1_yoy - cn_m2_yoy`、`cn_10y_yield - us_10y_yield`）实时合成新序列并保存至本地收藏夹（`localStorage`）。
   - 将静态提示词复制升级为可选的流式 AI 宏观周期研报卡片，并按需接入 FMP 财经日历接口补齐「前值 / 市场一致预期 / 实际公布值」高频日历。

## 4. 逐项研发与验收核对表

### Phase 1A：数据管线收尾与扩充
- [x] 改造 `scripts/fetch_all.py` 支持异常兜底写出 `manifest.json` 及 `--skip-adapters`、`--timeout` 参数
- [x] 在 `scripts/adapters/eastmoney.py` 中增加品种过滤与 `min_date` 起始日期裁剪机制
- [x] 扩充 `config/indicators.yaml` 至 33 个中美欧核心宏观与利率汇率指标
- [x] 完善 `scripts/adapters/fred.py` 的 `mom_diff` 变换、版权元数据过滤与 `USREC` 动态衰退区间生成
- [x] 编写 `tests/test_pipeline.py` 覆盖日期归一化、NaN/Inf 清洗与行数骤降 >20% 熔断保护并全部跑通（14/14 PASS）

### Phase 1B：前端真数据化与跨频双轴引擎
- [x] 建立生产静态入口 `index.html` 与模块化脚本，接入 `./data/manifest.json` 与 `./data/series/*.json` 懒加载缓存
- [x] 实现跨频率双轴时间戳映射、受限前向填充（LOCF）与 `1Y/3Y/5Y/10Y/MAX` 时间区间筛选
- [x] 新增同单位双指标「差值（利差/剪刀差）」与「比值」一键切换模式及 URL Query 状态同步
- [x] 升级明细表分页、UTF-8 BOM CSV 导出与实数注入版 AI 宏观解读提示词（含近 12 期读数与 5 年分位数）
- [x] 启动本地 HTTP 服务完成浅色/暗黑模式对比度与 390px 窄屏响应式实机验收

### Phase 2：全球截面宽表、7 大机构级宏观模型与云端自动化
- [x] 实现 `scripts/adapters/worldbank.py` 生成 `data/global_economy.json` 百国宏观对比宽表（80 国 + 1980–2025 排位赛）
- [x] 完成全球经济热力排行表、60fps 历史动态排名图（Bar Chart Race）、中国 31 省市全景与 4 序列自由制图器（含 2x PNG 研报图卡导出）
- [x] 扩充至 **50 项官方真实指标**，上线第 5 视图「分析模型」**7 大机构级工具**（衰退预警仪、中国三剪刀差、−12M~+12M 领先-滞后扫描、五大央行与实际政策利率、12×12 相关性热力矩阵、历史相似周期匹配引擎、金融压力与美中收益率曲线雷达）
- [x] 上线 **50/50 指标 + 9/9 模型宏观知识百科层**（`web/knowledge.js`）与**一键宏观投研简报生成器**（`web/report.js`，支持打印/另存 PDF 与 Markdown 导出）
- [x] 配置 `.gitignore`、`.github/workflows/update-data.yml` 定时抓取与 `DEPLOY.md` 静态发布指南

### Phase 3：工程化迁移与 AI 原生增强
- [ ] 配置 Node LTS 环境，完成 `Next.js` + `ECharts 5` + `TanStack Table` 静态导出工程迁移
- [ ] 上线自定义公式衍生指标计算器、流式 AI 周期解读卡片与带市场预期值的财经日历模块

## 5. 质量保障红线

1. **原子写盘与故障隔离**：任何文件写入均须通过临时文件 + `os.replace` 完成；单指标抓取异常绝不中断整条管线，且绝不用空数据或残缺数据覆盖已有历史 JSON。
2. **相对路径零配置部署**：前端请求数据统一使用相对路径 `./data/...`，确保本地 `http.server`、GitHub Pages 子目录与独立域名环境均可直接运行。
3. **视觉与无障碍一致性**：严守 `--mv-*` 主题令牌与 `font-variant-numeric: tabular-nums` 等宽数字规范；窄于 1024px 自动切换原生 `<dialog>` 侧边抽屉，390px 移动端视口零横向滚动条。
