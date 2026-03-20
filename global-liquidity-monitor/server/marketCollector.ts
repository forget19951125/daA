/**
 * 全球市场资金流向数据采集服务
 *
 * 净流向计算说明：
 * - 股票/ETF类（volume = 股数）：net_flow = (close - open) / open × volume × close  单位：USD
 * - 加密货币类（volume = USD成交额）：net_flow = (close - open) / open × volume  单位：USD（不再乘以价格）
 * - 外汇类（volume = 0，无集中成交量）：net_flow_pct = (close - open) / open × 100，net_flow 用名义成交额估算
 * - 贵金属期货（volume = 合约数）：net_flow = (close - open) / open × volume × close  单位：USD
 */

import { callDataApi } from "./_core/dataApi";
import { getDb } from "./db";
import { marketSnapshots, flowHistory, alertLogs, type InsertMarketSnapshot } from "../drizzle/schema";
import { eq, and, desc } from "drizzle-orm";
import { notifyOwner } from "./_core/notification";

// 异常流向阈值（净流向百分比超过此值触发预警）
const ALERT_THRESHOLD_PCT = 3.0;

/**
 * 资产类型：决定净流向计算方式
 * - stock_etf: 股票/ETF，volume=股数，需乘以价格
 * - crypto: 加密货币，volume=USD成交额，不需乘以价格
 * - forex: 外汇，volume=0，用名义成交额估算
 * - futures: 期货，volume=合约数，需乘以合约价值
 */
type AssetType = "stock_etf" | "crypto" | "forex" | "futures";

/**
 * 监控的资产配置列表
 */
export const MONITORED_ASSETS: Array<{
  symbol: string;
  name: string;
  sector: InsertMarketSnapshot["sector"];
  region: string;
  currency: string;
  assetType: AssetType;
  nominalVolume?: number; // 外汇用：名义日成交额（USD，用于估算流向规模）
}> = [
  // ── 加密货币（volume = USD 成交额，不乘价格）──
  { symbol: "BTC-USD",  name: "比特币 BTC",    sector: "crypto",         region: "US", currency: "USD", assetType: "crypto" },
  { symbol: "ETH-USD",  name: "以太坊 ETH",    sector: "crypto",         region: "US", currency: "USD", assetType: "crypto" },
  { symbol: "BNB-USD",  name: "币安币 BNB",    sector: "crypto",         region: "US", currency: "USD", assetType: "crypto" },
  { symbol: "SOL-USD",  name: "Solana SOL",    sector: "crypto",         region: "US", currency: "USD", assetType: "crypto" },
  { symbol: "XRP-USD",  name: "瑞波币 XRP",    sector: "crypto",         region: "US", currency: "USD", assetType: "crypto" },
  { symbol: "DOGE-USD", name: "狗狗币 DOGE",   sector: "crypto",         region: "US", currency: "USD", assetType: "crypto" },
  { symbol: "ADA-USD",  name: "艾达币 ADA",    sector: "crypto",         region: "US", currency: "USD", assetType: "crypto" },

  // ── 美股（volume = 股数，需乘以价格）──
  { symbol: "SPY",  name: "标普500 ETF",     sector: "us_stock",  region: "US", currency: "USD", assetType: "stock_etf" },
  { symbol: "QQQ",  name: "纳斯达克100 ETF", sector: "us_stock",  region: "US", currency: "USD", assetType: "stock_etf" },
  { symbol: "DIA",  name: "道琼斯 ETF",      sector: "us_stock",  region: "US", currency: "USD", assetType: "stock_etf" },
  { symbol: "IWM",  name: "罗素2000 ETF",    sector: "us_stock",  region: "US", currency: "USD", assetType: "stock_etf" },
  { symbol: "XLK",  name: "科技板块 XLK",    sector: "us_stock",  region: "US", currency: "USD", assetType: "stock_etf" },
  { symbol: "XLF",  name: "金融板块 XLF",    sector: "us_stock",  region: "US", currency: "USD", assetType: "stock_etf" },
  { symbol: "XLE",  name: "能源板块 XLE",    sector: "us_stock",  region: "US", currency: "USD", assetType: "stock_etf" },

  // ── 港股（volume = 股数，需乘以价格）──
  { symbol: "2800.HK", name: "盈富基金 HSI",    sector: "hk_stock", region: "HK", currency: "HKD", assetType: "stock_etf" },
  { symbol: "2828.HK", name: "恒生中国企业",     sector: "hk_stock", region: "HK", currency: "HKD", assetType: "stock_etf" },
  { symbol: "3032.HK", name: "恒生科技ETF",      sector: "hk_stock", region: "HK", currency: "HKD", assetType: "stock_etf" },
  { symbol: "9988.HK", name: "阿里巴巴",         sector: "hk_stock", region: "HK", currency: "HKD", assetType: "stock_etf" },
  { symbol: "0700.HK", name: "腾讯控股",         sector: "hk_stock", region: "HK", currency: "HKD", assetType: "stock_etf" },

  // ── A股（volume = 股数，需乘以价格）──
  { symbol: "510300.SS", name: "沪深300ETF",   sector: "cn_stock", region: "US", currency: "CNY", assetType: "stock_etf" },
  { symbol: "510500.SS", name: "中证500ETF",   sector: "cn_stock", region: "US", currency: "CNY", assetType: "stock_etf" },
  { symbol: "159915.SZ", name: "创业板ETF",    sector: "cn_stock", region: "US", currency: "CNY", assetType: "stock_etf" },
  { symbol: "512010.SS", name: "医药ETF",      sector: "cn_stock", region: "US", currency: "CNY", assetType: "stock_etf" },
  { symbol: "512880.SS", name: "证券ETF",      sector: "cn_stock", region: "US", currency: "CNY", assetType: "stock_etf" },

  // ── 外汇（volume=0，用名义成交额估算，nominalVolume 单位 USD/天）──
  // 名义成交额参考 BIS 2022 外汇市场报告（日均成交额）
  { symbol: "EURUSD=X", name: "欧元/美元",   sector: "forex", region: "US", currency: "USD", assetType: "forex", nominalVolume: 1_100_000_000_000 },
  { symbol: "USDJPY=X", name: "美元/日元",   sector: "forex", region: "US", currency: "USD", assetType: "forex", nominalVolume: 1_000_000_000_000 },
  { symbol: "GBPUSD=X", name: "英镑/美元",   sector: "forex", region: "US", currency: "USD", assetType: "forex", nominalVolume: 700_000_000_000 },
  { symbol: "USDCNH=X", name: "美元/人民币", sector: "forex", region: "US", currency: "USD", assetType: "forex", nominalVolume: 300_000_000_000 },
  { symbol: "DX-Y.NYB", name: "美元指数 DXY", sector: "forex", region: "US", currency: "USD", assetType: "forex", nominalVolume: 500_000_000_000 },

  // ── 贵金属（volume = 合约数，需乘以价格）──
  { symbol: "GLD",  name: "黄金ETF GLD",  sector: "precious_metals", region: "US", currency: "USD", assetType: "stock_etf" },
  { symbol: "SLV",  name: "白银ETF SLV",  sector: "precious_metals", region: "US", currency: "USD", assetType: "stock_etf" },
  { symbol: "GC=F", name: "黄金期货",     sector: "precious_metals", region: "US", currency: "USD", assetType: "futures" },
  { symbol: "SI=F", name: "白银期货",     sector: "precious_metals", region: "US", currency: "USD", assetType: "futures" },
];

