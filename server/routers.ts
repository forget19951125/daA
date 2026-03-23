import { TRPCError } from "@trpc/server";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { getPythonBin } from "./_core/env";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { invokeLLM } from "./_core/llm";
import { notifyOwner } from "./_core/notification";
import {
  addToWatchlist,
  createScanJob,
  getAvailableDates,
  getDb,
  getIndustrySummary,
  getLlmReport,
  getLatestScanJob,
  getScanJobById,
  getSignalSummary,
  getSignals,
  getWatchlist,
  removeFromWatchlist,
  saveLlmReport,
} from "./db";
import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";
import { getIntradayList, fetchStockDetail } from "./intraday";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ─── Helper: 获取扫描日期（北京时间 15:10 前用前一交易日，15:10 后用今天）────────────────
function getScanDate(): string {
  const now = new Date();
  // 转为北京时间 (UTC+8)
  const bjTime = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const hours = bjTime.getUTCHours();
  const minutes = bjTime.getUTCMinutes();
  // 15:10 后数据可用（A股 15:00 收盘，约 10 分钟后数据全量更新）
  const isAfterClose = hours > 15 || (hours === 15 && minutes >= 10);

  if (isAfterClose) {
    // 收盘后：使用今天
    const y = bjTime.getUTCFullYear();
    const m = String(bjTime.getUTCMonth() + 1).padStart(2, "0");
    const d = String(bjTime.getUTCDate()).padStart(2, "0");
    return `${y}${m}${d}`;
  } else {
    // 收盘前：使用前一个交易日（跳过周末）
    const prev = new Date(bjTime);
    prev.setUTCDate(prev.getUTCDate() - 1);
    // 跳过周末：周日(0)→周五, 周六(6)→周五
    const dow = prev.getUTCDay();
    if (dow === 0) prev.setUTCDate(prev.getUTCDate() - 2); // 周日退2天到周五
    if (dow === 6) prev.setUTCDate(prev.getUTCDate() - 1); // 周六退1天到周五
    const y = prev.getUTCFullYear();
    const m = String(prev.getUTCMonth() + 1).padStart(2, "0");
    const d = String(prev.getUTCDate()).padStart(2, "0");
    return `${y}${m}${d}`;
  }
}

// ─── Helper: spawn Python scanner ────────────────────────────────────────────
async function spawnScanner(jobId: number, scanDate: string): Promise<number | undefined> {
  // 生产环境打包后 __dirname 为 dist/，scanner 在 server/scanner/，用 cwd 定位
  const scannerPath = path.join(process.cwd(), "server", "scanner", "scanner.py");
  const dbUrl = process.env.DATABASE_URL || "";

  const pythonBin = getPythonBin();

  // 清除 PYTHONHOME 和 PYTHONPATH，防止 tsx 进程的 uv/pyenv 环境污染
  const cleanEnv: Record<string, string | undefined> = { ...process.env, DATABASE_URL: dbUrl };
  delete cleanEnv.PYTHONHOME;
  delete cleanEnv.PYTHONPATH;

  const child = spawn(pythonBin, [scannerPath, "--job-id", String(jobId), "--scan-date", scanDate, "--workers", "1"], {
    env: cleanEnv,
    detached: false,
    stdio: ["ignore", "pipe", "pipe"],
  });

  // 必须监听 error 事件，否则 spawn 失败（如 ENOENT）会导致 Node 进程崩溃
  child.on("error", async (err) => {
    console.error(`[Scanner] Failed to spawn: ${err.message}`);
    try {
      const db = await getDb();
      if (db) {
        const errMsg = `Spawn failed: ${err.message} (check PYTHON_PATH env)`;
        await db.execute(
          sql`UPDATE scan_jobs SET status='failed', errorMsg=${errMsg}, completedAt=NOW() WHERE id=${jobId} AND status IN ('pending','running')`
        );
      }
    } catch (e) {
      console.error("[Scanner] Failed to update job status:", e);
    }
  });

  // 收集 stderr 用于错误诊断
  let stderr = "";
  child.stderr?.on("data", (d: Buffer) => { stderr += d.toString().slice(0, 1000); });
  child.stdout?.on("data", (d: Buffer) => { console.log(`[Scanner stdout] ${d.toString().trim()}`); });

  // 监听进程退出：若以非 0 退出，标记任务为 failed
  child.on("close", async (code: number | null) => {
    if (code !== 0 && code !== null) {
      console.error(`[Scanner] Process exited with code ${code}. stderr: ${stderr}`);
      try {
        const db = await getDb();
        if (db) {
          const errMsg = `Process exited with code ${code}: ${stderr.slice(0, 500)}`;
          await db.execute(
            sql`UPDATE scan_jobs SET status='failed', errorMsg=${errMsg}, completedAt=NOW() WHERE id=${jobId} AND status IN ('pending','running')`
          );
        }
      } catch (e) {
        console.error("[Scanner] Failed to update job status:", e);
      }
    }
  });

  child.unref();
  return child.pid;
}

