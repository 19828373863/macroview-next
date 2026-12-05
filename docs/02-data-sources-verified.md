# 02 — 免费宏观数据源实测报告（2026-12-05）

> 以下所有结论均基于 2026-12-05 实机 HTTP 探测结果，已剔除失效或被反爬拦截的方案。

---

## 1. 东方财富公开数据中心（中国核心宏观 + 中美国债，实测 14/14 秒通）

- **基础端点**：`https://datacenter-web.eastmoney.com/api/data/v1/get`
- **通用参数**：`?reportName={REPORT}&columns=ALL&pageSize={N}&pageNumber=1&sortColumns={DATE_COL}&sortTypes=-1`
- **重要细节**：**必须传 `sortColumns` + `sortTypes=-1`**，否则默认返回未按最新日期排序的历史页。

| 内部 ID 建议 | 指标名称 | `reportName` | 排序日期列 | 实测总期数 | 实测最新日期 | 实测耗时 |
| :--- | :--- | :--- | :--- | ---: | :--- | ---: |
| `cn_gdp` | 中国 GDP（同比/累计） | `RPT_ECONOMY_GDP` | `REPORT_DATE` | 83 | `2026-09-01` | 102ms |
| `cn_cpi` | 中国 CPI（全国/城市/农村） | `RPT_ECONOMY_CPI` | `REPORT_DATE` | 226 | `2026-10-01` | 96ms |
| `cn_ppi` | 中国 PPI 同比 | `RPT_ECONOMY_PPI` | `REPORT_DATE` | 250 | `2026-10-01` | 107ms |
| `cn_pmi` | 中国制造业/非制造业 PMI | `RPT_ECONOMY_PMI` | `REPORT_DATE` | 227 | `2026-11-01` | 116ms |
| `cn_m2` | 中国 M2/M1/M0 货币供应 | `RPT_ECONOMY_CURRENCY_SUPPLY` | `REPORT_DATE` | 226 | `2026-10-01` | 110ms |
| `cn_fx_gold` | 中国外汇与黄金储备 | `RPT_ECONOMY_GOLD_CURRENCY` | `REPORT_DATE` | 226 | `2026-10-01` | 117ms |
| `cn_trade` | 中国进出口贸易与顺差 | `RPT_ECONOMY_CUSTOMS` | `REPORT_DATE` | 226 | `2026-10-01` | 122ms |
| `cn_retail` | 社会消费品零售总额 | `RPT_ECONOMY_TOTAL_RETAIL` | `REPORT_DATE` | 211 | `2026-10-01` | 254ms |
| `cn_fai` | 城镇固定资产投资 | `RPT_ECONOMY_ASSET_INVEST` | `REPORT_DATE` | 163 | `2026-10-01` | 129ms |
| `cn_ind` | 规模以上工业增加值 | `RPT_ECONOMY_INDUS_GROW` | `REPORT_DATE` | 207 | `2026-10-01` | 175ms |
| `cn_loans` | 新增人民币贷款 | `RPT_ECONOMY_RMB_LOAN` | `REPORT_DATE` | 226 | `2026-10-01` | 138ms |
| `cn_lpr` | 贷款市场报价利率 (LPR) | `RPTA_WEB_RATE` | `TRADE_DATE` | 1,578 | `2026-11-20` | 138ms |
| `cn_us_bond` | 中美国债收益率曲线（2Y/5Y/10Y/30Y） | `RPTA_WEB_TREASURYYIELD` | `SOLAR_DATE` | 9,403 | `2026-12-04` | 101ms |
| `cn_shibor` | SHIBOR 拆借利率 | `RPT_IMP_INTRESTRATEN` | `REPORT_DATE` | 195,217 | `2026-12-04` | 124ms |

> 注：东方财富接口适合零成本 MVP 与个人/早期运行；后续若商业化规模扩大，可平滑将此 adapter 替换为 Tushare Pro / 合规商业接口，前端零改动。

