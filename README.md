# Stock Monitor（选股器 2.0）

A 股全市场技术信号扫描与监控系统，基于 SuperTrend、DMI 等技术指标识别 Bull/Bear、多/空信号，集成 DeepSeek AI 做基本面分析，支持自选股管理与信号提醒。

---

## 一、项目概述

| 项目 | 说明 |
|------|------|
| **项目名称** | stock-monitor（选股器 2.0） |
| **版本** | 1.0.0 |
| **许可证** | MIT |
| **用途** | A 股全市场技术信号扫描、监控、分析与自选股管理 |

### 核心能力

- **全市场扫描**：覆盖沪深 A 股约 5000+ 只股票
- **技术信号识别**：SuperTrend（ATR=13, mult=3.0）、DMI（period=12）、吸筹 DMI 多空
- **信号类型**：`bull`（超级趋势多头）、`bear`（超级趋势空头）、`zjxc_long`（吸筹 DMI 多）、`zjxc_short`（吸筹 DMI 空）、`qsdd`（趋势起点）
- **AI 基本面分析**：集成 DeepSeek API，政策面/消息面/情绪面/机构持仓综合分析
- **自选股管理**：添加/删除自选股，信号触发时应用内提醒
- **股票池分布**：社保池、今日 5 板、短期资金池等外部股票池命中统计

---

## 二、技术栈

| 层级 | 技术 |
|------|------|
| **前端** | React 19、Vite 7、TypeScript、Tailwind CSS 4、Radix UI、Recharts、Wouter、TanStack Query、tRPC |
| **后端** | Node.js、Express、tRPC、Drizzle ORM |
| **数据库** | MySQL（mysql2） |
| **扫描引擎** | Python 3.11、akshare、pandas、mysql-connector-python |
| **AI 分析** | DeepSeek API |
| **部署** | PM2、esbuild 打包 |

---

## 三、目录结构

```
daA/
├── client/                    # 前端 React 应用
│   └── src/
│       ├── main.tsx           # 入口
│       ├── App.tsx            # 路由
│       ├── pages/             # 页面：Home, Watchlist, NotFound
│       ├── components/        # UI 组件（AnalysisPanel, ScanStatus 等）
│       ├── lib/               # 工具（trpc, signals 等）
│       ├── contexts/          # ThemeContext
│       └── _core/             # 核心逻辑（useAuth 等）
├── server/                    # 后端 Node.js
│   ├── _core/                 # 核心：index.ts, trpc.ts, vite.ts, oauth, llm, context
│   ├── routers.ts             # tRPC 路由定义
│   ├── db.ts                  # 数据库操作
│   ├── scheduler.ts           # 定时扫描调度
│   ├── storage.ts
│   └── scanner/               # Python 扫描器
│       ├── scanner.py         # 主扫描脚本
│       ├── indicators.py      # 指标计算（SuperTrend、DMI）
│       └── __init__.py
├── shared/                    # 共享类型与常量
│   ├── types.ts
│   ├── const.ts
│   └── _core/errors.ts
├── drizzle/                   # 数据库 Schema 与迁移
│   └── schema.ts
├── scripts/                   # 脚本
│   ├── run-local-scan.ts      # 本地扫描入口
│   ├── deploy.sh
│   ├── LOCAL_DEPLOY.md        # 本地部署说明
│   └── *.py                   # 测试/回填脚本
├── patches/                   # 依赖补丁（wouter）
├── global-liquidity-monitor/  # 子项目：全球流动性监控（独立应用）
├── package.json
├── vite.config.ts
├── tsconfig.json
├── drizzle.config.ts
├── ecosystem.config.cjs       # PM2 配置
├── requirements-scanner.txt   # Python 扫描器依赖
└── todo.md                    # 项目 TODO 与变更记录
```

---

## 四、快速开始

### 4.1 前置条件

- Node.js 18+
- pnpm
- Python 3.11 + akshare
- MySQL（已创建数据库 `stock_monitor`）

### 4.2 安装与初始化

```bash
# 安装依赖
pnpm install

# Python 扫描器依赖
pip install -r requirements-scanner.txt
# 或：pip install akshare pandas mysql-connector-python requests

# 创建数据库（若未创建）
mysql -u root -e "CREATE DATABASE IF NOT EXISTS stock_monitor;"

# 执行数据库迁移（建表）
pnpm db:push
```