/**
 * 货币汇率（近似值，用于将非 USD 资产换算为 USD 净流向）
 */
const EXCHANGE_RATES: Record<string, number> = {
  USD: 1.0,
  HKD: 0.128,
  CNY: 0.138,
  EUR: 1.08,
  GBP: 1.27,
  JPY: 0.0063,
};

interface YahooChartResult {
  meta: {
    regularMarketPrice: number;
    regularMarketVolume?: number;
    currency?: string;
  };
  timestamp?: number[];
  indicators?: {
    quote?: Array<{
      close?: (number | null)[];
      open?: (number | null)[];
      high?: (number | null)[];
      low?: (number | null)[];
      volume?: (number | null)[];
    }>;
  };
}

/**
 * 从 Yahoo Finance 获取单个资产的数据
 */
async function fetchAssetData(symbol: string, region: string): Promise<YahooChartResult | null> {
  try {
    const response = await callDataApi("YahooFinance/get_stock_chart", {
      query: {
        symbol: String(symbol),
        region: String(region),
        interval: "1d",
        range: "5d",
      },
    }) as Record<string, unknown>;

    const chart = response?.chart as Record<string, unknown> | undefined;
    const chartResult = chart?.result as YahooChartResult[] | undefined;
    if (chartResult?.[0]) {
      return chartResult[0];
    }
    return null;
  } catch (err) {
    console.error(`[Collector] Failed to fetch ${symbol}:`, err);
    return null;
  }
}

/**
 * 计算净资金流向（根据资产类型使用不同计算方式）
 *
 * 核心逻辑：
 * - 净流向方向：收盘价 > 开盘价 = 净流入（买盘强），反之净流出
 * - 净流向幅度：价格变化幅度 × 成交规模
 *
 * 各类型计算：
 * - crypto:    pct × volume（volume 已是 USD 成交额）
 * - stock_etf: pct × volume × close（volume 是股数，需换算为 USD）
 * - futures:   pct × volume × close（volume 是合约数）
 * - forex:     pct × nominalVolume（外汇无集中成交量，用名义成交额估算方向）
 */
