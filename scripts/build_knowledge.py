#!/usr/bin/env python3
"""Compile Knowledge v3.0 sharded JSON packs under data/knowledge/{slug}.json.
Pure Python 3 standard library. Merges authored guides (config/knowledge_authored.json +
web/knowledge.js INDICATOR_GUIDES) + transparent upstream config lineage + real empirical
distribution & 4 historical crisis benchmark readings.
"""
from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from config_loader import load_indicators_config
from validator import decode_series_points

GROUP_SLUGS = {
    "中国宏观": "cn_macro",
    "美国宏观": "us_macro",
    "国际宏观": "global_macro",
    "利率与债券": "rates_bonds",
    "外汇与大宗": "fx_commodities",
    "股市与金融压力": "equities_stress",
}

CRISIS_WINDOWS = (
    ("gfc_2008", "2008金融危机", "2008-09-01", "2008-12-31", "2008-10-15"),
    ("cn_fx_2015", "2015汇改与供给侧", "2015-08-01", "2015-12-31", "2015-10-01"),
    ("covid_2020", "2020疫情冲击", "2020-02-01", "2020-05-31", "2020-03-31"),
    ("hike_2022", "2022通胀加息峰值", "2022-06-01", "2022-11-30", "2022-09-30"),
)


def percentile_sorted(vals, pct):
    if not vals:
        return None
    if len(vals) == 1:
        return vals[0]
    k = (len(vals) - 1) * (pct / 100.0)
    f = math.floor(k)
    c = math.ceil(k)
    if f == c:
        return vals[int(k)]
    return vals[f] + (vals[c] - vals[f]) * (k - f)


def format_upstream_code(upstream: dict) -> str:
    if not isinstance(upstream, dict) or not upstream:
        return ""
    ad = str(upstream.get("adapter") or "").strip()
    if ad == "fred":
        base = str(upstream.get("series_id") or "")
        if upstream.get("diff_series_id"):
            return f"FRED:{base}-{upstream['diff_series_id']}"
        if upstream.get("ratio_series_id"):
            return f"FRED:{base}/{upstream['ratio_series_id']}"
        return f"FRED:{base}"
    if ad == "eastmoney":
        rep = upstream.get("report") or ""
        vcol = upstream.get("value_col") or ""
        if upstream.get("diff_col"):
            return f"EM:{rep}({vcol}-{upstream['diff_col']})"
        if upstream.get("ratio_col"):
            return f"EM:{rep}({vcol}/{upstream['ratio_col']})"
        return f"EM:{rep}.{vcol}"
    if ad == "eastmoney_kline":
        return f"EM_KLINE:{upstream.get('secid') or ''}"
    if ad == "bis":
        ds = upstream.get("dataset") or ""
        key = upstream.get("key") or upstream.get("batch_key") or upstream.get("borrowers_cty") or ""
        cty = upstream.get("ref_area") or upstream.get("borrowers_cty") or ""
        return f"BIS:{ds}/{cty}:{key}" if cty else f"BIS:{ds}/{key}"
    if ad == "ecb_sdmx":
        return f"ECB:{upstream.get('flow') or ''}/{upstream.get('key') or ''}"
    if ad == "eurostat":
        ds = upstream.get("dataset") or ""
        q = upstream.get("query") or upstream.get("geo") or ""
        return f"EUROSTAT:{ds}?{q}" if q else f"EUROSTAT:{ds}"
    if ad == "oecd_sdmx":
        df = str(upstream.get("dataflow") or "DF_CLI").split("@")[-1].split(",")[0]
        return f"OECD:{df}/{upstream.get('key') or ''}"
    if ad == "cftc_cot":
        return f"CFTC:{upstream.get('dataset') or 'cot'}#{upstream.get('contract_code') or ''}({upstream.get('metric') or ''})"
    if ad == "chinabond":
        return f"CHINABOND:{upstream.get('curve') or ''}@{upstream.get('tenor')}Y"
    if ad == "cfets":
        field = upstream.get("field") or ""
        if upstream.get("diff_field"):
            return f"CFETS:{field}-{upstream['diff_field']}"
        return f"CFETS:{upstream.get('kind') or 'frr'}.{field}"
    if ad == "pboc":
        return f"PBOC:{upstream.get('kind') or ''}/{upstream.get('tenor') or upstream.get('tool') or ''}".rstrip("/")
    if ad == "us_treasury":
        ep = str(upstream.get("endpoint") or "").split("/")[-1]
        vc = upstream.get("value_col") or ""
        mv = upstream.get("match_val") or ""
        return f"UST:{ep}.{vc}[{mv}]" if mv else f"UST:{ep}.{vc}"
    if ad == "nyfed_markets":
        rt = upstream.get("rate_type") or upstream.get("kind") or ""
        sf = upstream.get("spread_fields") or ""
        return f"NYFED:{rt}({sf})" if sf else f"NYFED:{rt}"
    if ad == "dbnomics":
        return f"DBNOMICS:{upstream.get('provider') or ''}/{upstream.get('dataset') or ''}/{upstream.get('series') or ''}"
    if ad == "cn_housing":
        return f"NBS_70CITY:{upstream.get('tier') or 'ALL'}.{upstream.get('metric') or ''}.{upstream.get('mode') or ''}"
    return f"{ad.upper()}:{upstream.get('id') or ''}".rstrip(":")


