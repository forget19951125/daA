import {
  bigint,
  decimal,
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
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
 * 资产类别枚举
 */
export const ASSET_SECTORS = [
  "crypto",
  "us_stock",
  "hk_stock",
  "cn_stock",
  "forex",
  "precious_metals",
] as const;

export type AssetSector = (typeof ASSET_SECTORS)[number];

/**
 * 市场快照表 - 存储每次采集的资金流向数据
 * net_flow > 0 表示净流入，< 0 表示净流出
 * net_flow 单位：USD（已换算）
 */
export const marketSnapshots = mysqlTable("market_snapshots", {
  id: int("id").autoincrement().primaryKey(),
  symbol: varchar("symbol", { length: 32 }).notNull(),
  name: varchar("name", { length: 128 }).notNull(),
  sector: mysqlEnum("sector", ASSET_SECTORS).notNull(),
  price: decimal("price", { precision: 20, scale: 6 }).notNull(),
  volume: bigint("volume", { mode: "number" }).notNull().default(0),
  netFlow: decimal("netFlow", { precision: 24, scale: 2 }).notNull(),
  netFlowPct: decimal("netFlowPct", { precision: 10, scale: 4 }).notNull().default("0"),
  currency: varchar("currency", { length: 8 }).notNull().default("USD"),
  exchangeRate: decimal("exchangeRate", { precision: 12, scale: 6 }).notNull().default("1"),
  dataSource: varchar("dataSource", { length: 32 }).notNull().default("yahoo"),
  capturedAt: timestamp("capturedAt").defaultNow().notNull(),
});

export type MarketSnapshot = typeof marketSnapshots.$inferSelect;
export type InsertMarketSnapshot = typeof marketSnapshots.$inferInsert;

/**
 * 历史资金流向聚合表 - 按天聚合，用于历史趋势图
 */
export const flowHistory = mysqlTable("flow_history", {
  id: int("id").autoincrement().primaryKey(),
  symbol: varchar("symbol", { length: 32 }).notNull(),
  sector: mysqlEnum("sector", ASSET_SECTORS).notNull(),
  date: varchar("date", { length: 16 }).notNull(), // YYYY-MM-DD
  netFlowTotal: decimal("netFlowTotal", { precision: 24, scale: 2 }).notNull(),
  netFlowPctAvg: decimal("netFlowPctAvg", { precision: 10, scale: 4 }).notNull().default("0"),
  dataPoints: int("dataPoints").notNull().default(1),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type FlowHistory = typeof flowHistory.$inferSelect;
export type InsertFlowHistory = typeof flowHistory.$inferInsert;

/**
 * 预警记录表 - 记录异常大额资金流向事件
 */
export const alertLogs = mysqlTable("alert_logs", {
  id: int("id").autoincrement().primaryKey(),
  symbol: varchar("symbol", { length: 32 }).notNull(),
  sector: mysqlEnum("sector", ASSET_SECTORS).notNull(),
  alertType: mysqlEnum("alertType", ["large_inflow", "large_outflow"]).notNull(),
  netFlow: decimal("netFlow", { precision: 24, scale: 2 }).notNull(),
  netFlowPct: decimal("netFlowPct", { precision: 10, scale: 4 }).notNull(),
  threshold: decimal("threshold", { precision: 10, scale: 4 }).notNull(),
  notified: int("notified").notNull().default(0),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type AlertLog = typeof alertLogs.$inferSelect;
export type InsertAlertLog = typeof alertLogs.$inferInsert;
