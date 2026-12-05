# MacroView Next — 现代宏观经济数据平台规划包

> 本目录是跨会话开发交接包，完整保留了前期对 `macroview.club` 的竞品实测、现代响应式 + 暗黑模式视觉原型、免费数据源实测结论与分阶段研发规划。**新开会话并将本目录设为工作区后，即可直接进入 Phase 1 开发。**

## 目录结构

```text
/Volumes/新加卷/宏观经济/
├── index.html                         # 生产级零外链主入口（5 大视图 + 知识百科弹窗 + 一键研报弹窗）
├── DEPLOY.md                          # 本地预览、GitHub Pages 与 Cloudflare Pages 上线指南
├── README.md                          # 本文件：项目入口与快速启动说明
├── .github/workflows/update-data.yml  # GitHub Actions 每日双时段自动抓取与提交工作流
├── web/                               # 原生 ES Module 前端（50 指标+9 模型百科、7 大分析模型、一键研报生成器与 Canvas 引擎）
├── config/
│   └── indicators.yaml                # 声明式指标注册表（50 项全球核心宏观、利率、汇率与金融风险指标）
├── scripts/                           # Python 数据抓取管线、质量校验闸门、全球宽表与 31 省市构建器
├── tests/                             # Python 标准库 unittest 单元测试套件（14/14 PASS）
├── data/                              # 静态分片真实 JSON（manifest、50 序列、80 国全球宽表、31 省市）
├── docs/
│   ├── 01-architecture-plan.md        # 产品拆解、技术架构、数据契约与分期路线图
│   ├── 02-data-sources-verified.md    # 2026-12-05 实测数据源清单、接口参数与避坑指南
│   └── 03-next-development-plan.md    # 分阶段研发规划与已勾选验收核对表
└── prototype/
    └── macroview-demo.html            # 早期单页视觉原型（已添加跳转至生产版 index.html）
```

## 已确认的核心决策

1. **视觉与交互基准**：完全延续 [prototype/macroview-demo.html](prototype/macroview-demo.html) 的现代金融工作台风格（流体响应式、原生 `<dialog>` 移动端抽屉、浅色/暗黑模式一键切换、双 Y 轴叠加对比、美国衰退阴影带、历史明细排序表、CSV 导出与 AI 解读提示词）。
2. **数据架构路线（路径 B）**：采用「**声明式配置 `indicators.yaml` + Python 定时抓取 + 静态分片 JSON**」，前端只读本地/CDN 静态 JSON，零常驻数据库维护成本，上游故障自动保留旧版数据不白屏。
3. **数据源策略（\$0/月 起步）**：
   - 中国宏观与中美国债/利率：东方财富公开数据中心（已实测 14/14 秒通，更新至 `2026-11/12`）；
   - 全球官方宏观与债务/GDP：DBnomics（94 家官方机构免 Key 直连）+ 美国财政部/欧央行官方 API；
   - 美国高频序列与全球 200 国横向对比：FRED API + World Bank API（通过 **GitHub Actions** 海外节点每日自动拉取，避开本机代理 TLS 抖动）。
4. **本机环境备注**：当前 Mac 默认 PATH 有 `/usr/bin/python3`，尚未安装 `node`/`npx`。Phase 1 可先用「Python 数据管线 + 零构建现代前端（或安装 Node LTS 后启用 Next.js + ECharts + `modern-web-guidance`）」。

## 新会话直接复制的开场指令

将 `/Volumes/新加卷/宏观经济` 设为工作区后，直接发送：

> 请先阅读本项目的 `README.md` 与 `docs/03-next-development-plan.md`（辅以 `docs/01-architecture-plan.md`、`docs/02-data-sources-verified.md`、`config/indicators.yaml` 及 `scripts/`）。
> 按规划启动 **Phase 1A 与 Phase 1B 开发**：先加固 `scripts/fetch_all.py` 补齐完整的 `data/manifest.json` 并扩充核心指标，再将前端升级为动态读取真实 JSON、支持跨频率双轴 LOCF 对齐与区间筛选的可运行版本并在浏览器实测验收。