def format_transform_pipeline(upstream: dict) -> str:
    if not isinstance(upstream, dict) or not upstream:
        return "raw"
    parts = []
    tr = upstream.get("transform")
    if tr:
        parts.append(str(tr))
    if upstream.get("diff_series_id") or upstream.get("diff_col") or upstream.get("diff_field"):
        parts.append("spread_diff")
    if upstream.get("ratio_series_id") or upstream.get("ratio_col"):
        parts.append("ratio")
    if upstream.get("invert"):
        parts.append("invert(1/x)")
    sc = upstream.get("scale")
    if sc is not None and float(sc) != 1.0:
        parts.append(f"scale={sc}")
    return " -> ".join(parts) if parts else "raw"


def extract_crisis_anchors(pts: list) -> list[dict]:
    anchors = []
    for key, label, d_start, d_end, d_target in CRISIS_WINDOWS:
        in_win = [p for p in pts if d_start <= str(p[0])[:10] <= d_end]
        if not in_win:
            continue
        best = min(in_win, key=lambda p: abs((int(str(p[0])[:4]) * 365 + int(str(p[0])[5:7]) * 30 + int(str(p[0])[8:10])) - (int(d_target[:4]) * 365 + int(d_target[5:7]) * 30 + int(d_target[8:10]))))
        anchors.append({
            "key": key,
            "label": label,
            "date": str(best[0])[:10],
            "value": round(float(best[1]), 4),
        })
    return anchors


def extract_manual_guides_from_js(js_path: Path) -> dict[str, dict]:
    if not js_path.exists():
        return {}
    txt = js_path.read_text(encoding="utf-8")
    ind_sec = txt.split("export const MODEL_GUIDES")[0]
    out: dict[str, dict] = {}
    for m in re.finditer(r"^\s{2}([a-z0-9_]+):\s*\{(.*?)^\s{2}\},", ind_sec, re.M | re.S):
        iid = m.group(1)
        blk = m.group(2)
        sm = re.search(r'summary:\s*"([^"]+)"', blk)
        fm = re.search(r'formula:\s*"([^"]+)"', blk)
        pm = re.search(r'pitfalls:\s*"([^"]+)"', blk)
        if not sm:
            continue
        ths = [
            {"label": tm.group(1), "desc": tm.group(2)}
            for tm in re.finditer(r'\{\s*label:\s*"([^"]+)",\s*desc:\s*"([^"]+)"\s*\}', blk)
        ]
        rm = re.search(r"related:\s*\[([^\]]*)\]", blk)
        rels = re.findall(r'"([a-z0-9_]+)"', rm.group(1)) if rm else []
        out[iid] = {
            "summary": sm.group(1),
            "formula": fm.group(1) if fm else "",
            "pitfalls": pm.group(1) if pm else "",
            "thresholds": ths,
            "related": rels,
        }
    return out


