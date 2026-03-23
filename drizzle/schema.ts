import {
  bigint,
  decimal,
  float,
  index,
  uniqueIndex,
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  unique,
  varchar,
} from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

/**
 * 股票信号表 - 存储每日扫描到的技术指标信号
 */
export const stockSignals = mysqlTable(
  "stock_signals",
  {
    id: int("id").autoincrement().primaryKey(),
    /** 股票代码，如 000001 */
    stockCode: varchar("stockCode", { length: 10 }).notNull(),
    /** 股票名称 */
    stockName: varchar("stockName", { length: 50 }).notNull(),
    /** 信号类型: bull=超级趋势多头, bear=超级趋势空头, zjxc_long=吸筹DMI多头, zjxc_short=吸筹DMI空头, qsdd=趋势起点 */
    signalType: mysqlEnum("signalType", ["bull", "bear", "zjxc_long", "zjxc_short", "qsdd"]).notNull(),
    /** 信号触发日期 YYYYMMDD */
    signalDate: varchar("signalDate", { length: 10 }).notNull(),
    /** 收盘价 */
    closePrice: decimal("closePrice", { precision: 10, scale: 3 }),
    /** 涨跌幅 % */
    changePercent: decimal("changePercent", { precision: 8, scale: 3 }),
    /** 成交量（手） */
    volume: bigint("volume", { mode: "number" }),
    /** 成交额（元），volume × closePrice × 100 估算 */
    amount: bigint("amount", { mode: "number" }),
    /** ATR 值 */
    atrValue: decimal("atrValue", { precision: 10, scale: 4 }),
    /** SuperTrend 轨道值 */
    stBand: decimal("stBand", { precision: 10, scale: 3 }),
    /** DI+ 值 */
    diPlus: decimal("diPlus", { precision: 8, scale: 4 }),
    /** DI- 值 */
    diMinus: decimal("diMinus", { precision: 8, scale: 4 }),
    /** ADX 值 */
    adxValue: decimal("adxValue", { precision: 8, scale: 4 }),
    /** 市场类型: SH=上海, SZ=深圳 */
    market: varchar("market", { length: 5 }),
    /** 行业板块，如 银行Ⅱ、电网设备 */
    industry: varchar("industry", { length: 50 }),
    /** 总市值（元） */
    totalMarketCap: bigint("totalMarketCap", { mode: "number" }),
    /** 流通市值（元） */
    circMarketCap: bigint("circMarketCap", { mode: "number" }),
    /** 机构持仓标记 JSON，如 {"shebao":true,"mingxing":true,"guoqi":false,"waizi":false} */
    institutionFlags: text("institutionFlags"),
    /** AI 买入评分 0-100，由 DeepSeek 分析后自动生成 */
    aiScore: int("aiScore"),
    /** 十大流通股东列表，逗号分隔，如 "中央汇金(5.2%),社保基金(3.1%)" */
    holdersStr: text("holdersStr"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => [
    index("idx_signal_date").on(t.signalDate),
    index("idx_stock_code").on(t.stockCode),
    index("idx_signal_type").on(t.signalType),
    index("idx_date_type").on(t.signalDate, t.signalType),
    uniqueIndex("uq_signal").on(t.stockCode, t.signalType, t.signalDate),
  ]
);

export type StockSignal = typeof stockSignals.$inferSelect;
export type InsertStockSignal = typeof stockSignals.$inferInsert;

/**
 * 用户自选股表
 */
export const watchlist = mysqlTable(
  "watchlist",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    stockCode: varchar("stockCode", { length: 10 }).notNull(),
    stockName: varchar("stockName", { length: 50 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => [
    index("idx_user_id").on(t.userId),
    index("idx_user_stock").on(t.userId, t.stockCode),
  ]
);

export type Watchlist = typeof watchlist.$inferSelect;
export type InsertWatchlist = typeof watchlist.$inferInsert;

/**
 * 扫描任务记录表
 */
export const scanJobs = mysqlTable("scan_jobs", {
  id: int("id").autoincrement().primaryKey(),
  /** 扫描日期 YYYYMMDD */
  scanDate: varchar("scanDate", { length: 10 }).notNull(),
  status: mysqlEnum("status", ["pending", "running", "completed", "failed"]).default("pending").notNull(),
  /** 扫描股票总数 */
  totalStocks: int("totalStocks").default(0),
  /** 已处理数量 */
  processedStocks: int("processedStocks").default(0),
  /** 发现信号数量 */
  signalsFound: int("signalsFound").default(0),
  /** 错误信息 */
  errorMsg: text("errorMsg"),
  startedAt: timestamp("startedAt"),
  completedAt: timestamp("completedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type ScanJob = typeof scanJobs.$inferSelect;
export type InsertScanJob = typeof scanJobs.$inferInsert;

/**
 * LLM 分析报告缓存表
 */
export const llmReports = mysqlTable(
  "llm_reports",
  {
    id: int("id").autoincrement().primaryKey(),
    stockCode: varchar("stockCode", { length: 10 }).notNull(),
    signalDate: varchar("signalDate", { length: 10 }).notNull(),
    signalType: varchar("signalType", { length: 20 }).notNull(),
    reportContent: text("reportContent").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("uq_report").on(t.stockCode, t.signalDate, t.signalType)]
);

export type LlmReport = typeof llmReports.$inferSelect;

/**
 * 股票日线K线缓存表 - 存储每只股票的完整历史日线数据
 * 用于信号计算时无需每次重新从网络获取
 */
export const stockKlines = mysqlTable(
  "stock_klines",
  {
    id: bigint("id", { mode: "number" }).autoincrement().primaryKey(),
    /** 股票代码 */
    stockCode: varchar("stockCode", { length: 10 }).notNull(),
    /** 交易日期 YYYYMMDD */
    tradeDate: varchar("tradeDate", { length: 10 }).notNull(),
    open: decimal("open", { precision: 10, scale: 3 }).notNull(),
    high: decimal("high", { precision: 10, scale: 3 }).notNull(),
    low: decimal("low", { precision: 10, scale: 3 }).notNull(),
    close: decimal("close", { precision: 10, scale: 3 }).notNull(),
    volume: bigint("volume", { mode: "number" }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (t) => [
    unique("uq_stock_date").on(t.stockCode, t.tradeDate),
    index("idx_kline_code").on(t.stockCode),
    index("idx_kline_date").on(t.tradeDate),
  ]
);

export type StockKline = typeof stockKlines.$inferSelect;
export type InsertStockKline = typeof stockKlines.$inferInsert;
