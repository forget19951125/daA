#!/usr/bin/env npx tsx
/**
 * 本地运行扫描器（全本地部署时使用）
 * 使用 .env 中的 DATABASE_URL（本地 MySQL）
 *
 * 用法: pnpm run scan:local [scanDate]
 * 示例: pnpm run scan:local          # 自动判断今天/前一交易日
 *       pnpm run scan:local 20260316 # 指定日期
 */
import "dotenv/config";
import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";
import { getPythonBin } from "../server/_core/env";
import { createScanJob } from "../server/db";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function getScanDate(): string {
  const now = new Date();
  const bjTime = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const hours = bjTime.getUTCHours();
  const minutes = bjTime.getUTCMinutes();
  const isAfterClose = hours > 15 || (hours === 15 && minutes >= 10);
  if (isAfterClose) {
    const y = bjTime.getUTCFullYear();
    const m = String(bjTime.getUTCMonth() + 1).padStart(2, "0");
    const d = String(bjTime.getUTCDate()).padStart(2, "0");
    return `${y}${m}${d}`;
  }
  const prev = new Date(bjTime);
  prev.setUTCDate(prev.getUTCDate() - 1);
  const dow = prev.getUTCDay();
  if (dow === 0) prev.setUTCDate(prev.getUTCDate() - 2);
  if (dow === 6) prev.setUTCDate(prev.getUTCDate() - 1);
  const y = prev.getUTCFullYear();
  const m = String(prev.getUTCMonth() + 1).padStart(2, "0");
  const d = String(prev.getUTCDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

async function main() {
  const isTest = process.argv[2] === "--test";
  const scanDate = isTest ? (process.argv[3] || "20260320") : (process.argv[2] || getScanDate());
  if (!/^\d{8}$/.test(scanDate)) {
    console.error("Usage: pnpm run scan:local [YYYYMMDD]");
    console.error("       pnpm run scan:local --test [YYYYMMDD]  # 测试模式，仅 3 只股票定位卡点");
    process.exit(1);
  }

  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error("DATABASE_URL not set in .env");
    process.exit(1);
  }

  const projectRoot = path.resolve(__dirname, "..");
  const scannerPath = path.join(projectRoot, "server", "scanner", "scanner.py");
  const pythonBin = getPythonBin();

  const cleanEnv = { ...process.env, DATABASE_URL: dbUrl };
  delete (cleanEnv as Record<string, unknown>).PYTHONHOME;
  delete (cleanEnv as Record<string, unknown>).PYTHONPATH;
  delete (cleanEnv as Record<string, unknown>).HTTP_PROXY;
  delete (cleanEnv as Record<string, unknown>).HTTPS_PROXY;
  delete (cleanEnv as Record<string, unknown>).http_proxy;
  delete (cleanEnv as Record<string, unknown>).https_proxy;

  let jobId: number | undefined;
  if (!isTest) {
    console.log(`[LocalScan] Creating job for ${scanDate}...`);
    jobId = await createScanJob(scanDate);
    console.log(`[LocalScan] Job ${jobId} created, starting scanner...`);
  }

  const scannerArgs = isTest
    ? [scannerPath, "--test", "--scan-date", scanDate]
    : [scannerPath, "--job-id", String(jobId!), "--scan-date", scanDate, "--workers", "1"];

  if (isTest) {
    console.log(`[LocalScan] Test mode: 3 stocks, scan_date=${scanDate}`);
  }

  const child = spawn(
    pythonBin,
    scannerArgs,
    {
      cwd: projectRoot,
      env: cleanEnv,
      stdio: "inherit",
    }
  );

  child.on("exit", (code) => {
    process.exit(code ?? 0);
  });
}

main().catch((e) => {
  console.error("[LocalScan] Failed:", e);
  process.exit(1);
});