FREQ_LABELS = {
    "D": "日频（交易日/工作日）",
    "W": "周频",
    "M": "月频",
    "Q": "季频",
    "Y": "年频",
}

TRANSFORM_LABELS = {
    "raw": "原始官方口径（未做二次变换）",
    "yoy_pct": "同比涨跌幅 (YoY %，基于原序列 12 期/4 期变动计算)",
    "mom_diff": "环比差值 (MoM Δ，当期减去上期)",
    "spread_diff": "两序列利差/剪刀差 (A − B)",
    "ratio": "两序列比值 (A / B)",
    "invert(1/x)": "汇率倒数换算 (1 / x)",
}

SUBGROUP_SIGNIFICANCE = {
    "国民核算": "衡量经济体总产出规模与实际增速的核心基准，是划分扩张、放缓与收缩周期的顶层锚点；通常以不变价同比剥离价格扰动，以名义值对应企业营收与财政税基。",
    "景气与消费": "领先或同步反映企业排产订单、居民消费意愿与内需修复节奏。PMI 以 50 为荣枯分界，社零与消费信心直接刻画终端需求强度。",
    "工业与投资": "刻画制造业供给端开工强度与资本开支（固定资产投资）周期，对上游原材料需求、库存周期与名义 GDP 弹性具有直接传导作用。",
    "物价通胀": "衡量居民生活成本（CPI）与工业出厂价格（PPI）变动；CPI 决定货币政策空间与实际利率，PPI 反映中上游盈利与库存周期，二者差值刻画产业链利润分配。",
    "货币与信贷": "追踪广义/狭义货币供应（M2/M1）与社融信贷扩张节奏，是实体需求与通胀的领先金融变量；M1−M2 剪刀差与信贷脉冲常领先企业盈利与商品价格 2–3 个季度。",
    "财政与税收": "反映政府公共预算收支、税收弹性与逆周期调节力度；财政收入同比与名义增长高度相关，支出与赤字节奏直接影响基建投资与国债供给。",
    "房地产": "串联居民财富效应、地方政府土地财政与银行按揭信贷；一二三线与二手/新房价格分化及上涨城市占比（扩散度）是观察地产周期筑底的关键维度。",
    "外贸与储备": "衡量出口外需景气、进口内需强度与国际收支顺差，外汇与黄金储备决定汇率稳定缓冲垫及跨境流动性安全边际。",
    "部门杠杆与偿债": "按 BIS 统一可比口径衡量居民、非金融企业与政府部门债务占 GDP 比重及偿债比率（DSR），用于识别中长期资产负债表扩张或去杠杆阶段。",
    "劳动力市场": "美联储双重使命的核心支柱；失业率、非农就业、初请与职位空缺（JOLTS）刻画供需紧绷度，时薪与雇佣成本（ECI）直接决定服务通胀粘性。",
    "库存与高频景气": "通过库销比、耐久品订单与区域联储调查高频捕捉补库/去库拐点，往往领先季度 GDP 1–2 个季度释放边际变化。",
    "工业与外贸": "衡量美国工业产出、产能利用率与商品贸易逆差，是观察制造业回流、资本开支与美元经常账户支撑的实体指标。",
    "联储与货币信贷": "追踪美联储资产负债表（WALCL）、银行准备金、财政部一般账户（TGA）、逆回购（ON RRP）与商业银行信贷，刻画美元体系广义流动性松紧。",
    "财政与债务": "监测联邦财政赤字、公共债务规模与利息支出负担，直接决定美债净发行供给压力与长端期限溢价。",
    "经济增长与工业零售": "跨国可比追踪欧元区、日、英及主要新兴市场产出与零售动能，用于评估全球同步扩张或区域分化格局。",
    "全球领先与景气调查": "OECD 综合领先指标（CLI，100 为长期趋势线）与欧元区景气调查（ESI）旨在提前 6–9 个月捕捉全球周期拐点。",
    "劳动力与就业市场": "按国际可比口径跟踪主要经济体失业率与薪资压力，是判断海外央行政策利率维持高位或转向宽松的重要依据。",
    "全球物价与调和通胀": "欧盟调和通胀（HICP）与各国 CPI 遵循统一篮子口径，便于横向比较主要央行通胀达标进度与真实利率水平。",
    "货币信贷与央行资产": "对比美欧日等主要央行资产负债表与广义货币增速，刻画全球基础货币与跨境信用周期共振。",
    "对外贸易与供应链": "追踪全球贸易量、航运运价与港口吞吐，反映跨境商品循环景气与供应链瓶颈压力。",
    "全球住宅价格 (BIS)": "国际清算银行按 CPI 平减后的实际住宅价格指数，消除通胀幻觉，用于跨国比较地产估值与居民资产负债表周期。",
    "主权与公共部门债务": "按统一财政口径追踪主要经济体政府杠杆率，评估财政空间与主权债风险溢价。",
    "私人部门杠杆与偿债": "对比全球主要经济体居民与企业信贷/GDP 缺口及偿债率，辅助识别中长期金融周期位置。",
    "中国政策利率与工具": "刻画人民银行 7 天 OMO 逆回购（核心政策利率）、LPR、MLF 与存款准备金率（RRR）构成的中国货币政策利率走廊与数量工具。",
    "中国银行间与离岸资金": "DR007/FDR007 反映存款类机构质押回购基准资金成本，R007/FR007 含非银机构；二者利差刻画银行间分层流动性松紧，CNH HIBOR 刻画离岸人民币资金成本。",
    "中国国债与政金债": "中债国债（无风险基准）与国开债（含税收溢价、流动性极高）收益率曲线共同构成中国债券市场定价中枢，反映名义增长预期与货币政策预期。",
    "中国存单与信用债": "同业存单（NCD）反映商业银行主动负债成本，中票/城投债反映实体与地方融资信用定价，是观察宽信用传导效率的核心抓手。",
    "中国期限与信用利差": "期限利差（10Y−2Y / 10Y−1Y）反映增长与政策斜率预期；信用利差与政金-国债利差反映市场风险偏好与税收/流动性溢价。",
    "美国政策与货币市场": "联邦基金利率（EFFR）与有担保隔夜融资利率（SOFR）及其分位离散度（P99−P1）是全球美元无风险定价与回购市场微观压力的晴雨表。",
    "美债曲线与通胀预期": "名义美债收益率拆解为 TIPS 实际利率与盈亏平衡通胀预期（Breakeven），是全球大类资产估值折现率的核心锚点。",
    "美债期限溢价与利差": "10Y−2Y / 10Y−3M 利差刻画曲线倒挂与牛陡/熊陡周期；纽约联储 ACM 期限溢价剥离政策路径预期，衡量长端供需与不确定性补偿。",
    "美债期货筹码 (COT)": "CFTC 持仓报告揭示杠杆基金与资管机构在美债期货上的净多空拥挤度，用于识别极端仓位下的均值回归风险。",
    "海外央行政策利率": "汇总全球主要央行基准政策利率，直观追踪全球加息/降息扩散周期与跨国利差演变。",
    "欧元区主权曲线与信贷": "欧央行 AAA 主权收益率曲线与意/法/西对德债利差（BTP−Bund 等）是观察欧元区货币传导与碎片化风险的核心标尺。",
    "海外 10Y 主权债基准": "主要发达与新兴经济体 10 年期国债收益率，用于计算跨境名义/实际利差并追踪汇率套息驱动。",
    "美元与 G10 主要汇率": "美元指数（DXY）与欧元、日元、英镑等 G10 汇率反映主要经济体增长预期、货币政策利差与避险资本流向。",
    "亚太与新兴市场汇率": "追踪人民币（USD/CNY）及主要亚太/新兴货币兑美元走势，直接映射跨境贸易竞争力与资本流动压力。",
    "实际有效汇率 (REER)": "BIS 按贸易加权并经相对物价平减的实际有效汇率，比双边名义汇率更准确地衡量一国出口综合价格竞争力。",
    "CFTC 外汇筹码 (COT)": "追踪非商业与杠杆资金在主要货币期货上的净持仓占比，用于监测套息交易拥挤度与反转风险。",
    "能源化工商品": "原油与天然气既是工业生产核心成本，也是全球总体 CPI 与贸易条件波动的直接驱动源。",
    "贵金属与工业金属": "黄金兼具实际利率倒数、美元信用对冲与避险属性；铜等工业金属对全球制造业与基建需求高度敏感（俗称“铜博士”）。",
    "农产品与软商品": "刻画全球食品供应链成本与极端气候冲击，对新兴市场 CPI 权重影响显著。",
    "大宗跨品种比价与价差": "如金油比、金铜比、裂解价差等相对价格比率，剔除单一美元计价因素，更纯粹地刻画避险情绪与制造业景气分化。",
    "CFTC 商品筹码 (COT)": "追踪大宗商品期货投机净头寸拥挤度，辅助判断价格波动中基本面与金融资金驱动的相对权重。",
    "中国与港台股指": "沪深 300、中证 500/1000、创业板与恒生指数分别映射大盘蓝筹、中小盘成长与离岸中国资产的盈利预期和风险偏好。",
    "欧美日与全球股指": "标普 500、纳斯达克 100、欧股与日经 225 反映全球核心权益市场估值水平与跨区域资本配置重心。",
    "波动率与金融压力": "VIX（股市隐含波动）、GVZ/OVX 与芝加哥联储 NFCI 综合度量市场恐慌程度、跨市场流动性与广义金融条件松紧。",
    "信用利差与违约率": "高收益债（HY OAS）、投资级信用利差（IG OAS）与信用卡违约率领先反映企业再融资成本与居民部门信用压力。",
    "CFTC 股指筹码 (COT)": "反映机构与杠杆资金在美股指期货上的仓位极值，刻画市场风险敞口拥挤程度。",
}


