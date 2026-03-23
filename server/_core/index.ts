import "dotenv/config";
import express from "express";
import { createServer } from "http";
import net from "net";
import path from "path";
import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";
import { getPythonBin } from "./env";
import { startScheduler } from "../scheduler";
import { getDb } from "../db";
import { sql } from "drizzle-orm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function startServer() {
  const app = express();
  const server = createServer(app);
  // Configure body parser with larger size limit for file uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  // OAuth callback under /api/oauth/callback
  registerOAuthRoutes(app);
  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const preferredPort = parseInt(process.env.PORT || "3000");
  const port = await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
    // 服务器启动时清理孤立的 pending 任务
    // 只清理 pending 超过 15 分钟的（进程启动失败）
    // 不清理 running 任务：如果进程还在运行（热重启场景）不应中断它
    // running 任务的超时检测由 scan.status 查询时自动处理
    getDb().then((db) => {
      if (!db) return;
      return db.execute(
        sql`UPDATE scan_jobs SET status='failed', errorMsg='Auto-reset: process orphaned after server restart', completedAt=NOW() WHERE status='pending' AND createdAt < DATE_SUB(NOW(), INTERVAL 15 MINUTE)`
      );
    }).then((result) => {
      const affected = (result as any)?.[0]?.affectedRows ?? 0;
      if (affected > 0) {
        console.log(`[Startup] Cleaned up ${affected} orphaned scan job(s)`);
      }
    }).catch((err) => {
      console.warn("[Startup] Failed to clean orphaned jobs:", err);
    });
    // 启动时补全缺失市值/机构/AI 的信号（每重启执行一次，单信号不重复）
    const scannerPath = path.join(process.cwd(), "server", "scanner", "scanner.py");
    const pythonBin = getPythonBin();
    const cleanEnv: Record<string, string | undefined> = { ...process.env };
    delete cleanEnv.PYTHONHOME;
    delete cleanEnv.PYTHONPATH;
    try {
      const child = spawn(pythonBin, [scannerPath, "--supplement"], {
        env: cleanEnv,
        detached: true,
        stdio: "ignore",
      });
      child.unref();
      console.log("[Startup] Supplement process started (PID:", child.pid, ")");
    } catch (e) {
      console.warn("[Startup] Failed to spawn supplement:", e);
    }
    // Start daily scan scheduler
    startScheduler();
  });
}

startServer().catch(console.error);
