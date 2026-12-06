/**
 * View 6: Macro Academy (宏观学院)
 * 6 interactive real-data macro courses with live indicator KPI cards, mini Canvas trend charts,
 * causal transmission chains, direct Lab/Explorer jumps, and 18 interactive quizzes (3 per course)
 * with instant explanations & localStorage progress/mastery tracking.
 */
import { alignSeriesWindow, formatDelta, formatNum, freqLabel } from "../analytics.js";
import { renderTimeSeriesChart } from "../charts.js";
import { icon } from "../icons.js";
import { animateStageSwap, bindCollapsibleRail, syncGlidersIn } from "../motion.js";
import { store, syncUrlState } from "../store.js";

const COURSES = [
  {
    id: "cn_credit",
    num: "01",
    title: "中国信用周期与信贷脉冲",
    subtitle: "宽货币如何向宽信用传导？为何信贷脉冲领先工业品与铜价 6–9 个月？",
    guideKey: "model_credit_impulse",
    labRoute: { view: "lab", tab: "credit" },
    expRoute: { view: "explorer", id: "cn_m1_yoy", cmp: "cn_m2_yoy", mode: "spread", range: "5Y" },
    indicators: ["cn_rmb_loan", "cn_m1_yoy", "cn_m2_yoy", "cn_ppi_yoy"],
    chartPair: { a: "cn_m1_yoy", b: "cn_ppi_yoy", range: "10Y", labelA: "中国 M1 同比 (%)", labelB: "中国 PPI 同比 (%)" },
    chain: [
      { step: "① 央行降准降息", desc: "压降银行间利率与 LPR，金融体系流动性（M2）先行充裕。" },
      { step: "② 信贷脉冲拐头", desc: "新增人民币贷款 12M 滚动增速企稳提速，企业中长贷放量。" },
      { step: "③ M1 资金活化", desc: "企业将定期存款转为活期准备采购建厂，M1−M2 剪刀差收敛。" },
      { step: "④ 工业品与盈利", desc: "滞后 6–9 个月拉动全球铜价、国内 PPI 与顺周期盈利修复。" },
    ],
    quizzes: [
      {
        q: "为什么机构研判工业品拐点时，更看重「信贷脉冲」而非单纯的 M2 增速？",
        opts: [
          "信贷脉冲衡量的是新增信贷增速的“加速度（二阶导数）”，直接对应实体总需求的边际扩张",
          "M2 增速是季度数据，更新太慢",
          "信贷脉冲不包含商业银行贷款",
          "M2 与金融体系流动性无关",
        ],
        ans: 0,
        explain: "实体经济环比扩张需要“新增信用比去年更快地增加”。当信贷增速从底部停止下跌并加速（脉冲转正），即便绝对增速不高，也会在 6–9 个月后带动补库与商品需求。",
      },
      {
        q: "当中国出现「M2 保持高位，但 M1 增速持续低迷（M1−M2 深度为负）」时，通常意味着什么？",
        opts: [
          "经济严重过热，需立刻大幅加息",
          "资金在金融体系内沉淀为定期存款，企业投资与居民消费意愿偏弱（资金空转）",
          "通胀即将失控突破 5%",
          "人民币必然大幅升值",
        ],
        ans: 1,
        explain: "M1 代表企业与居民随时可花的活期资金。M2 高而 M1 低说明央行放出的钱停留在定期存款里，尚未有效转化为实体资本开支与消费。",
      },
      {
        q: "分析中国单月「新增人民币贷款」时，新手最容易踩的坑是什么？",
        opts: [
          "拿 2 月或 4 月的绝对额直接和 1 月做环比比较，忽略了银行“1 月开门红”的极强季节性",
          "把人民币贷款当成美元计价",
          "忽略了美国非农就业的影响",
          "忘记剔除黄金储备",
        ],
        ans: 0,
        explain: "商业银行习惯在每年 1 月集中投放信贷（开门红），2 月与 4 月天然偏低；因此判断信贷强弱必须看“同比多增/少增”及 12 个月滚动总量。",
      },
    ],
  },
  {
    id: "fed_liquidity",
    num: "02",
    title: "美联储双目标与流动性引擎",
    subtitle: "为何核心 PCE 是联储真正的锚？WALCL 扩缩表如何重塑全球风险资产估值？",
    guideKey: "model_fed_liquidity",
    labRoute: { view: "lab", tab: "fed" },
    expRoute: { view: "explorer", id: "us_fed_assets", cmp: "us_nasdaq", mode: "dual", range: "5Y" },
    indicators: ["us_core_pce_yoy", "us_fed_funds", "us_fed_assets", "us_unrate", "us_initial_claims"],
    chartPair: { a: "us_fed_assets", b: "us_nasdaq", range: "5Y", labelA: "美联储总资产 WALCL (万亿美元)", labelB: "纳斯达克综合指数 (点)" },
    chain: [
      { step: "① 双目标权衡", desc: "美联储法定锚定 2.0% 核心 PCE 通胀与充分就业（失业率/初请）。" },
      { step: "② 价：政策利率", desc: "通过 EFFR 与泰勒规则缺口调节无风险资金成本与房贷利率。" },
      { step: "③ 量：QE/QT 扩缩表", desc: "WALCL 扩表向银行注入超额准备金，QT 缩表则抽离基础流动性。" },
      { step: "④ 风险资产重估", desc: "充裕美元流动性压低风险溢价，直接推升纳斯达克与长久期资产。" },
    ],
    quizzes: [
      {
        q: "美联储 FOMC 官方法定 2.0% 通胀目标，盯住的核心口径是哪一个？",
        opts: ["美国整体 CPI 同比", "美国核心 PCE 物价同比", "美国 PPI 同比", "WTI 原油涨幅"],
        ans: 1,
        explain: "美联储经济预测摘要（SEP）明确锚定核心 PCE（Personal Consumption Expenditures），因其房租权重低于 CPI 且能动态反映消费者替代效应。",
      },
      {
        q: "当美联储实际联邦基金利率（EFFR）显著高于透明泰勒规则理论利率（如 +100bp）时，说明什么？",
        opts: [
          "货币政策处于显著限制性紧缩状态，持续压制经济与通胀",
          "货币政策极度宽松",
          "美国已进入负利率时代",
          "美联储正在实施无限量 QE",
        ],
        ans: 0,
        explain: "泰勒规则根据通胀偏离 2% 与失业率偏离 4% 估算均衡利率。实际 EFFR 高于泰勒利率越多，代表当前政策约束越强，后续降息空间也在累积。",
      },
      {
        q: "为什么华尔街高度重视每周四公布的「美国初请失业金人数（ICSA）」？",
        opts: [
          "它是周频硬数据，比月度非农与失业率更早 1–2 个月捕捉企业裁员潮拐点",
          "它直接决定布伦特原油价格",
          "它是年度统计数据，几乎不波动",
          "它衡量的是中国制造业景气度",
        ],
        ans: 0,
        explain: "初请失业金人数每周更新一次，实战中看 4 周移动均值：维持在 200–240 千人属稳健区，若连续突破 280–300 千人则亮起裁员扩散早警报。",
      },
    ],
  },
  {
    id: "yield_tips",
    num: "03",
    title: "国债收益率曲线与 TIPS 拆解",
    subtitle: "亲手验证 10Y 名义美债 ≈ TIPS 实际利率 + 盈亏平衡通胀，看懂曲线倒挂与牛陡。",
    guideKey: "stress_curve",
    labRoute: { view: "lab", tab: "yieldcurve" },
    expRoute: { view: "explorer", id: "us_real_10y_tips", cmp: "us_sp500", mode: "dual", range: "5Y" },
    indicators: ["us_10y_yield", "us_real_10y_tips", "us_breakeven_10y", "us_10y2y_spread", "us_10y3m_spread"],
    chartPair: { a: "us_real_10y_tips", b: "us_breakeven_10y", range: "5Y", labelA: "10Y TIPS 实际利率 (%)", labelB: "10Y 盈亏平衡通胀 (%)" },
    showTipsIdentity: true,
    chain: [
      { step: "① 费雪恒等拆解", desc: "名义 10Y 美债 = TIPS 实际利率（真实增长/紧缩）+ 盈亏平衡通胀预期。" },
      { step: "② 成长与黄金之锚", desc: "TIPS 实际利率是黄金与科技股估值分母：实际利率下行二者同涨。" },
      { step: "③ 期限利差倒挂", desc: "加息推高短端（2Y/3M）超过长端（10Y），10Y-2Y 与 10Y-3M 跌破 0。" },
      { step: "④ 解除倒挂牛陡", desc: "衰退逼近迫使降息预期升温，短端急跌令曲线迅速转正（牛陡）。" },
    ],
    quizzes: [
      {
        q: "如果某天美国 10Y 名义国债收益率大涨 20bp，但全部来自「盈亏平衡通胀预期」上升而 TIPS 实际利率不变，对黄金通常意味着什么？",
        opts: [
          "黄金必然暴跌",
          "黄金未必下跌甚至可能受益，因为真实无风险机会成本（TIPS 实际利率）并未抬升",
          "黄金与实际利率毫无关系",
          "说明市场预期通缩",
        ],
        ans: 1,
        explain: "黄金是无息抗通胀资产，真正压制金价的是“实际利率（TIPS）”上行。若名义利率上涨仅反映通胀预期升温，实际利率未涨，黄金反而具备抗通胀支撑。",
      },
      {
        q: "债券市场有一条新手最易搞反的铁律：当「10 年期国债收益率持续下行」时，意味着什么？",
        opts: [
          "国债价格上涨，买债的人赚钱（债牛）",
          "国债价格暴跌，买债的人亏钱（债熊）",
          "股票必然大涨",
          "央行正在暴力加息",
        ],
        ans: 0,
        explain: "债券票息固定，收益率下行意味着二级市场买盘强劲、债券价格上涨（近似涨幅 ≈ −Δy × 修正久期）。",
      },
      {
        q: "历史上美股大幅回调与衰退正式爆发，往往发生在 10Y-2Y 收益率曲线的哪个阶段？",
        opts: [
          "首次跌破 0% 倒挂的当天",
          "长期倒挂之后、因经济降温引发降息预期而「牛陡解除倒挂」的阶段",
          "利差高达 +3.0% 的复苏初期",
          "收益率曲线完全水平不变时",
        ],
        ans: 1,
        explain: "倒挂本身是领先 6–24 个月的远期预警；真正临近衰退时，市场抢跑定价紧急降息导致 2Y 利率暴跌、利差快速回正（牛陡）。",
      },
    ],
  },
  {
    id: "fx_carry",
    num: "04",
    title: "汇率、利差与全球套息交易",
    subtitle: "中美利差如何牵引人民币？日本央行加息为何能引爆全球套息交易（Carry Trade）平仓？",
    guideKey: "cn_scissors",
    labRoute: { view: "lab", tab: "scissors" },
    expRoute: { view: "explorer", id: "cn_10y_yield", cmp: "us_10y_yield", mode: "spread", range: "5Y" },
    indicators: ["us_usdcny", "us_usdjpy", "us_dxy_broad", "cn_10y_yield", "us_10y_yield", "jp_policy_rate"],
    chartPair: { a: "us_usdcny", b: "us_usdjpy", range: "5Y", labelA: "美元兑人民币 (CNY/USD)", labelB: "美元兑日元 (JPY/USD)" },
    chain: [
      { step: "① 货币政策分化", desc: "美联储高利率 vs 中国宽松降息/日本低利率，拉开跨境国债利差。" },
      { step: "② 跨境套息资本", desc: "资本借入低息货币（日元/人民币）配置高息美元资产，推升美元。" },
      { step: "③ 经常项目对冲", desc: "中国高额贸易顺差形成结汇买盘，对人民币汇率提供基本面安全垫。" },
      { step: "④ 套息反转冲击", desc: "美日利差骤缩或日央行超预期加息时，日元急升引发全球去杠杆。" },
    ],
    quizzes: [
      {
        q: "当屏幕上的「美元兑人民币（USD/CNY）」曲线从 7.00 上升到 7.30 时，正确解读是？",
        opts: [
          "人民币升值、美元贬值",
          "买 1 美元需要更多人民币，即美元走强、人民币贬值",
          "中国出口顺差清零",
          "美联储立刻降息",
        ],
        ans: 1,
        explain: "USD/CNY 是直接标价法，数值上升代表美元更贵、人民币相对贬值；注意与 EUR/USD（数值上升代表欧元升值）方向相反。",
      },
      {
        q: "为什么日本央行加息 25bp 看似幅度不大，却常能引发全球股市剧烈震荡？",
        opts: [
          "日元是全球最大规模「套息交易（Carry Trade）」的融资货币，日元急升会迫使杠杆资金集中平仓美股与风险资产还日元",
          "日本 GDP 占全球 80%",
          "日本央行直接给标普 500 定价",
          "日本是全球最大原油出口国",
        ],
        ans: 0,
        explain: "几十年零/负利率使海量对冲基金借入廉价日元买入美债与科技股；一旦日央行鹰派加息叠加美债下行，日元暴涨会触发追加保证金与连锁平仓。",
      },
      {
        q: "「美联储广义贸易加权美元指数（DTWEXBGS）」走强，对全球金融条件的等效含义是？",
        opts: [
          "等效于向全球同步“降息”",
          "等效于向全球离岸美元债务与新兴市场同步“加息收紧”",
          "对大宗商品价格毫无影响",
          "必然推高全球铜价暴涨",
        ],
        ans: 1,
        explain: "美元是全球贸易与跨国融资的本位币。广义美元指数走强会抬高新兴市场美元债偿付压力，并压制以美元计价的大宗商品与非美股市。",
      },
    ],
  },
  {
    id: "commodities",
    num: "05",
    title: "大宗商品与全球通胀定价",
    subtitle: "区分「铜博士（需求景气）」与「原油（供给地缘冲击）」，追踪上游向 CPI/PPI 传导。",
    guideKey: "real_rate",
    labRoute: { view: "lab", tab: "leadlag", a: "us_wti_crude", b: "us_cpi_yoy" },
    expRoute: { view: "explorer", id: "global_copper", cmp: "us_wti_crude", mode: "ratio", range: "5Y" },
    indicators: ["global_copper", "us_wti_crude", "global_brent", "global_aluminum", "cn_ppi_yoy", "us_cpi_yoy"],
    chartPair: { a: "global_copper", b: "us_wti_crude", range: "5Y", labelA: "全球铜价 (美元/吨)", labelB: "WTI 原油 (美元/桶)" },
    chain: [
      { step: "① 供需双轮定价", desc: "铜/铝高度锚定全球制造业、电网与 AI 资本开支；原油叠加 OPEC+ 与地缘。" },
      { step: "② 铜油比定性", desc: "铜强油弱偏向“需求复苏”，油飙铜弱则警示“供给滞胀冲击”。" },
      { step: "③ 传导至 PPI/CPI", desc: "能源涨价 1–2 个月内直接推高美国整体 CPI 与中国上游 PPI。" },
      { step: "④ 倒逼央行反应", desc: "二次通胀迫使央行推迟降息，推高长债收益率并压制下游毛利。" },
    ],
    quizzes: [
      {
        q: "为什么华尔街把精炼铜称为拥有经济学博士学位的「铜博士（Dr. Copper）」？",
        opts: [
          "铜广泛用于电网、建筑、制造业、新能源与 AI 数据中心，其价格对全球工业需求周期高度敏感",
          "铜只用于珠宝首饰消费",
          "铜价由美联储直接行政定价",
          "铜价从不随经济周期波动",
        ],
        ans: 0,
        explain: "相比容易受地缘战争短期操纵的原油，铜的下游深度绑定实体资本开支与电气化周期，因此铜价与铜油比是验证全球工业周期的硬核标尺。",
      },
      {
        q: "同样是原油价格大涨 30%，以下哪种情景最容易导致股市与债市「双杀（滞胀）」？",
        opts: [
          "全球制造业强劲复苏、铜油齐涨带动企业盈利高增",
          "中东地缘断供引发油价暴涨，同时铜价与工业产出走弱（供给冲击型滞胀）",
          "科技生产力爆发导致物价全面下降",
          "央行大规模降息且通胀低于 1%",
        ],
        ans: 1,
        explain: "供给冲击推高油价和通胀（利空债市并制约降息），同时压制居民真实购买力与企业利润（利空股市），构成典型的滞胀困局。",
      },
      {
        q: "布伦特原油（Brent）与 WTI 原油的价差突然异常走阔，通常反映什么信号？",
        opts: [
          "中东/红海海运地缘风险升温，或美国本土库欣管输出现区域性瓶颈",
          "全球已经彻底不再使用石油",
          "中国 CPI 必定突破 10%",
          "美元兑欧元跌破 0.5",
        ],
        ans: 0,
        explain: "布伦特是全球三分之二海运原油贸易基准，对中东及苏伊士/霍尔木兹海峡地缘风险比美国内陆交割的 WTI 更加敏感。",
      },
    ],
  },
  {
    id: "recession_stress",
    num: "06",
    title: "经济衰退解剖与信用压力雷达",
    subtitle: "萨姆规则如何捕获衰退启动？73 年穆迪 Baa 与芝加哥 NFCI 如何提前排雷流动性危机？",
    guideKey: "recession_radar",
    labRoute: { view: "lab", tab: "fstress" },
    expRoute: { view: "explorer", id: "us_10y3m_spread", cmp: "us_nfci", mode: "dual", range: "10Y" },
    indicators: ["us_unrate", "us_baa_spread", "us_hy_oas", "us_nfci", "us_stl_stress"],
    chartPair: { a: "us_baa_spread", b: "us_nfci", range: "10Y", labelA: "穆迪 Baa 信用利差 (%)", labelB: "芝加哥联储 NFCI (指数)" },
    chain: [
      { step: "① 信用利差走阔", desc: "债券市场最先嗅到违约风险，HY OAS 与 73 年 Baa 利差率先飙升。" },
      { step: "② 金融条件抽紧", desc: "芝加哥 NFCI 与圣路易斯压力指数由负转正，银行收紧放贷。" },
      { step: "③ 就业触发萨姆", desc: "失业率 3 月均值较近 12 月低点抬升 ≥ 0.50%，确认衰退启动。" },
      { step: "④ 政策托底出清", desc: "恐慌见顶（VIX>35）后央行紧急降息扩表，开启新一轮复苏。" },
    ],
    quizzes: [
      {
        q: "关于芝加哥联储「全国金融状况指数（NFCI）」，以下哪个符号解读是完全正确的？",
        opts: [
          "NFCI 为正值（>0）代表金融条件宽松，负值代表紧缩",
          "NFCI 为负值（<0）代表金融条件比历史平均更宽松，由负转正（>0）代表金融条件收紧",
          "NFCI 永远大于 100",
          "NFCI 只追踪比特币价格",
        ],
        ans: 1,
        explain: "这是最常看反的宏观指标之一！NFCI 以 0.0 为长期均值，越低于 0（如 -0.5）代表市场融资越宽松；向上突破 0 甚至冲上 +0.5/+1.0 才代表紧缩与压力。",
      },
      {
        q: "经典的「萨姆规则（Sahm Rule）」触发美国衰退预警的精确数学阈值是多少？",
        opts: [
          "失业率绝对值超过 10%",
          "美国失业率 3 个月移动均值较过去 12 个月最低值抬升 ≥ 0.50 个百分点",
          "CPI 同比连续 2 个月高于 3%",
          "标普 500 单日下跌 2%",
        ],
        ans: 1,
        explain: "萨姆规则看的是失业率的“抬升斜率”而非绝对水平：一旦 3 个月均值相对近 12 月低点抬升 ≥ 0.50pct，说明裁员进入自我强化反馈环。",
      },
      {
        q: "为什么在 6 因子全球金融压力指数中，加入拥有 73 年历史的「穆迪 Baa 企业债信用利差」极具价值？",
        opts: [
          "它能跨越 1970s 滞胀、2008 危机与 2020 疫情提供跨世纪信用标尺，弥补高收益债 HY OAS 短期序列的历史空白",
          "Baa 级债券是完全无违约风险的国债",
          "它的数值永远等于 0",
          "它每分钟更新一次",
        ],
        ans: 0,
        explain: "穆迪 Baa 企业债相对 10Y 美债利差始于 1953 年，历经 73 年逾十轮完整衰退周期，是检验系统性企业融资压力的黄金长周期锚。",
      },
    ],
  },
];