def build_official_links(meta: dict, spec: dict | None = None) -> list[dict]:
    up = (spec or {}).get("upstream") or {}
    ad = str(up.get("adapter") or "").strip()
    src = str(meta.get("source") or "")
    links: list[dict] = []
    seen_urls: set[str] = set()

    def add(label: str, url: str, kind: str = "official") -> None:
        if url and url not in seen_urls:
            seen_urls.add(url)
            links.append({"label": label, "url": url, "kind": kind})

    if ad == "fred":
        sid = str(up.get("series_id") or "").strip()
        if sid:
            add(f"FRED 原始序列 ({sid})", f"https://fred.stlouisfed.org/series/{sid}", "series")
        for extra_k in ("diff_series_id", "ratio_series_id"):
            esid = str(up.get(extra_k) or "").strip()
            if esid:
                add(f"FRED 关联序列 ({esid})", f"https://fred.stlouisfed.org/series/{esid}", "series")
        if "劳工统计局" in src or "BLS" in src:
            add("美国劳工统计局 (BLS) 官网", "https://www.bls.gov/data/", "agency")
        elif "经济分析局" in src or "BEA" in src:
            add("美国经济分析局 (BEA) 官网", "https://www.bea.gov/data", "agency")
        elif "财政部" in src or "Treasury" in src:
            add("美国财政部利率与财政官网", "https://home.treasury.gov/resource-center/data-chart-center/interest-rates", "agency")
        elif "清算银行" in src or "BIS" in src:
            add("国际清算银行 (BIS) 数据门户", "https://data.bis.org/", "agency")
        elif "美联储" in src or "联储" in src or "Fed" in src:
            add("美联储 (Federal Reserve) 数据门户", "https://www.federalreserve.gov/data.htm", "agency")
        elif "CBOE" in src:
            add("CBOE 波动率指数官网", "https://www.cboe.com/tradable_products/vix/", "agency")
    elif ad == "bis":
        ds = str(up.get("dataset") or "").strip()
        topic_map = {
            "WS_TC": "https://data.bis.org/topics/TOTAL_CREDIT",
            "WS_SPP": "https://data.bis.org/topics/SPP",
            "WS_CBP_D_PUB": "https://data.bis.org/topics/CBP",
            "WS_EER": "https://data.bis.org/topics/EER",
            "WS_DSR": "https://data.bis.org/topics/DSR",
        }
        if ds in topic_map:
            add(f"BIS 官方专题 ({ds})", topic_map[ds], "series")
        add("国际清算银行 (BIS) 数据门户", "https://data.bis.org/", "agency")
    elif ad == "ecb_sdmx":
        flow = str(up.get("flow") or "").strip()
        if flow:
            add(f"欧央行数据集 ({flow})", f"https://data.ecb.europa.eu/data/datasets/{flow}", "series")
        add("欧洲央行 (ECB) 数据门户", "https://data.ecb.europa.eu/", "agency")
    elif ad == "eurostat":
        ds = str(up.get("dataset") or "").strip()
        if ds:
            add(f"Eurostat 数据表 ({ds})", f"https://ec.europa.eu/eurostat/databrowser/view/{ds}/default/table", "series")
        add("欧盟统计局 (Eurostat) 官网", "https://ec.europa.eu/eurostat/data/database", "agency")
    elif ad == "oecd_sdmx":
        add("OECD Data Explorer 官方库", "https://data-explorer.oecd.org/", "series")
        add("OECD 领先指标方法论", "https://www.oecd.org/en/data/indicators/composite-leading-indicator-cli.html", "agency")
    elif ad == "us_treasury":
        add("美国财政部 Fiscal Data 官网", "https://fiscaldata.treasury.gov/datasets/", "series")
    elif ad == "nyfed_markets":
        rt = str(up.get("rate_type") or "").strip().lower()
        if rt in ("sofr", "effr", "obfr", "bgcr", "tgcr"):
            add(f"纽约联储 {rt.upper()} 官方页", f"https://www.newyorkfed.org/markets/reference-rates/{rt}", "series")
        else:
            add("纽约联储公开市场操作 (Desk Operations)", "https://www.newyorkfed.org/markets/desk-operations/reverse-repo", "series")
    elif ad == "cftc_cot":
        add("CFTC 持仓报告 (COT) 官网", "https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm", "series")
    elif ad == "chinabond":
        add("中债估值中心收益率曲线官网", "https://yield.chinabond.com.cn/", "series")
    elif ad == "cfets":
        kind = str(up.get("kind") or "").lower()
        if "lpr" in kind:
            add("中国货币网 (CFETS) LPR 官网", "https://www.chinamoney.com.cn/chinese/bklpr/", "series")
        elif "shibor" in kind:
            add("中国货币网 (CFETS) Shibor 官网", "https://www.chinamoney.com.cn/chinese/bkshibor/", "series")
        else:
            add("中国货币网 (CFETS) 回购定盘利率", "https://www.chinamoney.com.cn/chinese/bkfrr/", "series")
    elif ad == "pboc":
        add("中国人民银行货币政策司官网", "https://www.pbc.gov.cn/zhengcehuobisi/125207/index.html", "series")
    elif ad == "cn_housing":
        add("国家统计局 70 城房价数据官网", "https://data.stats.gov.cn/", "series")
    elif ad == "dbnomics":
        prov = str(up.get("provider") or "").strip()
        ds = str(up.get("dataset") or "").strip()
        ser = str(up.get("series") or "").strip()
        if prov and ds and ser:
            add(f"DBnomics 原始序列 ({prov}/{ds})", f"https://db.nomics.world/{prov}/{ds}/{ser}", "series")
        add("DBnomics 开放宏观数据库", "https://db.nomics.world/", "agency")
    elif ad == "eastmoney":
        if "人民银行" in src:
            add("中国人民银行调查统计司官网", "https://www.pbc.gov.cn/diaochatongjisi/116219/index.html", "agency")
        elif "外汇管理" in src:
            add("国家外汇管理局统计数据官网", "https://www.safe.gov.cn/safe/tjsj/index.html", "agency")
        elif "海关" in src:
            add("海关总署统计数据官网", "https://www.customs.gov.cn/customs/302249/zfxxgk/2799825/index.html", "agency")
        elif "财政部" in src:
            add("财政部财政收支统计官网", "https://gks.mof.gov.cn/tongjishuju/", "agency")
        elif "物流与采购" in src:
            add("中国物流与采购联合会 (CCPI)", "https://www.chinawuliu.com.cn/", "agency")
        else:
            add("国家统计局国家数据官网", "https://data.stats.gov.cn/", "agency")
        add("东方财富宏观数据中心", "https://data.eastmoney.com/cjsj/", "mirror")
    elif ad == "eastmoney_kline":
        iid = str(meta.get("id") or "")
        if iid.startswith("cn_csi"):
            add("中证指数有限公司官网", "https://www.csindex.com.cn/", "agency")
        elif iid.startswith("hk_"):
            add("恒生指数有限公司官网", "https://www.hsi.com.hk/", "agency")
        elif "sp500" in iid or "ndx" in iid:
            add("标普道琼斯 / 纳斯达克指数官网", "https://www.spglobal.com/spdji/", "agency")
        add("东方财富行情快照", "https://quote.eastmoney.com/", "mirror")

    if not links:
        add("国家统计局国家数据官网", "https://data.stats.gov.cn/", "agency")
    return links