function calculateNetFlow(
  result: YahooChartResult,
  assetType: AssetType,
  nominalVolume?: number
): {
  netFlow: number;
  netFlowPct: number;
  price: number;
  volume: number;
} {
  const meta = result.meta;
  const quotes = result.indicators?.quote?.[0];
  const price = meta.regularMarketPrice;
  const marketVolume = meta.regularMarketVolume ?? 0;

  if (!quotes) {
    return { netFlow: 0, netFlowPct: 0, price, volume: marketVolume };
  }

  const closes = (quotes.close ?? []).filter((c): c is number => c !== null && c !== undefined);
  const opens  = (quotes.open  ?? []).filter((o): o is number => o !== null && o !== undefined);
  const volumes = (quotes.volume ?? []).filter((v): v is number => v !== null && v !== undefined);

  // 取最新一天（去除重复的当日实时数据：取倒数第二条如果最后两条相同）
  let lastClose = closes.length > 0 ? closes[closes.length - 1]! : price;
  let lastOpen  = opens.length > 0  ? opens[opens.length - 1]!   : price;
  let lastVolume = volumes.length > 0 ? volumes[volumes.length - 1]! : marketVolume;

  // 如果最后两条收盘价相同（实时数据重复），取倒数第二条
  if (closes.length >= 2 && opens.length >= 2 && volumes.length >= 2) {
    const secondLastClose = closes[closes.length - 2]!;
    const secondLastOpen  = opens[opens.length - 2]!;
    if (Math.abs(lastClose - secondLastClose) < 0.0001 && Math.abs(lastOpen - secondLastOpen) < 0.0001) {
      // 数据重复，使用倒数第二条
      lastClose  = secondLastClose;
      lastOpen   = opens[opens.length - 2]!;
      lastVolume = volumes[volumes.length - 2]!;
    }
  }

  if (!lastOpen || lastOpen === 0) {
    return { netFlow: 0, netFlowPct: 0, price, volume: lastVolume };
  }

  const priceDeltaPct = (lastClose - lastOpen) / lastOpen;
  const netFlowPct = priceDeltaPct * 100;
  let netFlow = 0;

  switch (assetType) {
    case "crypto":
      // 加密货币：volume 已是 USD 成交额，直接用
      netFlow = priceDeltaPct * lastVolume;
      break;

    case "stock_etf":
      // 股票/ETF：volume 是股数，需乘以收盘价换算为 USD
      netFlow = priceDeltaPct * lastVolume * lastClose;
      break;

    case "futures":
      // 期货：volume 是合约数，乘以收盘价
      netFlow = priceDeltaPct * lastVolume * lastClose;
      break;

    case "forex":
      // 外汇：无集中成交量，用名义成交额估算资金流向方向和规模
      // nominalVolume 是该货币对的日均 BIS 成交额（USD）
      netFlow = priceDeltaPct * (nominalVolume ?? 100_000_000_000);
      break;
  }

  return {
    netFlow,
    netFlowPct,
    price: lastClose,
    volume: lastVolume,
  };
}

/**
 * 采集所有资产数据并存入数据库
 */
export async function collectAllMarketData(): Promise<InsertMarketSnapshot[]> {
  const db = await getDb();
  if (!db) {
    console.warn("[Collector] Database not available");
    return [];
  }

  const results: InsertMarketSnapshot[] = [];
  const now = new Date();

  for (const asset of MONITORED_ASSETS) {
    const data = await fetchAssetData(asset.symbol, asset.region);
    if (!data) continue;

    const { netFlow, netFlowPct, price, volume } = calculateNetFlow(
      data,
      asset.assetType,
      asset.nominalVolume
    );
    const currency = data.meta.currency ?? asset.currency;
    const exchangeRate = EXCHANGE_RATES[currency] ?? 1.0;
    // 换算为 USD
    const netFlowUSD = netFlow * exchangeRate;

    const snapshot: InsertMarketSnapshot = {
      symbol: asset.symbol,
      name: asset.name,
      sector: asset.sector,
      price: price.toFixed(6),
      volume,
      netFlow: netFlowUSD.toFixed(2),
      netFlowPct: netFlowPct.toFixed(4),
      currency,
      exchangeRate: exchangeRate.toFixed(6),
      dataSource: "yahoo",
      capturedAt: now,
    };

    try {
      await db.insert(marketSnapshots).values(snapshot);
      results.push(snapshot);

      // 更新历史聚合表
      await upsertFlowHistory(db, asset.symbol, asset.sector, now, netFlowUSD, netFlowPct);

      // 检查是否触发预警
      await checkAndAlert(db, asset.symbol, asset.sector, netFlowUSD, netFlowPct);
    } catch (err) {
      console.error(`[Collector] Failed to save ${asset.symbol}:`, err);
    }
  }

  console.log(`[Collector] Collected ${results.length}/${MONITORED_ASSETS.length} assets at ${now.toISOString()}`);
  return results;
}