function loadProgress() {
  return store.getAcademyProgress();
}

function saveProgress(prog) {
  store.setAcademyProgress(prog);
}

export async function mountAcademyView(container, ctx, routeState = {}) {
  const manifest = await store.loadManifest();
  const indCount = (manifest.indicators || []).length;
  let progress = loadProgress(); // { [courseId]: { answers: { [qIdx]: selectedOptIdx } } }
  let activeCourseId = COURSES.some((c) => c.id === routeState?.course) ? routeState.course : COURSES[0].id;
  let resizeObs = null;

  const getCourseStats = (course) => {
    const ansMap = progress[course.id]?.answers || {};
    let answered = 0;
    let correct = 0;
    course.quizzes.forEach((qz, idx) => {
      if (ansMap[idx] !== undefined) {
        answered++;
        if (ansMap[idx] === qz.ans) correct++;
      }
    });
    return { answered, correct, total: course.quizzes.length, done: answered === course.quizzes.length };
  };

  const getGlobalProgress = () => {
    let doneCourses = 0;
    let totalQ = 0;
    let totalCorrect = 0;
    for (const c of COURSES) {
      const st = getCourseStats(c);
      if (st.done) doneCourses++;
      totalQ += st.total;
      totalCorrect += st.correct;
    }
    const masteryPct = totalQ ? Math.round((totalCorrect / totalQ) * 100) : 0;
    return { doneCourses, totalCourses: COURSES.length, totalCorrect, totalQ, masteryPct };
  };

  container.innerHTML = `
    <div class="mv-workspace-shell mv-fade-in" id="acadShell">
      <aside class="mv-vrail" aria-label="宏观学院课程目录">
        <div class="mv-rail-head">
          <span class="mv-rail-title">ACADEMY · 06</span>
          <button type="button" class="mv-rail-toggle" data-rail-toggle aria-expanded="true"></button>
        </div>
        <div class="mv-vrail-body">
          <nav class="mv-vnav" id="acadCourseGrid"></nav>
          <div class="mv-rail-section" style="display:flex;flex-direction:column;gap:6px">
            <span id="acadProgressPill" class="mv-regime-stat">已完成 0 / 6 课 · 掌握度 0%</span>
            <button type="button" id="btnAcadReset" class="mv-btn mv-btn-sm" style="justify-content:center">↺ 重置进度</button>
          </div>
        </div>
      </aside>

      <div style="min-width:0">
        <section id="acadLessonHost" class="mv-fade-in"></section>
      </div>
    </div>
  `;

  const acadShell = container.querySelector("#acadShell");
  const progressPill = container.querySelector("#acadProgressPill");
  const courseGrid = container.querySelector("#acadCourseGrid");
  const lessonHost = container.querySelector("#acadLessonHost");
  bindCollapsibleRail(acadShell, "academy");

  const renderProgressAndTabs = () => {
    const gp = getGlobalProgress();
    progressPill.textContent = `已完成 ${gp.doneCourses}/${gp.totalCourses} 课 · 掌握度 ${gp.masteryPct}% (${gp.totalCorrect}/${gp.totalQ})`;

    courseGrid.innerHTML = COURSES.map((c) => {
      const st = getCourseStats(c);
      const badge = st.done
        ? `<span class="mv-badge mv-lamp-safe num">${st.correct}/${st.total}</span>`
        : st.answered > 0
        ? `<span class="mv-badge mv-lamp-watch num">${st.answered}/${st.total}</span>`
        : `<span class="mv-badge num">${String(c.num).padStart(2, "0")}</span>`;
      return `
        <button type="button" class="mv-vnav-btn ${c.id === activeCourseId ? "active" : ""}" data-cid="${c.id}">
          <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${String(c.num).padStart(2, "0")} · ${c.title}</span>
          ${badge}
        </button>
      `;
    }).join("");
    requestAnimationFrame(() => syncGlidersIn(acadShell));
  };

  const renderActiveLesson = async () => {
    resizeObs?.disconnect();
    resizeObs = null;
    const course = COURSES.find((c) => c.id === activeCourseId) || COURSES[0];
    const ansMap = progress[course.id]?.answers || {};

    // Live TIPS identity check for Course 3
    let identityBanner = "";
    if (course.showTipsIdentity) {
      const nom = store.getIndicatorMeta("us_10y_yield")?.latest_value;
      const tips = store.getIndicatorMeta("us_real_10y_tips")?.latest_value;
      const be = store.getIndicatorMeta("us_breakeven_10y")?.latest_value;
      if (nom !== undefined && tips !== undefined && be !== undefined) {
        const sum = Number((tips + be).toFixed(2));
        identityBanner = `
          <div class="mv-guide-summary-banner num" style="margin-bottom:12px">
            <strong>实盘恒等式核验：</strong>
            美债 10Y 名义利率 <strong>${formatNum(nom)}%</strong> ≈ 10Y TIPS 实际利率 <strong>${formatNum(tips)}%</strong> + 10Y 盈亏平衡通胀 <strong>${formatNum(be)}%</strong>（两者之和 = <strong>${formatNum(sum)}%</strong>）
          </div>
        `;
      }
    }

    const indCardsHtml = course.indicators
      .map((id) => {
        const m = store.getIndicatorMeta(id);
        if (!m) return "";
        const chgCls = m.chg > 0 ? "mv-badge-up" : m.chg < 0 ? "mv-badge-down" : "";
        return `
          <article class="mv-pillar-card" style="cursor:pointer" data-ajump="${m.id}">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px">
              <strong style="font-size:12.5px;line-height:1.35">${m.name}</strong>
              <button type="button" class="mv-help-dot" data-aknow="${m.id}" title="打开指标百科">?</button>
            </div>
            <div class="mv-card-val num" style="font-size:19px;margin:5px 0">${formatNum(m.latest_value)}<span class="mv-card-unit">${m.unit}</span></div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:4px">
              <span class="mv-badge ${chgCls} num">${formatDelta(m.chg, m.unit)}</span>
              <span class="mv-muted num" style="font-size:11px">${freqLabel(m.freq)} · ${m.percentile_5y ?? "—"}%分位</span>
            </div>
          </article>
        `;
      })
      .join("");

    lessonHost.innerHTML = `
      <article class="mv-card" style="margin-bottom:14px">
        <div class="mv-clock-head">
          <div>
            <span class="mv-badge mv-badge-brand" style="margin-bottom:6px">第 ${course.num} 专题课 · 实盘绑定</span>
            <h2>${course.title}</h2>
            <p class="mv-muted" style="margin:4px 0 0">${course.subtitle}</p>
          </div>
          <div class="mv-btn-group">
            <button type="button" id="btnAcadGuide" class="mv-btn mv-btn-sm">${icon("book", 12)} 模型原理</button>
            <button type="button" id="btnAcadExp" class="mv-btn mv-btn-sm">${icon("chart", 12)} 浏览器对比</button>
            <button type="button" id="btnAcadLab" class="mv-btn mv-btn-sm mv-btn-primary">打开分析模型 →</button>
          </div>
        </div>

        ${identityBanner}

        <div class="mv-lab-kpi-grid mv-lab-kpi-3" style="margin-bottom:14px" id="acadIndCards">
          ${indCardsHtml}
        </div>

        <h3 style="margin:0 0 6px;font-size:14.5px">核心因果传导链（四步实战框架）</h3>
        <div class="mv-chain-steps">
          ${course.chain
            .map((st) => `<div class="mv-chain-step"><strong style="display:block;font-size:13px;margin-bottom:4px">${st.step}</strong><span class="mv-muted" style="font-size:12px;line-height:1.5">${st.desc}</span></div>`)
            .join("")}
        </div>

        <div style="margin-top:14px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:6px">
            <strong style="font-size:14px">实盘对照走势（${course.chartPair.range}）</strong>
            <div class="mv-inline-legend" style="margin-top:0">
              <span><i class="mv-legend-dot" style="background:var(--mv-series-1)"></i>${course.chartPair.labelA} (左轴)</span>
              <span><i class="mv-legend-dot" style="background:var(--mv-series-2)"></i>${course.chartPair.labelB} (右轴)</span>
            </div>
          </div>
          <div class="mv-chart-wrap" id="acadChartWrap" style="height:255px">
            <canvas id="acadCanvas"></canvas>
            <div id="acadTip" class="mv-tooltip hidden"></div>
          </div>
        </div>
      </article>

      <section class="mv-card">
        <div class="mv-clock-head">
          <div>
            <h2>随堂实战自测（3 题 · 即时解析）</h2>
            <span class="mv-muted">作答后立即显示经济学解析并自动记录本课掌握度</span>
          </div>
        </div>
        <div class="mv-quiz-list" id="acadQuizList">
          ${course.quizzes
            .map((qz, qi) => {
              const picked = ansMap[qi];
              const isAnswered = picked !== undefined;
              return `
                <div class="mv-quiz-card" data-qi="${qi}">
                  <strong style="font-size:13.5px;line-height:1.5">Q${qi + 1}. ${qz.q}</strong>
                  <div class="mv-quiz-opts">
                    ${qz.opts
                      .map((opt, oi) => {
                        let cls = "";
                        if (isAnswered) {
                          if (oi === qz.ans) cls = "correct";
                          else if (oi === picked) cls = "wrong";
                        }
                        return `<button type="button" class="mv-quiz-opt ${cls}" data-qopt="${qi}|${oi}">${String.fromCharCode(65 + oi)}. ${opt}</button>`;
                      })
                      .join("")}
                  </div>
                  ${
                    isAnswered
                      ? `<div class="mv-quiz-explain"><strong>${picked === qz.ans ? "回答正确 · " : "复盘提示 · "}</strong>${qz.explain}</div>`
                      : ""
                  }
                </div>
              `;
            })
            .join("")}
        </div>
      </section>
    `;

    lessonHost.querySelector("#btnAcadGuide").addEventListener("click", () => ctx.openKnowledge(course.guideKey));
    lessonHost.querySelector("#btnAcadExp").addEventListener("click", () => ctx.navigate(course.expRoute.view, course.expRoute));
    lessonHost.querySelector("#btnAcadLab").addEventListener("click", () => ctx.navigate(course.labRoute.view, course.labRoute));

    lessonHost.querySelector("#acadIndCards").addEventListener("click", (e) => {
      const k = e.target.closest("[data-aknow]");
      if (k) { e.stopPropagation(); ctx.openKnowledge(k.dataset.aknow); return; }
      const c = e.target.closest("[data-ajump]");
      if (c) ctx.navigate("explorer", { id: c.dataset.ajump });
    });

    lessonHost.querySelector("#acadQuizList").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-qopt]");
      if (!btn) return;
      const [qiStr, oiStr] = btn.dataset.qopt.split("|");
      const qi = Number(qiStr);
      const oi = Number(oiStr);
      if (!progress[course.id]) progress[course.id] = { answers: {} };
      progress[course.id].answers[qi] = oi;
      saveProgress(progress);
      renderProgressAndTabs();
      renderActiveLesson();
    });

    // Load & render real-data mini chart
    try {
      const [sA, sB] = await Promise.all([
        store.loadSeries(course.chartPair.a),
        store.loadSeries(course.chartPair.b),
      ]);
      const aligned = alignSeriesWindow(sA, sB, course.chartPair.range);
      const drawChart = () => {
        const cvs = lessonHost.querySelector("#acadCanvas");
        if (!cvs) return;
        renderTimeSeriesChart(cvs, lessonHost.querySelector("#acadTip"), {
          dates: aligned.dates,
          timestamps: aligned.timestamps,
          series: [
            { name: course.chartPair.labelA, values: aligned.primary, unit: sA?.unit || "", colorVar: "--mv-series-1", axis: "left", type: "area" },
            { name: course.chartPair.labelB, values: aligned.compare, unit: sB?.unit || "", colorVar: "--mv-series-2", axis: "right", type: "line" },
          ],
        });
      };
      drawChart();
      resizeObs = new ResizeObserver(() => drawChart());
      resizeObs.observe(lessonHost.querySelector("#acadChartWrap"));
    } catch {
      // ignore chart load error
    }
  };

  courseGrid.addEventListener("click", (e) => {
    const b = e.target.closest("[data-cid]");
    if (!b || b.dataset.cid === activeCourseId) return;
    activeCourseId = b.dataset.cid;
    syncUrlState({ view: "academy", course: activeCourseId }, true);
    renderProgressAndTabs();
    renderActiveLesson();
    animateStageSwap(lessonHost);
  });

  container.querySelector("#btnAcadReset").addEventListener("click", () => {
    progress = {};
    saveProgress(progress);
    renderProgressAndTabs();
    renderActiveLesson();
    ctx.toast("已重置宏观学院学习进度");
  });

  renderProgressAndTabs();
  await renderActiveLesson();

  const onTheme = () => renderActiveLesson();
  window.addEventListener("mv-theme-change", onTheme);

  return {
    getKnowledgeKey: () => COURSES.find((c) => c.id === activeCourseId)?.guideKey || "model_credit_impulse",
    destroy: () => {
      resizeObs?.disconnect();
      window.removeEventListener("mv-theme-change", onTheme);
    },
  };
}
