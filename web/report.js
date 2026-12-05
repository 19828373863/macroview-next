/**
 * One-Click Live Macro Research Brief Generator (HTML Preview + Markdown + Print/PDF)
 * 100% grounded in live static JSON data from store.
 */
import {
  computeCycleClock,
  computeFinancialStressIndex,
  computeHistoricalAnalogs,
  computeSahmRule,
  formatDelta,
  formatNum,
} from "./analytics.js";

export async function generateMacroBrief(store) {
  const manifest = await store.loadManifest();
  const indicators = manifest.indicators || [];

  const neededIds = [
    "cn_pmi_mfg",
    "cn_cpi_yoy",
    "cn_ppi_yoy",
    "cn_m1_yoy",
    "cn_m2_yoy",
    "cn_10y_yield",
    "cn_house_sh",
    "cn_lpr_1y",
    "us_unrate",
    "us_cpi_yoy",
    "us_core_cpi_yoy",
    "us_fed_funds",
    "us_10y_yield",
    "us_10y2y_spread",
    "us_vix",
    "us_hy_oas",
    "us_dxy_broad",
    "us_real_10y_tips",
    "us_nfci",
    "us_baa_spread",
    "us_sp500",
    "us_usdcny",
    "eu_ecb_rate",
    "uk_boe_rate",
    "jp_policy_rate",
  ];

  const loaded = await Promise.all(neededIds.map((id) => store.loadSeries(id)));
  const sMap = new Map(neededIds.map((id, i) => [id, loaded[i]]));
  const meta = (id) => store.getIndicatorMeta(id);
  const val = (id) => meta(id)?.latest_value ?? null;

  // 1) Cycle Clock
  const clock = computeCycleClock(sMap.get("cn_pmi_mfg"), sMap.get("cn_cpi_yoy"), sMap.get("us_unrate"), sMap.get("us_cpi_yoy"), 8);
  const cnClock = clock.cn[clock.cn.length - 1];
  const usClock = clock.us[clock.us.length - 1];

  // 2) Sahm Rule & Financial Stress
  const sahm = computeSahmRule(sMap.get("us_unrate"));
  const stress = computeFinancialStressIndex(sMap);

  // 3) China Scissors
  const m1m2 = val("cn_m1_yoy") !== null && val("cn_m2_yoy") !== null ? val("cn_m1_yoy") - val("cn_m2_yoy") : null;
  const cpippi = val("cn_cpi_yoy") !== null && val("cn_ppi_yoy") !== null ? val("cn_cpi_yoy") - val("cn_ppi_yoy") : null;
  const cnUs10y = val("cn_10y_yield") !== null && val("us_10y_yield") !== null ? val("cn_10y_yield") - val("us_10y_yield") : null;

  // 4) Real Policy Rates
  const usRealRate = val("us_fed_funds") !== null && val("us_core_cpi_yoy") !== null ? val("us_fed_funds") - val("us_core_cpi_yoy") : null;
  const cnRealRate = val("cn_lpr_1y") !== null && val("cn_cpi_yoy") !== null ? val("cn_lpr_1y") - val("cn_cpi_yoy") : null;

  // 5) Historical Analogs (CN & US Top 3)
  const cnAnalog = computeHistoricalAnalogs(
    sMap,
    ["cn_pmi_mfg", "cn_cpi_yoy", "cn_ppi_yoy", "cn_m2_yoy", "cn_10y_yield"],
    sMap.get("cn_10y_yield"),
    { targetId: "cn_10y_yield" }
  );
  const usAnalog = computeHistoricalAnalogs(
    sMap,
    ["us_cpi_yoy", "us_unrate", "us_fed_funds", "us_10y2y_spread", "us_vix"],
    sMap.get("us_sp500"),
    { targetId: "us_sp500" }
  );

  // 6) 50-Indicator Extreme Percentile Alerts
  const highTop5 = [...indicators]
    .filter((i) => i.percentile_5y !== null && i.percentile_5y >= 85)
    .sort((a, b) => b.percentile_5y - a.percentile_5y)
    .slice(0, 5);
  const lowTop5 = [...indicators]
    .filter((i) => i.percentile_5y !== null && i.percentile_5y <= 15)
    .sort((a, b) => a.percentile_5y - b.percentile_5y)
    .slice(0, 5);

  const genDate = (manifest.generated_at || "").replace("T", " ").replace("Z", " UTC");
  const sahmStatusText = { safe: "绿灯安全区", watch: "黄灯警戒观察", alert: "红灯衰退触发" }[sahm.latest?.status || "safe"];

  // Build Markdown version
  const mdLines = [
    `# MacroView Next 全球宏观投研简报`,
    `> 数据截止：${genDate} | 覆盖指标：${indicators.length} 项官方真实宏观序列`,
    ``,
    `## 1. 执行摘要与中美周期坐标`,
    `- **中国周期时钟（${cnClock?.quarter || "—"}）**：${cnClock?.quadrant?.label || "—"}（制造业 PMI 季均 ${cnClock?.rawX ?? "—"} / CPI 季均 ${cnClock?.rawY ?? "—"}%）`,
    `- **美国周期时钟（${usClock?.quarter || "—"}）**：${usClock?.quadrant?.label || "—"}（失业率季均 ${usClock?.rawX ?? "—"}% / CPI 季均 ${usClock?.rawY ?? "—"}%）`,
    ``,
    `## 2. 美国衰退与全球金融压力雷达`,
    `- **萨姆规则指标**：${formatNum(sahm.latest?.sahm, 2)} pct（${sahmStatusText}，触发阈值 0.50 pct）`,
    `- **美债 10Y−2Y 期限利差**：${formatNum(val("us_10y2y_spread"), 2)}%（${val("us_10y2y_spread") < 0 ? "倒挂区间" : "正斜率区间"}）`,
    `- **全球金融压力综合分**：${stress.latest?.score ?? "—"} / 100（${stress.latest?.regime?.label || "—"}，基于 ${stress.latest?.factorCount || 4} 维风险因子）`,
    `  - 压力归因：${stress.driverSummary}`,
    `  - CBOE VIX: ${formatNum(val("us_vix"))} 点 | HY OAS: ${formatNum(val("us_hy_oas"))}% | 10Y TIPS 实际利率: ${formatNum(val("us_real_10y_tips"))}% | 广义美元: ${formatNum(val("us_dxy_broad"))}`,
    ``,
    `## 3. 中国宏观剪刀差与一线楼市温度`,
    `- **M1 − M2 资金活化剪刀差**：${formatNum(m1m2)}%（M1 ${formatNum(val("cn_m1_yoy"))}% / M2 ${formatNum(val("cn_m2_yoy"))}%）`,
    `- **CPI − PPI 利润分配剪刀差**：${formatNum(cpippi)}%（CPI ${formatNum(val("cn_cpi_yoy"))}% / PPI ${formatNum(val("cn_ppi_yoy"))}%）`,
    `- **中美 10Y 国债利差**：${formatNum(cnUs10y)}% | 美元兑人民币：${formatNum(val("us_usdcny"))}`,
    `- **上海二手住宅价格同比指数**：${formatNum(val("cn_house_sh"), 1)}（100=持平，${val("cn_house_sh") >= 100 ? "同比回正" : "同比承压"}）`,
    ``,
    `## 4. 全球五大央行与实际政策利率`,
    `- 美联储 EFFR：${formatNum(val("us_fed_funds"))}%（扣除核心 CPI 实际利率 ${formatNum(usRealRate)}%）`,
    `- 中国 1Y LPR：${formatNum(val("cn_lpr_1y"))}%（扣除 CPI 实际利率 ${formatNum(cnRealRate)}%）`,
    `- 欧洲央行：${formatNum(val("eu_ecb_rate"))}% | 英国央行 SONIA：${formatNum(val("uk_boe_rate"))}% | 日本央行：${formatNum(val("jp_policy_rate"))}%`,
    ``,
    `## 5. 历史相似周期锚点（5 维 Z-Score 指纹）`,
    `- **中国 Top 3 相似期**：${cnAnalog.analogs.map((a) => `${a.ym}（相似度 ${a.score}%）`).join(" · ") || "暂无"}`,
    `- **美国 Top 3 相似期**：${usAnalog.analogs.map((a) => `${a.ym}（相似度 ${a.score}%）`).join(" · ") || "暂无"}`,
    ``,
    `## 6. 50 项指标近 5 年极端分位异动榜`,
    `### 历史高位预警（≥85% 分位 Top 5）`,
    ...highTop5.map((i) => `- ${i.name}：${formatNum(i.latest_value)} ${i.unit}（${i.latest_date}，5年分位 ${i.percentile_5y}%）`),
    `### 历史低位预警（≤15% 分位 Top 5）`,
    ...lowTop5.map((i) => `- ${i.name}：${formatNum(i.latest_value)} ${i.unit}（${i.latest_date}，5年分位 ${i.percentile_5y}%）`),
    ``,
    `---`,
    `*由 MacroView Next 静态宏观工作台基于官方一手数据自动生成，仅供宏观研究参考，不构成投资建议。*`,
  ];

  const html = `
    <article class="mv-report-doc">
      <header class="mv-report-head">
        <h1>MacroView Next 全球宏观投研简报</h1>
        <p class="mv-muted num">生成基线：${genDate} · 覆盖 ${indicators.length} 项官方真实宏观指标</p>
      </header>

      <section class="mv-report-sec">
        <h3>1. 执行摘要与中美周期坐标</h3>
        <div class="mv-report-grid2">
          <div class="mv-quad-box">
            <strong>中国周期时钟（${cnClock?.quarter || "—"}）</strong>
            <div style="margin-top:4px"><span class="mv-badge mv-badge-brand">${cnClock?.quadrant?.label || "—"}</span></div>
            <p class="num">制造业 PMI 季均 ${cnClock?.rawX ?? "—"} 点 · CPI 季均 ${cnClock?.rawY ?? "—"}%</p>
          </div>
          <div class="mv-quad-box">
            <strong>美国周期时钟（${usClock?.quarter || "—"}）</strong>
            <div style="margin-top:4px"><span class="mv-badge mv-badge-brand">${usClock?.quadrant?.label || "—"}</span></div>
            <p class="num">失业率季均 ${usClock?.rawX ?? "—"}% · CPI 季均 ${usClock?.rawY ?? "—"}%</p>
          </div>
        </div>
      </section>

      <section class="mv-report-sec">
        <h3>2. 美国衰退与全球金融压力雷达</h3>
        <ul class="mv-guide-list num">
          <li><strong>萨姆规则指标</strong>：${formatNum(sahm.latest?.sahm, 2)} pct（${sahmStatusText}，触发线 0.50 pct）</li>
          <li><strong>美债 10Y−2Y 期限利差</strong>：${formatNum(val("us_10y2y_spread"), 2)}%（${val("us_10y2y_spread") < 0 ? "倒挂" : "正斜率"}）</li>
          <li><strong>全球金融压力综合分</strong>：${stress.latest?.score ?? "—"} / 100（${stress.latest?.regime?.label || "—"}，${stress.latest?.factorCount || 4} 维因子）—— ${stress.driverSummary}（VIX ${formatNum(val("us_vix"))} · HY OAS ${formatNum(val("us_hy_oas"))}% · 10Y TIPS ${formatNum(val("us_real_10y_tips"))}% · 广义美元 ${formatNum(val("us_dxy_broad"))}）</li>
        </ul>
      </section>

      <section class="mv-report-sec">
        <h3>3. 中国宏观剪刀差与一线楼市温度</h3>
        <ul class="mv-guide-list num">
          <li><strong>M1 − M2 资金活化差</strong>：${formatNum(m1m2)}%（M1 ${formatNum(val("cn_m1_yoy"))}% / M2 ${formatNum(val("cn_m2_yoy"))}%）</li>
          <li><strong>CPI − PPI 利润分配差</strong>：${formatNum(cpippi)}%（CPI ${formatNum(val("cn_cpi_yoy"))}% / PPI ${formatNum(val("cn_ppi_yoy"))}%）</li>
          <li><strong>中美 10Y 利差与汇率</strong>：利差 ${formatNum(cnUs10y)}% · 美元兑人民币 ${formatNum(val("us_usdcny"))}</li>
          <li><strong>上海二手房价同比指数</strong>：${formatNum(val("cn_house_sh"), 1)}（100=持平）</li>
        </ul>
      </section>

      <section class="mv-report-sec">
        <h3>4. 全球五大央行与实际政策利率</h3>
        <div class="mv-table-scroll">
          <table class="mv-table">
            <thead><tr><th>央行 / 基准</th><th>最新名义利率</th><th>实际政策利率</th><th>最新日期</th></tr></thead>
            <tbody>
              <tr><td>美联储 (EFFR)</td><td>${formatNum(val("us_fed_funds"))}%</td><td>${formatNum(usRealRate)}% (扣核心CPI)</td><td>${meta("us_fed_funds")?.latest_date || "—"}</td></tr>
              <tr><td>中国人民银行 (1Y LPR)</td><td>${formatNum(val("cn_lpr_1y"))}%</td><td>${formatNum(cnRealRate)}% (扣CPI)</td><td>${meta("cn_lpr_1y")?.latest_date || "—"}</td></tr>
              <tr><td>欧洲央行 (ECB)</td><td>${formatNum(val("eu_ecb_rate"))}%</td><td>—</td><td>${meta("eu_ecb_rate")?.latest_date || "—"}</td></tr>
              <tr><td>英国央行 (SONIA)</td><td>${formatNum(val("uk_boe_rate"))}%</td><td>—</td><td>${meta("uk_boe_rate")?.latest_date || "—"}</td></tr>
              <tr><td>日本央行 (BOJ)</td><td>${formatNum(val("jp_policy_rate"))}%</td><td>—</td><td>${meta("jp_policy_rate")?.latest_date || "—"}</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="mv-report-sec">
        <h3>5. 历史相似周期锚点（5 维 Z-Score 指纹）</h3>
        <ul class="mv-guide-list num">
          <li><strong>中国 Top 3 相似时期</strong>：${cnAnalog.analogs.map((a) => `${a.ym}（相似度 ${a.score}%）`).join(" · ") || "暂无"}</li>
          <li><strong>美国 Top 3 相似时期</strong>：${usAnalog.analogs.map((a) => `${a.ym}（相似度 ${a.score}%）`).join(" · ") || "暂无"}</li>
        </ul>
      </section>

      <section class="mv-report-sec">
        <h3>6. 50 项指标近 5 年极端分位异动榜</h3>
        <div class="mv-table-scroll">
          <table class="mv-table">
            <thead><tr><th>预警方向</th><th>指标名称</th><th>最新读数</th><th>较上期</th><th>5年分位</th><th>截止日期</th></tr></thead>
            <tbody>
              ${highTop5
                .map(
                  (i) =>
                    `<tr><td><span class="mv-badge mv-lamp-alert">▲ 高位</span></td><td>${i.name}</td><td>${formatNum(i.latest_value)} ${i.unit}</td><td>${formatDelta(i.chg, i.unit)}</td><td><strong>${i.percentile_5y}%</strong></td><td>${i.latest_date}</td></tr>`
                )
                .join("")}
              ${lowTop5
                .map(
                  (i) =>
                    `<tr><td><span class="mv-badge mv-lamp-safe">▼ 低位</span></td><td>${i.name}</td><td>${formatNum(i.latest_value)} ${i.unit}</td><td>${formatDelta(i.chg, i.unit)}</td><td><strong>${i.percentile_5y}%</strong></td><td>${i.latest_date}</td></tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </section>

      <footer class="mv-muted" style="margin-top:14px;padding-top:10px;border-top:1px solid var(--mv-border)">
        数据来源：国家统计局、中国人民银行、海关总署、美联储 (FRED)、美国财政部、欧洲央行、英国央行、日本央行、World Bank。仅供宏观研究参考。
      </footer>
    </article>
  `;

  return { html, markdown: mdLines.join("\n") };
}
