/**
 * One-Click Live Institutional Macro Research Brief Generator v2.0
 * (HTML A4 Print Preview + Markdown Export)
 * 100% grounded in live static JSON data + v2.0 institutional engines:
 * - China Credit Impulse (12M rolling + 6M copper lead r)
 * - CN-US 3-Pillar Macro Momentum Composite
 * - Fed WALCL Balance Sheet (QE/QT) & Transparent Taylor Rule Gap
 * - 6-Factor Global Financial Stress Index (with NFCI & 73Y Moody's Baa)
 * - 20-Year Empirical Merrill Lynch Clock Current Quadrant Top Assets
 */
import {
  computeCycleClock,
  computeFinancialStressIndex,
  computeHistoricalAnalogs,
  computeSahmRule,
  formatDelta,
  formatNum,
} from "./analytics.js";
import {
  computeChinaCreditImpulse,
  computeEmpiricalClockPlaybook,
  computeFedLiquidityEngine,
  computeMacroMomentumComposite,
} from "./analytics_pro.js";

export async function generateMacroBrief(store) {
  const manifest = await store.loadManifest();
  const indicators = manifest.indicators || [];

  const neededIds = [
    "cn_pmi_mfg", "cn_cpi_yoy", "cn_ppi_yoy", "cn_m1_yoy", "cn_m2_yoy",
    "cn_rmb_loan", "cn_ind_yoy", "cn_export_yoy", "cn_retail_yoy",
    "cn_10y_yield", "cn_house_sh", "cn_lpr_1y",
    "us_unrate", "us_cpi_yoy", "us_core_cpi_yoy", "us_core_pce_yoy",
    "us_fed_funds", "us_fed_assets", "us_tga", "us_on_rrp", "us_bank_reserves", "us_sofr",
    "us_initial_claims", "us_mortgage_30y",
    "us_indpro_yoy", "us_retail_yoy", "us_payems_chg", "us_m2_yoy",
    "us_10y_yield", "us_10y2y_spread", "us_10y3m_spread",
    "us_vix", "us_hy_oas", "us_dxy_broad", "us_real_10y_tips",
    "us_nfci", "us_baa_spread", "us_sp500", "us_nasdaq", "cn_csi300", "hk_hsi", "global_gold", "us_wti_crude",
    "global_brent", "global_copper", "us_usdcny",
    "eu_ecb_rate", "uk_boe_rate", "jp_policy_rate",
  ];

  const loaded = await Promise.all(neededIds.map((id) => store.loadSeries(id)));
  const sMap = new Map(neededIds.map((id, i) => [id, loaded[i]]));
  const meta = (id) => store.getIndicatorMeta(id);
  const val = (id) => meta(id)?.latest_value ?? null;

  // 1) Cycle Clock
  const clock = computeCycleClock(sMap.get("cn_pmi_mfg"), sMap.get("cn_cpi_yoy"), sMap.get("us_unrate"), sMap.get("us_cpi_yoy"), 8);
  const cnClock = clock.cn[clock.cn.length - 1];
  const usClock = clock.us[clock.us.length - 1];

  // 2) Sahm Rule & 6-Factor Financial Stress
  const sahm = computeSahmRule(sMap.get("us_unrate"));
  const stress = computeFinancialStressIndex(sMap);

  // 3) Institutional v2.1 Engines
  const creditImp = computeChinaCreditImpulse(sMap.get("cn_rmb_loan"), sMap.get("global_copper"), 6, { targetTransform: "yoy" });
  const momentum = computeMacroMomentumComposite(sMap);
  const fedEng = computeFedLiquidityEngine(sMap);
  const empClock = computeEmpiricalClockPlaybook(sMap, "US");
  const curEmpQuad = empClock.quads.find((q) => q.id === empClock.currentQuad);
  const topQuadAssets = [...empClock.rows]
    .map((r) => ({ name: r.name, ...(r.byQuad[empClock.currentQuad] || {}) }))
    .filter((x) => x.annRet !== null && x.annRet !== undefined)
    .sort((a, b) => b.annRet - a.annRet)
    .slice(0, 3);

  // 4) China Scissors & Real Policy Rates
  const m1m2 = val("cn_m1_yoy") !== null && val("cn_m2_yoy") !== null ? val("cn_m1_yoy") - val("cn_m2_yoy") : null;
  const cpippi = val("cn_cpi_yoy") !== null && val("cn_ppi_yoy") !== null ? val("cn_cpi_yoy") - val("cn_ppi_yoy") : null;
  const cnUs10y = val("cn_10y_yield") !== null && val("us_10y_yield") !== null ? val("cn_10y_yield") - val("us_10y_yield") : null;
  const usRealRate = val("us_fed_funds") !== null && val("us_core_cpi_yoy") !== null ? val("us_fed_funds") - val("us_core_cpi_yoy") : null;
  const cnRealRate = val("cn_lpr_1y") !== null && val("cn_cpi_yoy") !== null ? val("cn_lpr_1y") - val("cn_cpi_yoy") : null;

  // 5) Historical Analogs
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

  // 6) 72-Indicator Extreme Percentile Alerts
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

  // Markdown v2.1
  const nlStr = fedEng.netLiquidity.available
    ? `${formatNum(fedEng.netLiquidity.latestTrillion, 2)} 万亿美元（TGA ${formatNum(fedEng.netLiquidity.tgaLatest, 2)}T / RRP ${formatNum(fedEng.netLiquidity.rrpLatest, 2)}T，13 周 ${formatNum(fedEng.netLiquidity.chg13w, 3)}T）`
    : "—";
  const resStr = fedEng.reserves.available
    ? `${formatNum(fedEng.reserves.latestTrillion, 2)} 万亿美元（${fedEng.reserves.status.label}，距 $3T 缓冲 ${fedEng.reserves.bufferTrillion >= 0 ? "+" : ""}${formatNum(fedEng.reserves.bufferTrillion, 2)}T）`
    : "—";

  const mdLines = [
    `# MacroView Next 全球宏观投研简报 (v2.1 机构版)`,
    `> 数据截止：${genDate} | 覆盖指标：${indicators.length} 项官方真实宏观序列`,
    ``,
    `## 1. 中美周期坐标与三支柱景气合成`,
    `- **中国周期时钟（${cnClock?.quarter || "—"}）**：${cnClock?.quadrant?.label || "—"}（PMI 季均 ${cnClock?.rawX ?? "—"} / CPI ${cnClock?.rawY ?? "—"}%）`,
    `- **美国周期时钟（${usClock?.quarter || "—"}）**：${usClock?.quadrant?.label || "—"}（失业率季均 ${usClock?.rawX ?? "—"}% / CPI ${usClock?.rawY ?? "—"}%）`,
    `- **中美三支柱景气合成（10Y 滚动 Z-Score）**：中国 **${formatNum(momentum.latest.cnZ, 2)}σ**（${momentum.pillars.cn.map((p) => `${p.name} ${formatNum(p.z, 2)}σ`).join(" / ")}） vs 美国 **${formatNum(momentum.latest.usZ, 2)}σ**（${momentum.pillars.us.map((p) => `${p.name} ${formatNum(p.z, 2)}σ`).join(" / ")}）`,
    ``,
    `## 2. 中国信贷脉冲与核心剪刀差`,
    `- **中国 12M 滚动信贷脉冲**：Z-Score **${formatNum(creditImp.latest?.zScore, 2)}σ**（${creditImp.latest?.status?.label || "—"}，12M 滚动新增贷款 ${formatNum(creditImp.latest?.l12Trillion, 2)} 万亿元，同比 ${formatNum(creditImp.latest?.yoy, 1)}%，领先 +6M 对全球铜价同比相关 r = ${creditImp.corr.r !== null ? (creditImp.corr.r > 0 ? `+${creditImp.corr.r}` : creditImp.corr.r) : "—"}）`,
    `- **三大剪刀差**：M1−M2 = ${formatNum(m1m2)}% | CPI−PPI = ${formatNum(cpippi)}% | 中美 10Y 利差 = ${formatNum(cnUs10y)}% | 美元/人民币 = ${formatNum(val("us_usdcny"))} | 上海二手房同比 = ${formatNum(val("cn_house_sh"), 1)}`,
    ``,
    `## 3. 美联储净流动性（WALCL−TGA−RRP）、泰勒规则与五大央行`,
    `- **美联储总资产（WALCL）**：${formatNum(fedEng.walcl.latestTrillion, 2)} 万亿美元（${fedEng.walcl.regime.label}，13 周变动 ${formatNum(fedEng.walcl.chg13w, 3)}T，52 周变动 ${formatNum(fedEng.walcl.chg52w, 2)}T）`,
    `- **美联储净流动性 / 银行准备金**：净流动性 ${nlStr} | 准备金 ${resStr}`,
    `- **透明泰勒规则缺口**：理论利率 ${formatNum(fedEng.taylor.latestTaylor, 2)}% vs 实际 EFFR ${formatNum(fedEng.taylor.latestFed, 2)}%（**${fedEng.taylor.stance}**，核心 PCE ${formatNum(fedEng.taylor.latestCorePce, 2)}%）`,
    `- **实体敏感锚**：30Y 固定房贷 ${formatNum(fedEng.gauges.mortgage30y.value, 2)}% | 初请失业金 4 周均 ${formatNum(fedEng.gauges.initialClaims.avg4w, 1)} 千人 | 10Y-3M 利差 ${formatNum(fedEng.gauges.spread10y3m.value, 2)}%`,
    `- **五大央行名义利率**：美联储 ${formatNum(val("us_fed_funds"))}%（实际 ${formatNum(usRealRate)}%）| 中国 1Y LPR ${formatNum(val("cn_lpr_1y"))}%（实际 ${formatNum(cnRealRate)}%）| 欧央行 ${formatNum(val("eu_ecb_rate"))}% | 英央行 ${formatNum(val("uk_boe_rate"))}% | 日央行 ${formatNum(val("jp_policy_rate"))}%`,
    ``,
    `## 4. 美国衰退预警与 6 因子全球金融压力雷达`,
    `- **萨姆规则**：${formatNum(sahm.latest?.sahm, 2)} pct（${sahmStatusText}，触发阈值 0.50 pct）| 美债 10Y−2Y：${formatNum(val("us_10y2y_spread"), 2)}%`,
    `- **6 因子全球金融压力指数**：**${stress.latest?.score ?? "—"} / 100**（${stress.latest?.regime?.label || "—"}，${stress.latest?.factorCount || 6} 维等权）`,
    `  - 压力归因：${stress.driverSummary}`,
    `  - 分项：VIX ${formatNum(val("us_vix"))} | HY OAS ${formatNum(val("us_hy_oas"))}% | NFCI ${formatNum(val("us_nfci"))} | Baa 73Y ${formatNum(val("us_baa_spread"))}% | 广义美元 ${formatNum(val("us_dxy_broad"))} | 10Y TIPS ${formatNum(val("us_real_10y_tips"))}%`,
    ``,
    `## 5. 20 年实证美林时钟当前象限胜率 Top 资产 & 历史相似期`,
    `- **当前美国实盘象限（${empClock.currentYm}）**：**${curEmpQuad?.label || empClock.currentQuad}**（近 20 年样本 ${empClock.quadCounts[empClock.currentQuad]} 个月）`,
    ...topQuadAssets.map((a, idx) => `  ${idx + 1}. **${a.name}**：历史年化 ${a.annRet > 0 ? "+" : ""}${a.annRet}% · 月胜率 ${a.winRate}%（n=${a.n}月）`),
    `- **历史 5 维指纹相似期**：中国 Top 3（${cnAnalog.analogs.map((a) => `${a.ym} ${a.score}%`).join(" / ")}）| 美国 Top 3（${usAnalog.analogs.map((a) => `${a.ym} ${a.score}%`).join(" / ")}）`,
    ``,
    `## 6. ${indicators.length} 项指标近 5 年极端分位异动榜`,
    `### 历史高位预警（≥85% 分位 Top 5）`,
    ...highTop5.map((i) => `- ${i.name}：${formatNum(i.latest_value)} ${i.unit}（${i.latest_date}，5年分位 ${i.percentile_5y}%）`),
    `### 历史低位预警（≤15% 分位 Top 5）`,
    ...lowTop5.map((i) => `- ${i.name}：${formatNum(i.latest_value)} ${i.unit}（${i.latest_date}，5年分位 ${i.percentile_5y}%）`),
    ``,
    `---`,
    `*由 MacroView Next v2.1 静态宏观工作台基于官方一手数据自动生成，仅供宏观研究参考，不构成投资建议。*`,
  ];

  const html = `
    <article class="mv-report-doc">
      <header class="mv-report-head">
        <h1>MacroView Next 全球宏观投研简报 (v2.1 机构版)</h1>
        <p class="mv-muted num">生成基线：${genDate} · 覆盖 ${indicators.length} 项官方真实宏观指标 · 13 大机构模型实时合成</p>
      </header>

      <section class="mv-report-sec">
        <h3>1. 中美周期坐标与三支柱景气合成</h3>
        <div class="mv-report-grid2">
          <div class="mv-quad-box">
            <strong>中国周期（${cnClock?.quarter || "—"}）· 综合动量 ${formatNum(momentum.latest.cnZ, 2)}σ</strong>
            <div style="margin-top:4px"><span class="mv-badge mv-badge-brand">${cnClock?.quadrant?.label || "—"}</span></div>
            <p class="num">PMI ${cnClock?.rawX ?? "—"} / CPI ${cnClock?.rawY ?? "—"}% · ${momentum.pillars.cn.map((p) => `${p.name} ${formatNum(p.z, 2)}σ`).join(" / ")}</p>
          </div>
          <div class="mv-quad-box">
            <strong>美国周期（${usClock?.quarter || "—"}）· 综合动量 ${formatNum(momentum.latest.usZ, 2)}σ</strong>
            <div style="margin-top:4px"><span class="mv-badge mv-badge-brand">${usClock?.quadrant?.label || "—"}</span></div>
            <p class="num">失业率 ${usClock?.rawX ?? "—"}% / CPI ${usClock?.rawY ?? "—"}% · ${momentum.pillars.us.map((p) => `${p.name} ${formatNum(p.z, 2)}σ`).join(" / ")}</p>
          </div>
        </div>
      </section>

      <section class="mv-report-sec">
        <h3>2. 中国信贷脉冲与核心剪刀差</h3>
        <ul class="mv-guide-list num">
          <li><strong>中国信贷脉冲（12M 滚动加速度）</strong>：<strong>${formatNum(creditImp.latest?.zScore, 2)}σ</strong>（${creditImp.latest?.status?.label || "—"}），12M 滚动新增贷款 ${formatNum(creditImp.latest?.l12Trillion, 2)} 万亿元（同比 ${formatNum(creditImp.latest?.yoy, 1)}%），领先 +6M 对全球铜价同比实时相关 r = ${creditImp.corr.r !== null ? (creditImp.corr.r > 0 ? `+${creditImp.corr.r}` : creditImp.corr.r) : "—"}</li>
          <li><strong>三大剪刀差与楼市</strong>：M1−M2 = ${formatNum(m1m2)}% · CPI−PPI = ${formatNum(cpippi)}% · 中美 10Y 利差 = ${formatNum(cnUs10y)}% · USD/CNY = ${formatNum(val("us_usdcny"))} · 上海二手房同比 = ${formatNum(val("cn_house_sh"), 1)}</li>
        </ul>
      </section>

      <section class="mv-report-sec">
        <h3>3. 美联储净流动性（WALCL−TGA−RRP）、泰勒规则与五大央行</h3>
        <ul class="mv-guide-list num" style="margin-bottom:8px">
          <li><strong>美联储总资产（WALCL）</strong>：${formatNum(fedEng.walcl.latestTrillion, 2)} 万亿美元（<strong>${fedEng.walcl.regime.label}</strong>，13 周 ${formatNum(fedEng.walcl.chg13w, 3)}T / 52 周 ${formatNum(fedEng.walcl.chg52w, 2)}T）</li>
          <li><strong>美联储净流动性与准备金缓冲</strong>：净流动性 <strong>${nlStr}</strong> · 准备金 ${resStr}</li>
          <li><strong>透明泰勒规则缺口</strong>：理论利率 ${formatNum(fedEng.taylor.latestTaylor, 2)}% vs 实际 EFFR ${formatNum(fedEng.taylor.latestFed, 2)}%（<strong>${fedEng.taylor.stance}</strong>，Core PCE ${formatNum(fedEng.taylor.latestCorePce, 2)}%）</li>
          <li><strong>美国实体敏感锚</strong>：30Y 房贷 ${formatNum(fedEng.gauges.mortgage30y.value, 2)}% · 初请失业金 4 周均 ${formatNum(fedEng.gauges.initialClaims.avg4w, 1)} 千人 · 10Y-3M 利差 ${formatNum(fedEng.gauges.spread10y3m.value, 2)}%</li>
        </ul>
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
        <h3>4. 美国衰退预警与 6 因子全球金融压力雷达</h3>
        <ul class="mv-guide-list num">
          <li><strong>萨姆规则与期限利差</strong>：萨姆规则 ${formatNum(sahm.latest?.sahm, 2)} pct（${sahmStatusText}，阈值 0.50 pct） · 美债 10Y−2Y ${formatNum(val("us_10y2y_spread"), 2)}%</li>
          <li><strong>6 因子全球金融压力综合分</strong>：<strong>${stress.latest?.score ?? "—"} / 100</strong>（${stress.latest?.regime?.label || "—"}，${stress.latest?.factorCount || 6} 维因子）—— ${stress.driverSummary}（VIX ${formatNum(val("us_vix"))} · HY OAS ${formatNum(val("us_hy_oas"))}% · NFCI ${formatNum(val("us_nfci"))} · Baa 73Y ${formatNum(val("us_baa_spread"))}% · 美元 ${formatNum(val("us_dxy_broad"))} · 10Y TIPS ${formatNum(val("us_real_10y_tips"))}%）</li>
        </ul>
      </section>

      <section class="mv-report-sec">
        <h3>5. 20 年实证美林时钟当前象限 Top 资产 & 历史相似期</h3>
        <ul class="mv-guide-list num">
          <li><strong>当前美国实盘象限（${empClock.currentYm}）</strong>：<strong>${curEmpQuad?.label || empClock.currentQuad}</strong>（20 年历史样本 ${empClock.quadCounts[empClock.currentQuad]} 月）—— 历史年化表现 Top 3：${topQuadAssets.map((a) => `<strong>${a.name}</strong> (${a.annRet > 0 ? "+" : ""}${a.annRet}%，胜率 ${a.winRate}%)`).join("；")}</li>
          <li><strong>历史 5 维指纹相似期</strong>：中国 Top 3（${cnAnalog.analogs.map((a) => `${a.ym} ${a.score}%`).join(" · ")}） · 美国 Top 3（${usAnalog.analogs.map((a) => `${a.ym} ${a.score}%`).join(" · ")}）</li>
        </ul>
      </section>

      <section class="mv-report-sec">
        <h3>6. ${indicators.length} 项指标近 5 年极端分位异动榜</h3>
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
        数据来源：国家统计局、中国人民银行、海关总署、美联储 (FRED)、美国财政部、欧洲央行、英国央行、日本央行、World Bank。仅供宏观研究参考，不构成投资建议。
      </footer>
    </article>
  `;

  return { html, markdown: mdLines.join("\n") };
}
