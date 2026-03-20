/**
 * 定时任务调度器
 * 每个工作日 15:30 自动触发全市场扫描（A股 15:00 收盘，数据商通常 15:20-15:30 全量更新）
 * 15:10 曾导致 0318 等日期仅 1 个信号（K 线快照未就绪），故推迟至 15:30
 * 在 server/_core/index.ts 中初始化
 */
import { createScanJob, getLatestScanJob } from "./db";
import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * 获取扫描日期：北京时间 15:10 前返回前一交易日，15:10 后返回今天
 * 周末向前追溯到最近的周五
 */
function getScanDate(): string {
  const now = new Date();
  const bjTime = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const hours = bjTime.getUTCHours();
  const minutes = bjTime.getUTCMinutes();
  // 15:30 后数据可用（A股 15:00 收盘，东方财富/腾讯通常 15:20-15:30 全量更新）
  const isAfterClose = hours > 15 || (hours === 15 && minutes >= 30);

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
    const dow = prev.getUTCDay();
    if (dow === 0) prev.setUTCDate(prev.getUTCDate() - 2); // 周日退到2天到周五
    if (dow === 6) prev.setUTCDate(prev.getUTCDate() - 1); // 周六退到1天到周五
    const y = prev.getUTCFullYear();
    const m = String(prev.getUTCMonth() + 1).padStart(2, "0");
    const d = String(prev.getUTCDate()).padStart(2, "0");
    return `${y}${m}${d}`;
  }
}

function isWeekday(): boolean {
  const d = new Date();
  const bjTime = new Date(d.getTime() + 8 * 60 * 60 * 1000);
  const dow = bjTime.getUTCDay(); // 0=Sun, 6=Sat
  return dow >= 1 && dow <= 5;
}

async function triggerDailyScan() {
  if (!isWeekday()) {
    console.log("[Scheduler] Skipping scan: weekend");
    return;
  }

  const scanDate = getScanDate();
  console.log(`[Scheduler] Daily scan triggered for ${scanDate}`);

  try {
    // 检查今日是否已有完成的扫描
    const latest = await getLatestScanJob();
    if (latest && latest.scanDate === scanDate && latest.status === "completed") {
      console.log(`[Scheduler] Scan for ${scanDate} already completed, skipping`);
      return;
    }
    // 检测卡住的任务：超过 15 分钟的 pending 或超过 3 小时的 running 视为已失败
    if (latest && (latest.status === "running" || latest.status === "pending")) {
      const ageMs = Date.now() - new Date(latest.createdAt).getTime();
      const isStuck =
        (latest.status === "pending" && ageMs > 15 * 60 * 1000) ||
        (latest.status === "running" && ageMs > 3 * 60 * 60 * 1000);
      if (!isStuck) {
        console.log(`[Scheduler] Scan already ${latest.status}, skipping`);
        return;
      }
      console.warn(`[Scheduler] Job ${latest.id} stuck in ${latest.status} for ${Math.round(ageMs / 60000)}min, will create new job`);
    }

    const jobId = await createScanJob(scanDate);
    // 生产打包后 __dirname 为 dist/，scanner 在 server/scanner/
    const scannerPath = path.join(process.cwd(), "server", "scanner", "scanner.py");
    const dbUrl = process.env.DATABASE_URL || "";

    // PYTHON_PATH 可配置；默认用 python3 以兼容 macOS
    const pythonBin = process.env.PYTHON_PATH || "python3";
    const cleanEnv: Record<string, string | undefined> = { ...process.env, DATABASE_URL: dbUrl };
    delete cleanEnv.PYTHONHOME;
    delete cleanEnv.PYTHONPATH;
    const child = spawn(
      pythonBin,
      [scannerPath, "--job-id", String(jobId), "--scan-date", scanDate, "--workers", "10"],
      {
        env: cleanEnv,
        detached: false,
        stdio: "ignore",
      }
    );
    child.unref();
    console.log(`[Scheduler] Scan job ${jobId} started, PID: ${child.pid}`);
  } catch (err) {
    console.error("[Scheduler] Failed to trigger scan:", err);
  }
}

/**
 * 启动定时任务
 * 每分钟检查一次是否到了触发时间（北京时间 15:10）
 */
export function startScheduler() {
  console.log("[Scheduler] Starting daily scan scheduler (triggers at 15:30 CST on weekdays)");

  let lastTriggeredDate = "";

  setInterval(async () => {
    const now = new Date();
    const bjTime = new Date(now.getTime() + 8 * 60 * 60 * 1000);
    const hours = bjTime.getUTCHours();
    const minutes = bjTime.getUTCMinutes();
    const todayStr = getScanDate();

    // 触发时间：15:30（数据商快照通常 15:20-15:30 就绪，过早会缺当日 K 线）
    if (hours === 15 && minutes === 30 && lastTriggeredDate !== todayStr) {
      lastTriggeredDate = todayStr;
      await triggerDailyScan();
    }
  }, 60 * 1000); // 每分钟检查
}