def build_caliber_and_significance(meta: dict, entry: dict, lin: dict, spec: dict | None = None) -> tuple[str, dict]:
    sg = str(meta.get("sub_group") or "").strip()
    sig = SUBGROUP_SIGNIFICANCE.get(sg) or "反映对应经济部门的周期位置与边际变化，可结合同类指标与历史分位进行横向对照。"
    freq_code = str(meta.get("freq") or lin.get("freq") or "")
    tr_raw = str(lin.get("transform") or "raw")
    tr_parts = [TRANSFORM_LABELS.get(p.strip(), p.strip()) for p in tr_raw.split("->")]
    caliber = {
        "agency": str(meta.get("source") or lin.get("source") or "公开官方机构"),
        "freq_label": FREQ_LABELS.get(freq_code, freq_code or "—"),
        "unit": str(meta.get("unit") or lin.get("unit") or "—"),
        "transform_label": "；".join(tr_parts),
        "upstream_code": str(lin.get("upstream_code") or ""),
        "span": f"{lin.get('start_date', '—')} 至 {lin.get('end_date', '—')}（{lin.get('points', 0)} 期）" if lin.get("points") else "—",
    }
    return sig, caliber


def compute_lineage(ind_id: str, meta: dict, spec: dict | None = None) -> dict:
    sp = ROOT / "data/series" / f"{ind_id}.json"
    if not sp.exists():
        return {}
    sdata = json.loads(sp.read_text(encoding="utf-8"))
    pts = decode_series_points(sdata)
    if not pts:
        return {}
    vals = [float(v) for _, v in pts]
    n = len(vals)
    svals = sorted(vals)
    min_pt = min(pts, key=lambda x: x[1])
    max_pt = max(pts, key=lambda x: x[1])
    latest_val = vals[-1]
    mean_v = sum(vals) / n
    std_v = math.sqrt(sum((v - mean_v) ** 2 for v in vals) / n) if n > 1 else 0.0
    le_cnt = sum(1 for v in svals if v <= latest_val + 1e-12)
    latest_pct = round((le_cnt / n) * 100.0, 1)
    latest_z = round((latest_val - mean_v) / std_v, 2) if std_v > 1e-12 else 0.0

    up = (spec or {}).get("upstream") or {}
    fallbacks = [
        str(fb.get("adapter"))
        for fb in ((spec or {}).get("fallback_upstreams") or [])
        if isinstance(fb, dict) and fb.get("adapter")
    ]

    return {
        "start_date": pts[0][0],
        "end_date": pts[-1][0],
        "points": n,
        "latest_value": round(latest_val, 4),
        "latest_date": pts[-1][0],
        "mean": round(mean_v, 4),
        "std": round(std_v, 4),
        "latest_pct": latest_pct,
        "latest_z": latest_z,
        "min": round(float(min_pt[1]), 4),
        "min_date": min_pt[0],
        "p5": round(percentile_sorted(svals, 5), 4),
        "p25": round(percentile_sorted(svals, 25), 4),
        "p50": round(percentile_sorted(svals, 50), 4),
        "p75": round(percentile_sorted(svals, 75), 4),
        "p95": round(percentile_sorted(svals, 95), 4),
        "max": round(float(max_pt[1]), 4),
        "max_date": max_pt[0],
        "source": meta.get("source") or "",
        "unit": meta.get("unit") or "",
        "freq": meta.get("freq") or "",
        "sub_group": meta.get("sub_group") or "",
        "adapter": str(up.get("adapter") or ""),
        "upstream_code": format_upstream_code(up),
        "transform": format_transform_pipeline(up),
        "fallbacks": fallbacks,
        "crisis_anchors": extract_crisis_anchors(pts),
    }


