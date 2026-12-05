# 01 — 产品拆解与系统架构规划

## 1. 对标站点（macroview.club）第一性原理拆解

实测原站底层为传统 **Django SSR + jQuery 3.3.1 + ECharts 5.1.1 + DataTables 1.10**，桌面固定 1200px 宽（窄屏横向溢出），前端接口本质只有 `POST /get-data` 与 `POST /get-chart` 返回 `[date, value]` 序列。

其 10+ 页面（首页、数据、日历、图表、全球经济、地区/城市经济、排行榜、动态图、制图器、系列文章）底层仅由 3 类数据投影而成：
1. **时序指标库**（`indicators` + `observations`）—— 占核心工具价值的 85%；
2. **跨国/地区截面宽表**（`global_economy` / `cn_provinces`）—— 驱动排行与动态图；
3. **内容与日程层**（财经日历、专栏文章）—— 商业化与留存层，可延后接入。

---

## 2. 目标技术架构（静态分片 + 自动化管线）

宏观指标均为低频数据（日/周/月/季频），采用**离线定时编译 + 静态分片托管**是最优解：

```text
config/indicators.yaml（声明式指标清单：新增指标仅加配置，不改代码）
        │
        ▼  Python 抓取器（本地手动跑 + GitHub Actions 每天凌晨定时跑）
scripts/fetch_all.py
  ├── adapters/eastmoney.py    # 中国 14+ 核心宏观 & 中美国债 & SHIBOR
  ├── adapters/dbnomics.py     # 全球 94 家官方机构（ECB/BIS/OECD/Eurostat/IMF/NBS）
  ├── adapters/us_treasury.py  # 美国财政部每日国债总额
  ├── adapters/fred.py         # 美国 CPI/非农/联储利率/美债/衰退期 USREC（海外节点跑）
  └── adapters/worldbank.py    # 全球 200 国横向宽表（海外节点跑）
        │
        ▼  数据质量闸门（非空 + 日期单调递增 + 数值合法性；失败保留旧文件不覆盖）
public/data/
  ├── manifest.json            # 全量目录树 + 最新值/较上期变化 + 更新时间戳（首屏 1 次请求）
  ├── series/{id}.json         # 单指标完整历史序列（按需加载，支持修订值全量覆盖）
  └── global_economy.json      # 全球百国横向对比宽表（Phase 2）
        │
        ▼
现代响应式前端（Cloudflare Pages / Vercel / GitHub Pages 零运维部署，月费 $0）
```

## 3. 前端技术栈路线选择

| 路线 | 技术选型 | 适用时机 |
| :--- | :--- | :--- |
| **零构建极速版（Phase 1 推荐）** | 延续 `prototype/macroview-demo.html`（原生 HTML/CSS/ES Module + Canvas/ECharts 5 本地文件），配合 `python3 -m http.server` 本地运行 | 当前本机未装 Node 时立即可跑，0 打包耗时 |
| **工程化全栈版（Phase 2+ 升级）** | 安装 Node LTS 后升级为 `Next.js (App Router)` + `Tailwind CSS` + `shadcn/ui` + `Apache ECharts 5` + `TanStack Table`（配合已安装的 `modern-web-guidance` 插件） | 扩展多页面（全球对比表、动态排行、MDX 专栏、登录态）时切换 |

---

## 4. 前后端统一 JSON 数据契约

### `public/data/manifest.json`（首屏目录 + 最新值卡片）
```json
{
  "generated_at": "2026-12-05T14:00:00Z",
  "recessions_us": [
    { "start": "2007-12-01", "end": "2009-06-01", "label": "2008 金融危机" },
    { "start": "2020-02-01", "end": "2020-04-01", "label": "2020 疫情衰退" }
  ],
  "indicators": [
    {
      "id": "cn_gdp_yoy",
      "group": "中国宏观",
      "region": "中国",
      "name": "中国 GDP 同比增速",
      "freq": "Q",
      "unit": "%",
      "source": "中国国家统计局（via 东方财富）",
      "important": true,
      "default_chart": "bar",
      "ref_line": null,
      "latest_date": "2026-09-01",
      "latest_value": 4.5,
      "prev_value": 4.7,
      "count": 83
    }
  ]
}
```

### `public/data/series/{id}.json`（单指标完整序列）
```json
{
  "id": "cn_gdp_yoy",
  "updated_at": "2026-12-05T14:00:00Z",
  "freq": "Q",
  "unit": "%",
  "desc": "衡量中国国内生产总值按不变价计算的年度同比增速...",
  "points": [
    ["2006-03-01", 12.4],
    ["2026-06-01", 4.7],
    ["2026-09-01", 4.5]
  ]
}
```

### 数据更新 4 条铁律
1. **日期统一 ISO `YYYY-MM-DD`**：月频统一取月初（如 `2026-10-01`），季频取季末月首（如 Q3=`2026-09-01`），双轴叠加时按**日期区间对齐/前向填充（LOCF）**而非硬按数组下标对齐（不同指标跨度与频率不同）。
2. **全序列覆盖写**：GDP、非农等指标官方常回溯修订历史值，每次拉取验证通过后**整文件原子替换**（先写 `.tmp` 再 `os.replace`）。
3. **失败零破坏**：任何单指标抓取失败、返回空值或行数骤降 >20% 时，记录告警并保留旧版 JSON，绝不覆盖。
4. **合规边界**：不爬取原站付费文章，不直连原站后台接口；FRED 序列自动过滤第三方 `copyright` 标并保留官方归因声明。

---

## 5. 分期研发路线图

- **Phase 1（真实数据 MVP，预计 1–2 小时）**：
  - 实现 `scripts/fetch_all.py` + `eastmoney` / `dbnomics` / `us_treasury` / `fred` 适配器；
  - 拉取 20–30 个核心真实指标生成 `data/manifest.json` + `data/series/*.json`；
  - 将 `prototype/macroview-demo.html` 改为动态 `fetch` 真实 JSON，升级跨频率双轴时间轴对齐、日期区间筛选与真实浏览器验收。
- **Phase 2（全球对比 + 自动化部署，预计 2–4 小时）**：
  - 接入 GitHub Actions 每日定时更新（在海外节点稳定跑通 FRED + World Bank + DBnomics），自动发布至 Cloudflare Pages / GitHub Pages；
  - 增加 `/global-economy` 多国排序热力表、`/dynamic-chart` 动态排名图、中国 31 省市年度静态 CSV 表、`/build-chart` 简易制图器。
- **Phase 3（AI 原生分析与运营能力，按需）**：
  - 将「AI 解读提示词」升级为内置自然语言宏观问答 + 自动衍生计算（同比/环比/利差/比值）；
  - 如需带「市场预期值」财经日历，接入 FMP（~\$19/月）；如需付费会员与 MDX 专栏，再引入 Supabase / Auth。

---

## 6. 已验收视觉规范（继承自 `prototype/macroview-demo.html`）

- **浅色主题**：底色 `#f4f6f9`、卡片 `#ffffff`、边框 `#e2e8f0`、主色 `#1677ff`（白字 `#ffffff`）、主序列 `#e4583e`、对比序列 `#1677ff`。
- **暗黑主题**：底色 `#0b1120`、卡片 `#111827`、边框 `#243045`、主色 `#38bdf8`（高对比深字 `#082f49`，WCAG AAA）、主序列 `#fb7185`、对比序列 `#38bdf8`。
- **响应式底线**：`< 1024px` 左侧指标树收进原生 `<dialog>` 抽屉；390px 窄屏顶栏单行不换行、全页零横向溢出；所有数值强制 `font-variant-numeric: tabular-nums`。