/**
 * 更新历史聚合数据（每日只保留最新一条，覆盖更新）
 */
async function upsertFlowHistory(
  db: Awaited<ReturnType<typeof getDb>>,
  symbol: string,
  sector: InsertMarketSnapshot["sector"],
  date: Date,
  netFlowUSD: number,
  netFlowPct: number
) {
  if (!db) return;
  const dateStr = date.toISOString().split("T")[0]!;

  try {
    const existing = await db
      .select()
      .from(flowHistory)
      .where(and(eq(flowHistory.symbol, symbol), eq(flowHistory.date, dateStr)))
      .limit(1);

    if (existing.length > 0) {
      const prev = existing[0]!;
      // 用最新值覆盖（不累加，避免多次采集叠加失真）
      await db
        .update(flowHistory)
        .set({
          netFlowTotal: netFlowUSD.toFixed(2),
          netFlowPctAvg: netFlowPct.toFixed(4),
          dataPoints: prev.dataPoints + 1,
        })
        .where(eq(flowHistory.id, prev.id));
    } else {
      await db.insert(flowHistory).values({
        symbol,
        sector,
        date: dateStr,
        netFlowTotal: netFlowUSD.toFixed(2),
        netFlowPctAvg: netFlowPct.toFixed(4),
        dataPoints: 1,
      });
    }
  } catch (err) {
    console.error(`[Collector] Failed to upsert flow history for ${symbol}:`, err);
  }
}

/**
 * 检查异常大额资金流向并发送预警
 */
async function checkAndAlert(
  db: Awaited<ReturnType<typeof getDb>>,
  symbol: string,
  sector: InsertMarketSnapshot["sector"],
  netFlowUSD: number,
  netFlowPct: number
) {
  if (!db) return;
  const absPct = Math.abs(netFlowPct);
  if (absPct < ALERT_THRESHOLD_PCT) return;

  const alertType = netFlowUSD > 0 ? "large_inflow" : "large_outflow";

  try {
    await db.insert(alertLogs).values({
      symbol,
      sector,
      alertType,
      netFlow: netFlowUSD.toFixed(2),
      netFlowPct: netFlowPct.toFixed(4),
      threshold: ALERT_THRESHOLD_PCT.toFixed(4),
      notified: 0,
    });

    const direction = alertType === "large_inflow" ? "大额净流入" : "大额净流出";
    const emoji = alertType === "large_inflow" ? "🟢" : "🔴";
    const absFlow = Math.abs(netFlowUSD);
    const flowStr = absFlow >= 1e9
      ? `${(absFlow / 1e9).toFixed(2)}B`
      : absFlow >= 1e6
      ? `${(absFlow / 1e6).toFixed(2)}M`
      : `${absFlow.toFixed(0)}`;

    await notifyOwner({
      title: `${emoji} 全球流动性预警：${symbol} ${direction}`,
      content: `资产 ${symbol}（${sector}板块）检测到异常资金流动。\n净流向变化：${netFlowPct.toFixed(2)}%\n净流向金额（USD）：${flowStr}\n触发阈值：±${ALERT_THRESHOLD_PCT}%\n时间：${new Date().toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}`,
    });

    await db
      .update(alertLogs)
      .set({ notified: 1 })
      .where(and(eq(alertLogs.symbol, symbol), eq(alertLogs.notified, 0)));
  } catch (err) {
    console.error(`[Collector] Failed to create alert for ${symbol}:`, err);
  }
}

/**
 * 获取最新的各资产快照（每个 symbol 取最新一条）
 */
export async function getLatestSnapshots() {
  const db = await getDb();
  if (!db) return [];

  const rows = await db
    .select()
    .from(marketSnapshots)
    .orderBy(desc(marketSnapshots.capturedAt))
    .limit(500);

  // 去重：每个 symbol 只保留最新一条
  const seen = new Set<string>();
  return rows.filter((row) => {
    if (seen.has(row.symbol)) return false;
    seen.add(row.symbol);
    return true;
  });
}

/**
 * 获取历史流向数据
 */
export async function getFlowHistoryData(days: number = 30) {
  const db = await getDb();
  if (!db) return [];

  return await db
    .select()
    .from(flowHistory)
    .orderBy(flowHistory.symbol, flowHistory.date);
}

/**
 * 获取最近的预警记录
 */
export async function getRecentAlerts(limit: number = 20) {
  const db = await getDb();
  if (!db) return [];

  return await db
    .select()
    .from(alertLogs)
    .orderBy(desc(alertLogs.createdAt))
    .limit(limit);
}