---

## 2. DBnomics（全球 94 家官方机构统一免费 API，免 Key）

- **机构目录**：`https://api.db.nomics.world/v22/providers`（实测 94 家机构，确认包含 `NBS`、`BIS`、`OECD`、`Eurostat`、`ECB`、`IMF`、`WB`、`BLS`、`BEA`、`BOJ`）
- **拉取示例**：`https://api.db.nomics.world/v22/series/ECB/FM/B.U2.EUR.4F.KR.MRR_FR.LEV?observations=1`（实测返回 `1999-01-01..2026-09-16`，最新值 `2.65`）
- **核心价值**：
  - 一套 JSON 格式解决欧美日宏观、BIS 全球各部门债务/GDP、IMF/World Bank 镜像；
  - 直接绕开 IMF 官网 Akamai 403 与统计局官网 403。

---

## 3. 美国财政部 & 欧洲央行官方直出 API（免 Key，实测 200）

- **美国财政部国债每日明细**：
  `https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny?sort=-record_date&page[size]=500`
  （实测 200，更新至 `2026-12-03`，返回每日公众持有债务与美国总国债）
- **欧洲央行官方 SDMX 汇率**：
  `https://data-api.ecb.europa.eu/service/data/EXR/D.USD+CNY.EUR.SP00.A?lastNObservations=100&format=jsondata`
  （实测 200）

---

## 4. 建议放到 GitHub Actions（海外节点）定时跑的免费王牌源

本机直连时因系统旧版 LibreSSL 及本地代理（`127.0.0.1:9674`）偶发 TLS 断连（`SSL_ERROR_SYSCALL`），**强烈建议放到 GitHub Actions 免费 Runner 每天定时拉取**：

1. **FRED API / 公开 CSV**（圣路易斯联储，80 万+ 序列）：
   - 公开 CSV：`https://fred.stlouisfed.org/graph/fredgraph.csv?id={SERIES_ID}`
   - 官方 JSON API（建议免费申请 Key）：`https://api.stlouisfed.org/fred/series/observations?series_id={ID}&api_key={KEY}&file_type=json`
   - 核心序列：`CPIAUCSL`(美 CPI)、`CPILFESL`(核心 CPI)、`EFFR`(联邦基金利率)、`DGS10`(10Y 美债)、`DGS2`(2Y 美债)、`UNRATE`(失业率)、`PAYEMS`(非农)、`USREC`(美国衰退期 0/1)、`DCOILWTICO`(WTI 原油)、`DEXCHUS`(美元兑人民币)。
   - **商用合规**：允许商用，需附官方归因声明，并通过元数据自动过滤带 `copyright` 声明的第三方版权序列。
2. **World Bank API v2**（免 Key，CC BY 4.0，200+ 国家）：
   - `https://api.worldbank.org/v2/country/all/indicator/NY.GDP.MKTP.CD?format=json&per_page=20000`
   - 天然适合生成 `/global-economy` 全球百国对比表与动态排名图。

---

## 5. 实测避坑清单（不要浪费时间）

1. **`data.stats.gov.cn` 直接脚本 GET**：实测 `HTTP 403`，改走东方财富 + DBnomics `NBS`。
2. **`imf.org` DataMapper 直接 GET**：实测 Akamai `403 Access Denied`，改走 DBnomics `IMF`。
3. **`stooq.com` 免费 CSV**：实测返回 HTML 拦截页，不再可用；黄金/全球股指改用 **Twelve Data 免费层**（每日 1 次日线）。
4. **中国 31 省市 & 城市数据**：免费接口不全且几乎均为年频，改为每年 3 月统计公报发布后维护一份静态 `data/static/cn_provinces.csv`。
5. **含「市场预期值 (Forecast)」的财经日历**：免费源极缺预期值；Phase 1–2 先只做官方发布日程与实值，商业化后再评估 FMP（~\$19–\$49/月）。