def main() -> int:
    authored_path = ROOT / "config/knowledge_authored.json"
    authored = json.loads(authored_path.read_text(encoding="utf-8")) if authored_path.exists() else {}
    js_manual = extract_manual_guides_from_js(ROOT / "web/knowledge.js")
    specs = load_indicators_config(ROOT / "config/indicators.yaml")
    spec_by_id = {str(s["id"]): s for s in specs}

    manifest = json.loads((ROOT / "data/manifest.json").read_text(encoding="utf-8"))
    inds = manifest.get("indicators") or []

    out_dir = ROOT / "data/knowledge"
    out_dir.mkdir(parents=True, exist_ok=True)
    buckets = {slug: {} for slug in GROUP_SLUGS.values()}

    authored_hits = 0
    for ind in inds:
        iid = ind["id"]
        slug = GROUP_SLUGS.get(ind.get("group"), "global_macro")
        base_doc = authored.get(iid) or js_manual.get(iid) or {}
        entry = dict(base_doc)
        if entry.get("summary"):
            authored_hits += 1
        lin = compute_lineage(iid, ind, spec_by_id.get(iid))
        entry["lineage"] = lin
        sig, caliber = build_caliber_and_significance(ind, entry, lin, spec_by_id.get(iid))
        entry["significance"] = sig
        entry["caliber"] = caliber
        entry["official_links"] = build_official_links(ind, spec_by_id.get(iid))
        buckets[slug][iid] = entry

    index_shards = {}
    total_bytes = 0
    for group_name, slug in GROUP_SLUGS.items():
        payload = {
            "version": "3.0",
            "group": group_name,
            "slug": slug,
            "count": len(buckets[slug]),
            "entries": buckets[slug],
        }
        raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        p = out_dir / f"{slug}.json"
        if not p.exists() or p.read_text(encoding="utf-8") != raw:
            p.write_text(raw, encoding="utf-8")
        total_bytes += len(raw.encode("utf-8"))
        index_shards[group_name] = {
            "slug": slug,
            "count": len(buckets[slug]),
            "bytes": len(raw.encode("utf-8")),
        }

    idx_payload = {
        "version": "3.0",
        "total_indicators": len(inds),
        "authored_extended": authored_hits,
        "coverage_pct": round((authored_hits / len(inds)) * 100.0, 2) if inds else 100.0,
        "shards": index_shards,
    }
    (out_dir / "index.json").write_text(
        json.dumps(idx_payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(
        f"[build_knowledge] total={len(inds)}, authored_extended={authored_hits} "
        f"({idx_payload['coverage_pct']}%), shards=6, total_kb={total_bytes/1024:.1f}KB"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