### 4.3 环境变量

在项目根目录创建 `.env` 文件：

```env
DATABASE_URL=mysql://user:password@localhost:3306/stock_monitor
DEEPSEEK_API_KEY=sk-xxx          # DeepSeek API 密钥（AI 分析用）
PYTHON_PATH=/usr/bin/python3.11  # Python 可执行路径（可选，默认 python3）
PORT=3000                        # 服务端口（生产环境 3535/3636）
```

### 4.4 启动服务

```bash
# 开发模式（前端 + 后端）
pnpm dev
```

浏览器访问 http://localhost:3000

### 4.5 执行扫描

```bash
# 自动判断今天/前一交易日
pnpm run scan:local

# 指定日期
pnpm run scan:local 20260320
```

---

## 五、主要功能模块

### 5.1 信号扫描（`server/scanner/`）

- 使用 **akshare** 获取股票列表和日线数据（`stock_zh_a_daily` 新浪数据源，实时日 K，延迟约 1–3 分钟）
- `stock_klines` 表缓存历史 K 线：首次全量、后续增量
- `indicators.py` 计算 SuperTrend、DMI 等指标
- 多线程并发（默认 10 workers）
- 自动获取行业、市值、机构持仓、AI 评分

### 5.2 tRPC API（`server/routers.ts`）

| 路由 | 功能 |
|------|------|
| `signals` | 信号列表、汇总、可用日期、行业统计 |
| `scan` | 触发扫描、状态查询、重置 |
| `watchlist` | 自选股增删查 |
| `analysis` | AI 分析（缓存 + 生成） |
| `stockPools` | 外部股票池（社保池、5 板等） |
| `notify` | 自选股信号提醒 |
| `auth` | 登录状态、登出 |

### 5.3 定时任务（`server/scheduler.ts`）

- 工作日北京时间 **16:00** 自动触发全市场扫描
- 扫描日期逻辑：16:00 前用前一交易日，16:00 后用当天
- 任务互斥：running/pending 时拒绝新建
- 超时检测与卡住任务清理

### 5.4 数据库表（`drizzle/schema.ts`）

| 表名 | 说明 |
|------|------|
| `users` | 用户 |
| `stock_signals` | 信号记录（代码、名称、类型、日期、价格、指标、行业、市值、机构、AI 评分等） |
| `stock_klines` | K 线缓存（date, open, high, low, close, volume） |
| `watchlist` | 自选股 |
| `scan_jobs` | 扫描任务 |
| `llm_reports` | AI 报告缓存 |

### 5.5 前端页面

- **Home**：信号列表、筛选、排序、板块/股票池分布、AI 分析面板
- **Watchlist**：自选股管理

---

## 六、架构示意

```
[浏览器] ←→ [Express + Vite/静态] ←→ [tRPC API]
                    ↓
            [MySQL] + [Python scanner]
                    ↓
            [DeepSeek API]（AI 分析）
```

**入口点**：

- 前端：`client/src/main.tsx` → `App.tsx` → Wouter 路由
- 后端：`server/_core/index.ts`（Express + tRPC + Vite/静态资源）
- 扫描：`server/scanner/scanner.py`（由 Node 或 `scripts/run-local-scan.ts` 调用）

---

## 七、常用脚本

| 命令 | 说明 |
|------|------|
| `pnpm dev` | 开发模式（tsx watch + Vite） |
| `pnpm build` | Vite 构建前端 + esbuild 打包后端 |
| `pnpm start` | 生产模式运行 |
| `pnpm db:push` | Drizzle 生成并执行迁移 |
| `pnpm scan:local` | 本地触发扫描 |
| `pnpm check` | TypeScript 类型检查 |
| `pnpm test` | 运行测试 |

---

## 八、子项目：global-liquidity-monitor

`global-liquidity-monitor/` 为独立子项目，侧重全球流动性监控，包含：

- 独立 `package.json`、`vite.config.ts`、`drizzle.config.ts`
- 独立 `client`、`server`、`shared`
- 市场数据采集（`marketCollector.ts`）
- 独立数据库 schema

---

## 九、相关文档

- [todo.md](./todo.md) - 功能清单、Bug 修复、架构变更
- [scripts/LOCAL_DEPLOY.md](./scripts/LOCAL_DEPLOY.md) - 本地部署与运行说明