// ─── Signal type label helper ─────────────────────────────────────────────────
function signalTypeLabel(type: string) {
  const map: Record<string, string> = {
    bull: "超级趋势多头 (Bull)",
    bear: "超级趋势空头 (Bear)",
    dmi_bull: "DMI 多头",
    dmi_bear: "DMI 空头",
    zjxc_long: "多信号 (ZJXC)",
    zjxc_short: "空信号 (ZJXC)",
    qsdd: "趋势起点",
    panzhong: "盘中信号",
  };
  return map[type] ?? type;
}

// ─── Router ───────────────────────────────────────────────────────────────────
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

  // ─── Signals ─────────────────────────────────────────────────────────────
  signals: router({
    list: publicProcedure
      .input(
        z.object({
          signalDate: z.string().optional(),
          signalType: z.string().optional(),
          search: z.string().optional(),
          industry: z.string().optional(),
          page: z.number().min(1).default(1),
          pageSize: z.number().min(1).max(200).default(50),
          sortBy: z.string().optional(),
          sortDir: z.enum(["asc", "desc"]).optional(),
        })
      )
      .query(async ({ input }) => {
        return getSignals(input);
      }),

    summary: publicProcedure
      .input(z.object({ signalDate: z.string() }))
      .query(async ({ input }) => {
        return getSignalSummary(input.signalDate);
      }),

    availableDates: publicProcedure.query(async () => {
      return getAvailableDates();
    }),

    industrySummary: publicProcedure
      .input(z.object({ signalDate: z.string() }))
      .query(async ({ input }) => {
        return getIndustrySummary(input.signalDate);
      }),
  }),

  // ─── Scan Jobs ────────────────────────────────────────────────────────────
  scan: router({
    trigger: publicProcedure
      .input(z.object({ scanDate: z.string().optional() }))
      .mutation(async ({ input }) => {
        // 获取扫描日期：如果手动指定则使用指定日期，否则根据当前北京时间自动判断
        // 北京时间 15:10 前→前一交易日，15:10 后→今天
        const scanDate = input.scanDate ?? getScanDate();

        // 检查是否已有运行中或等待中的任务
        // - pending 超过 15 分钟视为卡住（进程启动失败），允许重新触发
        // - running 超过 3 小时视为卡住（进程异常），允许重新触发
        const latest = await getLatestScanJob();
        if (latest && (latest.status === "running" || latest.status === "pending")) {
          const ageMs = Date.now() - new Date(latest.createdAt).getTime();
          const PENDING_STUCK_MS = 15 * 60 * 1000;    // 15 分钟
          const RUNNING_STUCK_MS = 3 * 60 * 60 * 1000; // 3 小时
          const isStuck =
            (latest.status === "pending" && ageMs > PENDING_STUCK_MS) ||
            (latest.status === "running" && ageMs > RUNNING_STUCK_MS);
          if (isStuck) {
            // 卡住的任务，标记为 failed 并允许重新触发
            console.warn(`[Scan] Job ${latest.id} stuck in ${latest.status} for ${Math.round(ageMs / 60000)}min, resetting...`);
            const db = await getDb();
            if (db) {
              await db.execute(
                sql`UPDATE scan_jobs SET status='failed', errorMsg=${`Task stuck in ${latest.status} state for ${Math.round(ageMs / 60000)}min, auto-reset`}, completedAt=NOW() WHERE id=${latest.id}`
              );
            }
          } else {
            return { jobId: latest.id, status: "already_running", scanDate: latest.scanDate };
          }
        }

        const jobId = await createScanJob(scanDate);
        const pid = await spawnScanner(jobId, scanDate);
        console.log(`[Scan] Started job ${jobId} for ${scanDate}, PID: ${pid}`);

        return { jobId, status: "started", scanDate };
      }),

    // 重置卡住的扫描任务（管理员用）
    reset: publicProcedure.mutation(async () => {
      const db = await getDb();
      if (db) {
        await db.execute(
          sql`UPDATE scan_jobs SET status='failed', errorMsg='Manually reset by user', completedAt=NOW() WHERE status IN ('pending','running')`
        );
      }
      return { success: true };
    }),

    status: publicProcedure
      .input(z.object({ jobId: z.number().int().positive().optional() }))
      .query(async ({ input }) => {
        const job = input.jobId && input.jobId > 0
          ? await getScanJobById(input.jobId)
          : await getLatestScanJob();

        // 自动检测超时任务：
        // - pending 超过 15 分钟未启动 → 失败
        // - running 超过 3 小时未完成 → 失败
        if (job && (job.status === "pending" || job.status === "running")) {
          const ageMs = Date.now() - new Date(job.createdAt).getTime();
          const PENDING_TIMEOUT = 15 * 60 * 1000;   // 15 分钟
          const RUNNING_TIMEOUT = 3 * 60 * 60 * 1000; // 3 小时
          const isStuck =
            (job.status === "pending" && ageMs > PENDING_TIMEOUT) ||
            (job.status === "running" && ageMs > RUNNING_TIMEOUT);

          if (isStuck) {
            const db = await getDb();
            if (db) {
              await db.execute(
                sql`UPDATE scan_jobs SET status='failed', errorMsg='Auto-timeout: process did not complete in time', completedAt=NOW() WHERE id=${job.id} AND status IN ('pending','running')`
              );
              console.warn(`[Scan] Job ${job.id} auto-timed-out (${job.status} for ${Math.round(ageMs / 60000)}min)`);
            }
            return { ...job, status: "failed" as const, errorMsg: "Auto-timeout: process did not complete in time" };
          }
        }

        return job;
      }),
  }),

  // ─── Watchlist ────────────────────────────────────────────────────────────
  watchlist: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      return getWatchlist(ctx.user.id);
    }),

    add: protectedProcedure
      .input(z.object({ stockCode: z.string(), stockName: z.string() }))
      .mutation(async ({ ctx, input }) => {
        await addToWatchlist(ctx.user.id, input.stockCode, input.stockName);
        return { success: true };
      }),

    remove: protectedProcedure
      .input(z.object({ stockCode: z.string() }))
      .mutation(async ({ ctx, input }) => {
        await removeFromWatchlist(ctx.user.id, input.stockCode);
        return { success: true };
      }),
  }),

  // ─── LLM Analysis ────────────────────────────────────────────────────────
  analysis: router({
    // 获取缓存的分析报告（不触发新生成）
    getCached: publicProcedure
      .input(
        z.object({
          stockCode: z.string(),
          signalDate: z.string(),
          signalType: z.string(),
        })
      )
      .query(async ({ input }) => {
        const cached = await getLlmReport(input.stockCode, input.signalDate, input.signalType);
        if (!cached) return null;
        return { report: cached.reportContent, createdAt: cached.createdAt };
      }),

    generate: publicProcedure
      .input(
        z.object({
          stockCode: z.string(),
          stockName: z.string(),
          signalType: z.string(),
          signalDate: z.string(),
          closePrice: z.number().nullable().optional(),
          changePercent: z.number().nullable().optional(),
          volume: z.number().nullable().optional(),
          atrValue: z.number().nullable().optional(),
          stBand: z.number().nullable().optional(),
          diPlus: z.number().nullable().optional(),
          diMinus: z.number().nullable().optional(),
          adxValue: z.number().nullable().optional(),
          market: z.string().nullable().optional(),
          industry: z.string().nullable().optional(),
          totalMarketCap: z.number().nullable().optional(),
          circMarketCap: z.number().nullable().optional(),
          forceRefresh: z.boolean().optional(),
        })
      )
      .mutation(async ({ input }) => {
        // 先查缓存（除非强制刷新）
        if (!input.forceRefresh) {
          const cached = await getLlmReport(input.stockCode, input.signalDate, input.signalType);
          if (cached) return { report: cached.reportContent, cached: true };
        }

        const signalLabel = signalTypeLabel(input.signalType);
        const marketLabel = input.market === "SH" ? "上海证券交易所" : input.market === "SZ" ? "深圳证券交易所" : "A股";
        const industryText = input.industry ? `\n- 所属行业：${input.industry}` : "";

        // 市值格式化
        const fmtMv = (v: number | null | undefined) => {
          if (!v || v === 0) return "未知";
          if (v >= 1e12) return `${(v / 1e12).toFixed(1)}万亿`;
          if (v >= 1e8) return `${(v / 1e8).toFixed(1)}亿`;
          return `${(v / 1e4).toFixed(0)}万`;
        };
        const totalMvText = input.totalMarketCap ? `\n- 总市值：${fmtMv(input.totalMarketCap)}` : "";
        const circMvText = input.circMarketCap ? `\n- 流通市值：${fmtMv(input.circMarketCap)}` : "";

        const signalDateFmt = `${input.signalDate.slice(0,4)}-${input.signalDate.slice(4,6)}-${input.signalDate.slice(6,8)}`;
        const prompt = `你是一位专业的A股市场研究员和基本面分析师。以下股票已由技术指标筛选出来，请完全基于基本面、消息面、政策面、情绪面、机构持仓进行深度分析。

**股票基本信息：**
- 代码/名称：${input.stockCode} ${input.stockName}（${marketLabel}${input.industry ? ` · ${input.industry}` : ""}）
- 市值规模：总市值 ${fmtMv(input.totalMarketCap ?? null)}，流通市值 ${fmtMv(input.circMarketCap ?? null)}
- 信号日期：${signalDateFmt}（${signalLabel}）
- 信号日收盘价：${input.closePrice ?? "N/A"} 元，当日涨跌：${input.changePercent != null ? (Number(input.changePercent) > 0 ? "+" : "") + Number(input.changePercent).toFixed(2) + "%" : "N/A"}

---

**请按以下结构输出分析报告（Markdown 格式，简洁专业，每项不超过200字）：**

## 一、公司基本面

简要介绍公司主营业务、核心产品/服务、在行业内的市场地位和竞争优势。结合市值规模分析是大盘、中盘还是小盘股。

## 二、政策面分析

分析该公司所在行业是否与当前国家政策方向吸合（如新质生产力、东数字经济、大规模设备更新、人工智能、新能源、军工等）。列举具体政策文件或专项规划名称（如有）。评估政策对该股的利好程度：强利好 / 中性 / 弱利好。

## 三、消息面 & 关联企业利好

分析以下两点：
1. **近期重要公告**：该公司近期（${signalDateFmt}前后）是否有重大公告（业绩预告、重大合同、股权激励、回购、并购重组等）。
2. **关联企业利好**：上下游企业、客户、供应商中是否有英伟达、华为、特斯拉、苹果、微软、大众、比亚迪、阿里巴巴、腾讯等巨头企业，如有请注明具体合作领域和形式。

## 四、市场情绪面分析

分析以下两点：
1. **行业热度**：该行业近期在市场中的热度和资金关注度如何？是否处于轮动初期、热度顶峰还是冷却期？
2. **股价表现与市场预期**：该股近期走势与同行业对标相比如何？市场对其最新业绩或转型的预期是否已充分反映？

## 五、机构持仓分析

分析以下两点：
1. **机构持仓类型**：该股票历史上是否有社保基金、明星公幕基金经理（如张坤、董承非、谢治、葡萄城等）、QFII或北向资金持仓。如有，说明这些机构持仓的意义。
2. **机构成本与布局判断**：结合市值规模和行业地位，判断当前价位是否具备机构建仓或加仓的吸引力（即机构成本区间判断）。

## 六、综合评估与风险提示

给出综合评估：
- **基本面评级**：优秀 / 良好 / 一般 / 较差（一句话说明理由）
- **当前时点可关注理由**：结合政策、消息、情绪、机构布局等四个维度给出一句话总结
- **主要风险点**：列举2-3条最关键的风险（如行业竞争加剧、业绩不确定性、政策退潮风险等）

> ℹ️ 注：以上分析仅供参考，不构成投资建议。如无法确认某项具体信息，请标注“需进一步核实”。`;

        try {
          // 使用 DeepSeek API
          const deepseekApiKey = process.env.DEEPSEEK_API_KEY;
          if (!deepseekApiKey) throw new Error("DEEPSEEK_API_KEY not configured");

          const dsResponse = await fetch("https://api.deepseek.com/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${deepseekApiKey}`,
            },
            body: JSON.stringify({
              model: "deepseek-chat",
              messages: [
                {
                  role: "system",
                  content: "你是专业的A股市场分析师，擅长解读技术指标信号和基本面分析。请用中文回答，语言专业但通俗易懂。",
                },
                { role: "user", content: prompt },
              ],
              max_tokens: 2048,
              temperature: 0.7,
            }),
          });

          if (!dsResponse.ok) {
            const errText = await dsResponse.text();
            throw new Error(`DeepSeek API error: ${dsResponse.status} ${errText}`);
          }

          const dsData = (await dsResponse.json()) as any;
          const rawContent = dsData.choices?.[0]?.message?.content;
          const reportContent =
            typeof rawContent === "string" ? rawContent : "分析报告生成失败，请稍后重试。";

          // 缓存报告
          await saveLlmReport(input.stockCode, input.signalDate, input.signalType, reportContent);

          return { report: reportContent, cached: false };
        } catch (err) {
          console.error("[DeepSeek] Analysis failed:", err);
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: `AI 分析服务暂时不可用，请稍后重试：${err instanceof Error ? err.message : String(err)}`,
          });
        }
      }),
  }),

  // ─── Stock Pools ─────────────────────────────────────────────────────────
  stockPools: router({
    getAll: publicProcedure.query(async () => {
      try {
        const resp = await fetch("http://45.249.244.214:3001/api/external/stock-pools", {
          signal: AbortSignal.timeout(8000),
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const json = (await resp.json()) as {
          success: boolean;
          data: {
            pools: Array<{
              id: string;
              name: string;
              count: number;
              codes: string[];
            }>;
          };
        };
        if (!json.success || !json.data?.pools) throw new Error("Invalid response");
        // 将 "sh600000" / "sz000001" / "bj920121" 格式统一转为纯数字代码 "600000"
        const pools = json.data.pools.map((pool) => ({
          id: pool.id,
          name: pool.name,
          count: pool.count,
          // 去掉前缀，只保留纯数字部分（过滤掉港股 hk 开头）
          codes: pool.codes
            .filter((c) => c.startsWith("sh") || c.startsWith("sz") || c.startsWith("bj"))
            .map((c) => c.replace(/^(sh|sz|bj)/, "")),
        }));
        return { success: true, pools };
      } catch (err) {
        console.error("[StockPools] Failed to fetch:", err);
        return { success: false, pools: [] };
      }
    }),
  }),

  // ─── 盘中选股（通达信 tjg.blk 结果）────────────────────────────────
  intraday: router({
    getList: publicProcedure.query(async () => {
      return getIntradayList();
    }),
    getStockDetail: publicProcedure
      .input(z.object({ stockCode: z.string() }))
      .query(async ({ input }) => {
        return fetchStockDetail(input.stockCode);
      }),
  }),

  // ─── Notifications ────────────────────────────────────────────────────────
  notify: router({
    checkWatchlist: protectedProcedure
      .input(z.object({ signalDate: z.string() }))
      .mutation(async ({ ctx, input }) => {
        const myWatchlist = await getWatchlist(ctx.user.id);
        if (myWatchlist.length === 0) return { notified: 0 };

        const watchCodes = new Set(myWatchlist.map((w) => w.stockCode));
        const { data: signals } = await getSignals({
          signalDate: input.signalDate,
          pageSize: 200,
        });

        const hits = signals.filter((s) => watchCodes.has(s.stockCode));
        if (hits.length === 0) return { notified: 0 };

        const hitList = hits
          .map((s) => `${s.stockName}(${s.stockCode}) - ${signalTypeLabel(s.signalType)}`)
          .join("\n");

        await notifyOwner({
          title: `📊 自选股信号提醒 - ${input.signalDate}`,
          content: `您的自选股中有 ${hits.length} 只股票今日触发技术信号：\n\n${hitList}`,
        });

        return { notified: hits.length, hits };
      }),
  }),
});

export type AppRouter = typeof appRouter;
