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
  const scanDate = process.argv[2] || getScanDate();
  if (!/^\d{8}$/.test(scanDate)) {
    console.error("Usage: pnpm run scan:local [YYYYMMDD]");
    process.exit(1);
  }

  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error("DATABASE_URL not set in .env");
    process.exit(1);
  }

  console.log(`[LocalScan] Creating job for ${scanDate}...`);
  const jobId = await createScanJob(scanDate);
  console.log(`[LocalScan] Job ${jobId} created, starting scanner...`);

  const projectRoot = path.resolve(__dirname, "..");
  const scannerPath = path.join(projectRoot, "server", "scanner", "scanner.py");
  const pythonBin = process.env.PYTHON_PATH || "python3";

  const cleanEnv = { ...process.env, DATABASE_URL: dbUrl };
  delete (cleanEnv as Record<string, unknown>).PYTHONHOME;
  delete (cleanEnv as Record<string, unknown>).PYTHONPATH;
  // 清除代理，避免直连东方财富时走代理导致失败
  delete (cleanEnv as Record<string, unknown>).HTTP_PROXY;
  delete (cleanEnv as Record<string, unknown>).HTTPS_PROXY;
  delete (cleanEnv as Record<string, unknown>).http_proxy;
  delete (cleanEnv as Record<string, unknown>).https_proxy;

  const child = spawn(
    pythonBin,
    [scannerPath, "--job-id", String(jobId), "--scan-date", scanDate, "--workers", "10"],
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
