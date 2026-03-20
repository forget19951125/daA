import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";
import { z } from "zod";
import {
  collectAllMarketData,
  getLatestSnapshots,
  getFlowHistoryData,
  getRecentAlerts,
  MONITORED_ASSETS,
} from "./marketCollector";
import { getDb } from "./db";
import { marketSnapshots, flowHistory } from "../drizzle/schema";
import { desc, eq, and, gte } from "drizzle-orm";

// 后台定时采集任务（每 60 秒执行一次）
let collectorInterval: ReturnType<typeof setInterval> | null = null;
let isCollecting = false;

function startCollector() {
  if (collectorInterval) return;
  console.log("[Collector] Starting background data collection...");

  // 立即执行一次
  runCollection();

  // 每 5 分钟采集一次（避免 API 频率限制）
  collectorInterval = setInterval(runCollection, 5 * 60 * 1000);
}

async function runCollection() {
  if (isCollecting) return;
  isCollecting = true;
  try {
    await collectAllMarketData();
  } catch (err) {
    console.error("[Collector] Collection error:", err);
  } finally {
    isCollecting = false;
  }
}

// 启动采集器
startCollector();

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),

  market: router({
    /**
     * 获取所有资产的最新净流向快照
     */
    latestSnapshots: publicProcedure.query(async () => {
      const snapshots = await getLatestSnapshots();
      return snapshots.map((s) => ({
        id: s.id,
        symbol: s.symbol,
        name: s.name,
        sector: s.sector,
        price: parseFloat(s.price),
        volume: s.volume,
        netFlow: parseFloat(s.netFlow),
        netFlowPct: parseFloat(s.netFlowPct),
        currency: s.currency,
        capturedAt: s.capturedAt,
      }));
    }),

    /**
     * 获取板块聚合数据（各板块净流向汇总）
     */
    sectorSummary: publicProcedure.query(async () => {
      const snapshots = await getLatestSnapshots();

      const sectorMap: Record<
        string,
        { totalNetFlow: number; totalVolume: number; assets: number; avgNetFlowPct: number }
      > = {};

      for (const s of snapshots) {
        const sector = s.sector;
        if (!sectorMap[sector]) {
          sectorMap[sector] = { totalNetFlow: 0, totalVolume: 0, assets: 0, avgNetFlowPct: 0 };
        }
        sectorMap[sector]!.totalNetFlow += parseFloat(s.netFlow);
        sectorMap[sector]!.totalVolume += s.volume;
        sectorMap[sector]!.assets += 1;
        sectorMap[sector]!.avgNetFlowPct += parseFloat(s.netFlowPct);
      }

      return Object.entries(sectorMap).map(([sector, data]) => ({
        sector,
        totalNetFlow: data.totalNetFlow,
        totalVolume: data.totalVolume,
        assets: data.assets,
        avgNetFlowPct: data.assets > 0 ? data.avgNetFlowPct / data.assets : 0,
      }));
    }),

    /**
     * 获取历史资金流向数据（用于趋势图）
     */
    flowHistory: publicProcedure
      .input(
        z.object({
          symbol: z.string().optional(),
          days: z.number().min(1).max(90).default(30),
        })
      )
      .query(async ({ input }) => {
        const db = await getDb();
        if (!db) return [];

        const startDate = new Date(Date.now() - input.days * 24 * 60 * 60 * 1000);
        const startDateStr = startDate.toISOString().split("T")[0]!;

        let query = db
          .select()
          .from(flowHistory)
          .where(gte(flowHistory.date, startDateStr))
          .orderBy(flowHistory.symbol, flowHistory.date)
          .$dynamic();

        if (input.symbol) {
          query = query.where(
            and(gte(flowHistory.date, startDateStr), eq(flowHistory.symbol, input.symbol))
          );
        }

        const rows = await query;
        return rows.map((r) => ({
          id: r.id,
          symbol: r.symbol,
          sector: r.sector,
          date: r.date,
          netFlowTotal: parseFloat(r.netFlowTotal),
          netFlowPctAvg: parseFloat(r.netFlowPctAvg),
          dataPoints: r.dataPoints,
        }));
      }),

    /**
     * 获取板块历史聚合流向（用于热力图时间序列）
     */
    sectorFlowHistory: publicProcedure
      .input(z.object({ days: z.number().min(1).max(90).default(14) }))
      .query(async ({ input }) => {
        const db = await getDb();
        if (!db) return [];

        const startDate = new Date(Date.now() - input.days * 24 * 60 * 60 * 1000);
        const startDateStr = startDate.toISOString().split("T")[0]!;

        const rows = await db
          .select()
          .from(flowHistory)
          .where(gte(flowHistory.date, startDateStr))
          .orderBy(flowHistory.sector, flowHistory.date);

        // 按板块和日期聚合
        const sectorDateMap: Record<string, Record<string, number>> = {};
        for (const r of rows) {
          if (!sectorDateMap[r.sector]) sectorDateMap[r.sector] = {};
          sectorDateMap[r.sector]![r.date] =
            (sectorDateMap[r.sector]![r.date] ?? 0) + parseFloat(r.netFlowTotal);
        }

        return Object.entries(sectorDateMap).map(([sector, dateFlows]) => ({
          sector,
          data: Object.entries(dateFlows)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([date, netFlow]) => ({ date, netFlow })),
        }));
      }),

    /**
     * 获取最近的预警记录
     */
    recentAlerts: publicProcedure
      .input(z.object({ limit: z.number().min(1).max(50).default(20) }))
      .query(async ({ input }) => {
        const alerts = await getRecentAlerts(input.limit);
        return alerts.map((a) => ({
          id: a.id,
          symbol: a.symbol,
          sector: a.sector,
          alertType: a.alertType,
          netFlow: parseFloat(a.netFlow),
          netFlowPct: parseFloat(a.netFlowPct),
          createdAt: a.createdAt,
        }));
      }),

    /**
     * 手动触发一次数据采集（用于测试）
     */
    triggerCollection: publicProcedure.mutation(async () => {
      runCollection();
      return { triggered: true, message: "数据采集已触发，请稍后刷新" };
    }),

    /**
     * 获取监控的资产列表
     */
    assetList: publicProcedure.query(() => MONITORED_ASSETS),

    /**
     * 获取单个资产的详细历史快照（用于详情图表）
     */
    assetSnapshots: publicProcedure
      .input(z.object({ symbol: z.string(), limit: z.number().min(1).max(100).default(48) }))
      .query(async ({ input }) => {
        const db = await getDb();
        if (!db) return [];

        const rows = await db
          .select()
          .from(marketSnapshots)
          .where(eq(marketSnapshots.symbol, input.symbol))
          .orderBy(desc(marketSnapshots.capturedAt))
          .limit(input.limit);

        return rows
          .reverse()
          .map((r) => ({
            price: parseFloat(r.price),
            netFlow: parseFloat(r.netFlow),
            netFlowPct: parseFloat(r.netFlowPct),
            capturedAt: r.capturedAt,
          }));
      }),
  }),
});

export type AppRouter = typeof appRouter;
