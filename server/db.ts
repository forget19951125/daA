import { and, desc, eq, gte, like, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { InsertUser, llmReports, scanJobs, stockSignals, users, watchlist } from "../drizzle/schema";
import { ENV } from "./_core/env";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) return;

  try {
    const values: InsertUser = { openId: user.openId };
    const updateSet: Record<string, unknown> = {};
    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];
    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };
    textFields.forEach(assignNullable);
    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = "admin";
      updateSet.role = "admin";
    }
    if (!values.lastSignedIn) values.lastSignedIn = new Date();
    if (Object.keys(updateSet).length === 0) updateSet.lastSignedIn = new Date();
    await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

// ─── Stock Signals ────────────────────────────────────────────────────────────

export async function getSignals(params: {
  signalDate?: string;
  signalType?: string;
  search?: string;
  industry?: string;
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortDir?: "asc" | "desc";
}) {
  const db = await getDb();
  if (!db) return { data: [], total: 0 };

  const {
    signalDate,
    signalType,
    search,
    industry,
    page = 1,
    pageSize = 50,
    sortBy = "changePercent",
    sortDir = "desc",
  } = params;

  const conditions = [];
  if (signalDate) conditions.push(eq(stockSignals.signalDate, signalDate));
  if (signalType && signalType !== "all") {
    conditions.push(eq(stockSignals.signalType, signalType as any));
  }
  if (industry) {
    conditions.push(eq(stockSignals.industry, industry));
  }
  if (search) {
    conditions.push(
      or(
        like(stockSignals.stockCode, `%${search}%`),
        like(stockSignals.stockName, `%${search}%`)
      )
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const sortMap: Record<string, any> = {
    changePercent: stockSignals.changePercent,
    closePrice: stockSignals.closePrice,
    volume: stockSignals.volume,
    amount: stockSignals.amount,
    atrValue: stockSignals.atrValue,
    adxValue: stockSignals.adxValue,
    totalMarketCap: stockSignals.totalMarketCap,
    aiScore: stockSignals.aiScore,
    stockCode: stockSignals.stockCode,
    stockName: stockSignals.stockName,
  };
  const sortCol = sortMap[sortBy] ?? stockSignals.changePercent;
  const orderFn = sortDir === "asc" ? sortCol : desc(sortCol);

  const offset = (page - 1) * pageSize;

  const [data, countResult] = await Promise.all([
    db
      .select()
      .from(stockSignals)
      .where(whereClause)
      .orderBy(orderFn)
      .limit(pageSize)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)` })
      .from(stockSignals)
      .where(whereClause),
  ]);

  return { data, total: Number(countResult[0]?.count ?? 0) };
}

export async function getSignalSummary(signalDate: string) {
  const db = await getDb();
  if (!db) return { bull: 0, bear: 0, dmi_bull: 0, dmi_bear: 0, qsdd: 0, total: 0 };

  const result = await db
    .select({
      signalType: stockSignals.signalType,
      count: sql<number>`count(*)`,
    })
    .from(stockSignals)
    .where(eq(stockSignals.signalDate, signalDate))
    .groupBy(stockSignals.signalType);

  const summary = { bull: 0, bear: 0, dmi_bull: 0, dmi_bear: 0, qsdd: 0, total: 0 };
  for (const row of result) {
    summary[row.signalType as keyof typeof summary] = Number(row.count);
    summary.total += Number(row.count);
  }
  return summary;
}

export async function getAvailableDates() {
  const db = await getDb();
  if (!db) return [];
  const result = await db
    .selectDistinct({ signalDate: stockSignals.signalDate })
    .from(stockSignals)
    .orderBy(desc(stockSignals.signalDate))
    .limit(30);
  return result.map((r) => r.signalDate);
}

// ─── Scan Jobs ────────────────────────────────────────────────────────────────

export async function createScanJob(scanDate: string) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  const result = await db.insert(scanJobs).values({ scanDate, status: "pending" });
  // Drizzle MySQL 返回的是数组 [ResultSetHeader, null]，insertId 在 result[0].insertId
  const header = Array.isArray(result) ? (result as any)[0] : result;
  const insertId = Number(header?.insertId);
  if (!insertId || isNaN(insertId)) {
    throw new Error(`createScanJob: invalid insertId returned: ${JSON.stringify(header)}`);
  }
  return insertId;
}

export async function getLatestScanJob() {
  const db = await getDb();
  if (!db) return null;
  const result = await db
    .select()
    .from(scanJobs)
    .orderBy(desc(scanJobs.createdAt))
    .limit(1);
  return result[0] ?? null;
}

export async function getScanJobById(id: number) {
  const db = await getDb();
  if (!db) return null;
  const result = await db.select().from(scanJobs).where(eq(scanJobs.id, id)).limit(1);
  return result[0] ?? null;
}

// ─── Watchlist ────────────────────────────────────────────────────────────────

export async function getWatchlist(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(watchlist).where(eq(watchlist.userId, userId));
}

export async function addToWatchlist(userId: number, stockCode: string, stockName: string) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  await db
    .insert(watchlist)
    .values({ userId, stockCode, stockName })
    .onDuplicateKeyUpdate({ set: { stockName } });
}

export async function removeFromWatchlist(userId: number, stockCode: string) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  await db
    .delete(watchlist)
    .where(and(eq(watchlist.userId, userId), eq(watchlist.stockCode, stockCode)));
}

// ─── LLM Reports ─────────────────────────────────────────────────────────────

export async function getLlmReport(stockCode: string, signalDate: string, signalType: string) {
  const db = await getDb();
  if (!db) return null;
  const result = await db
    .select()
    .from(llmReports)
    .where(
      and(
        eq(llmReports.stockCode, stockCode),
        eq(llmReports.signalDate, signalDate),
        eq(llmReports.signalType, signalType)
      )
    )
    .limit(1);
  return result[0] ?? null;
}

export async function saveLlmReport(
  stockCode: string,
  signalDate: string,
  signalType: string,
  reportContent: string
) {
  const db = await getDb();
  if (!db) throw new Error("DB not available");
  await db
    .insert(llmReports)
    .values({ stockCode, signalDate, signalType, reportContent })
    .onDuplicateKeyUpdate({ set: { reportContent } });
}

// ─── Industry Summary ─────────────────────────────────────────────────────────

export async function getIndustrySummary(signalDate: string) {
  const db = await getDb();
  if (!db) return [];
  const result = await db
    .select({
      industry: stockSignals.industry,
      count: sql<number>`count(*)`,
      avgChange: sql<number>`avg(CAST(changePercent AS DECIMAL(10,3)))`,
    })
    .from(stockSignals)
    .where(and(eq(stockSignals.signalDate, signalDate), sql`industry IS NOT NULL AND industry != ''`))
    .groupBy(stockSignals.industry)
    .orderBy(desc(sql<number>`count(*)`));
  return result.map((r) => ({
    industry: r.industry ?? '未分类',
    count: Number(r.count),
    avgChange: Number(r.avgChange ?? 0),
  }));
}
