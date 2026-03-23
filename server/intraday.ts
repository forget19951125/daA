import { readFile, stat } from "fs/promises";
import path from "path";
import { spawn } from "child_process";
import { getDb } from "./db";
import { getPythonBin } from "./_core/env";
import { stockSignals } from "../drizzle/schema";
import { desc, inArray } from "drizzle-orm";
import type { StockSignal } from "../drizzle/schema";

const TDX_CODES_PATH = path.join(process.cwd(), "scripts", "tdx_selected_codes.txt");

/** 解析 tdx_selected_codes.txt，返回股票代码数组 */
export async function parseTdxCodesFile(filePath: string = TDX_CODES_PATH): Promise<string[]> {
  try {
    const content = await readFile(filePath, "utf-8");
    const firstLine = content.split("\n")[0]?.trim();
    if (!firstLine || !firstLine.startsWith("[")) return [];

    // 将 Python repr 格式 ['600001','000625'] 转为 JSON 格式解析
    const jsonStr = firstLine.replace(/'/g, '"');
    const arr = JSON.parse(jsonStr) as string[];
    return Array.isArray(arr) ? arr.filter((c) => typeof c === "string" && /^\d{6}$/.test(c)) : [];
  } catch {
    return [];
  }
}

/** 从 stock_signals 获取最新记录的完整数据，用于构建 AnalysisPanel 所需的 StockSignal */
export async function getLatestSignalsForCodes(codes: string[]): Promise<Map<string, StockSignal>> {
  const db = await getDb();
  if (!db || codes.length === 0) return new Map();

  // 每个 code 取 signalDate 最大的一条
  const result = await db
    .select()
    .from(stockSignals)
    .where(inArray(stockSignals.stockCode, codes))
    .orderBy(desc(stockSignals.signalDate));

  const map = new Map<string, StockSignal>();
  for (const row of result) {
    if (!map.has(row.stockCode)) {
      map.set(row.stockCode, row);
    }
  }
  return map;
}

/** 构建盘中选股列表项：代码 + 名称 + 完整 Signal（用于 AnalysisPanel） */
export interface IntradayItem {
  stockCode: string;
  stockName: string;
  /** 用于 AnalysisPanel 的完整数据，若 DB 无记录则构建最小对象 */
  signal: StockSignal;
}

export async function getIntradayList(): Promise<{
  items: IntradayItem[];
  updatedAt: string | null;
}> {
  const codes = await parseTdxCodesFile();
  if (codes.length === 0) {
    const statRes = await stat(TDX_CODES_PATH).catch(() => null);
    return {
      items: [],
      updatedAt: statRes?.mtime ? statRes.mtime.toISOString() : null,
    };
  }

  const signalMap = await getLatestSignalsForCodes(codes);
  const now = new Date();
  const bjMs = now.getTime() + 8 * 60 * 60 * 1000;
  const bj = new Date(bjMs);
  const today =
    `${bj.getUTCFullYear()}${String(bj.getUTCMonth() + 1).padStart(2, "0")}${String(bj.getUTCDate()).padStart(2, "0")}`;

  const items: IntradayItem[] = codes.map((code) => {
    const dbRow = signalMap.get(code);
    if (dbRow) {
      return {
        stockCode: code,
        stockName: dbRow.stockName,
        signal: { ...dbRow, signalType: "panzhong" as const, signalDate: today },
      };
    }
    return {
      stockCode: code,
      stockName: code,
      signal: {
        id: 0,
        stockCode: code,
        stockName: code,
        signalType: "panzhong",
        signalDate: today,
        closePrice: null,
        changePercent: null,
        volume: null,
        amount: null,
        atrValue: null,
        stBand: null,
        diPlus: null,
        diMinus: null,
        adxValue: null,
        market: code.startsWith("6") ? "SH" : "SZ",
        industry: null,
        totalMarketCap: null,
        circMarketCap: null,
        institutionFlags: null,
        holdersStr: null,
        aiScore: null,
        createdAt: new Date(),
      } as StockSignal,
    };
  });

  const statRes = await stat(TDX_CODES_PATH).catch(() => null);
  return {
    items,
    updatedAt: statRes?.mtime ? statRes.mtime.toISOString() : null,
  };
}

/** 获取股票详情：名称、股东信息、机构标记（用于盘中选股弹窗补充） */
export async function fetchStockDetail(
  code: string
): Promise<{ name?: string; holdersStr?: string; institutionFlags?: Record<string, boolean> } | null> {
  const scriptPath = path.join(process.cwd(), "scripts", "fetch_stock_detail.py");
  const pythonBin = getPythonBin();
  const cleanCode = String(code).replace(/\D/g, "").padStart(6, "0");
  if (cleanCode.length !== 6) return null;

  return new Promise((resolve) => {
    const child = spawn(pythonBin, [scriptPath, cleanCode], {
      env: {
        ...process.env,
        PYTHONPATH: "",
        PYTHONIOENCODING: "utf-8", // 强制 Python stdout 使用 UTF-8，避免 Windows 下乱码
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.stderr?.on("data", (d: Buffer) => (stderr += d.toString()));
    child.on("close", (code) => {
      if (code !== 0) {
        console.warn("[Intraday] fetch_stock_detail.py failed:", stderr.slice(0, 200));
        resolve(null);
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as Record<string, { name?: string; holdersStr?: string; institutionFlags?: Record<string, boolean> }>;
        const data = parsed[cleanCode];
        resolve(data ?? null);
      } catch {
        resolve(null);
      }
    });
    child.on("error", () => resolve(null));
  });
}
