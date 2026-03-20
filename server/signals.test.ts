import { describe, expect, it, vi, beforeEach } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

// Mock database functions
vi.mock("./db", () => ({
  getSignals: vi.fn().mockResolvedValue({
    data: [
      {
        id: 1,
        stockCode: "000001",
        stockName: "平安银行",
        signalType: "bull",
        signalDate: "20260311",
        closePrice: "10.89",
        changePercent: "0.741",
        volume: 720535,
        atrValue: "0.2341",
        stBand: "10.588",
        diPlus: "14.0854",
        diMinus: "23.5142",
        adxValue: "36.9209",
        market: "SZ",
        createdAt: new Date(),
      },
    ],
    total: 1,
  }),
  getSignalSummary: vi.fn().mockResolvedValue({
    bull: 5,
    bear: 3,
    dmi_bull: 4,
    dmi_bear: 3,
    total: 15,
  }),
  getAvailableDates: vi.fn().mockResolvedValue(["20260311", "20260310"]),
  createScanJob: vi.fn().mockResolvedValue(1),
  getLatestScanJob: vi.fn().mockResolvedValue({
    id: 1,
    scanDate: "20260311",
    status: "completed",
    totalStocks: 5000,
    processedStocks: 5000,
    signalsFound: 15,
    errorMsg: null,
    startedAt: new Date(),
    completedAt: new Date(),
    createdAt: new Date(),
  }),
  getScanJobById: vi.fn().mockResolvedValue(null),
  getWatchlist: vi.fn().mockResolvedValue([]),
  addToWatchlist: vi.fn().mockResolvedValue(undefined),
  removeFromWatchlist: vi.fn().mockResolvedValue(undefined),
  getLlmReport: vi.fn().mockResolvedValue(null),
  saveLlmReport: vi.fn().mockResolvedValue(undefined),
  upsertUser: vi.fn().mockResolvedValue(undefined),
  getUserByOpenId: vi.fn().mockResolvedValue(undefined),
  getDb: vi.fn().mockResolvedValue(null), // 测试中返回 null，跳过 DB 更新
}));

// Mock child_process spawn
vi.mock("child_process", () => ({
  spawn: vi.fn().mockReturnValue({
    pid: 12345,
    unref: vi.fn(),
    on: vi.fn(),
    stderr: { on: vi.fn() },
    stdout: { on: vi.fn() },
  }),
}));

function createPublicCtx(): TrpcContext {
  return {
    user: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: vi.fn() } as unknown as TrpcContext["res"],
  };
}

function createAuthCtx(): TrpcContext {
  return {
    user: {
      id: 1,
      openId: "test-user",
      email: "test@example.com",
      name: "Test User",
      loginMethod: "manus",
      role: "user",
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: vi.fn() } as unknown as TrpcContext["res"],
  };
}

describe("signals.list", () => {
  it("returns signal list with default params", async () => {
    const caller = appRouter.createCaller(createPublicCtx());
    const result = await caller.signals.list({ page: 1, pageSize: 50 });
    expect(result.data).toHaveLength(1);
    expect(result.total).toBe(1);
    expect(result.data[0].stockCode).toBe("000001");
    expect(result.data[0].signalType).toBe("bull");
  });

  it("accepts signal type filter", async () => {
    const caller = appRouter.createCaller(createPublicCtx());
    const result = await caller.signals.list({
      signalType: "bull",
      page: 1,
      pageSize: 50,
    });
    expect(result).toBeDefined();
  });

  it("accepts search filter", async () => {
    const caller = appRouter.createCaller(createPublicCtx());
    const result = await caller.signals.list({
      search: "平安",
      page: 1,
      pageSize: 50,
    });
    expect(result).toBeDefined();
  });
});

describe("signals.summary", () => {
  it("returns correct signal counts", async () => {
    const caller = appRouter.createCaller(createPublicCtx());
    const summary = await caller.signals.summary({ signalDate: "20260311" });
    expect(summary.bull).toBe(5);
    expect(summary.bear).toBe(3);
    expect(summary.dmi_bull).toBe(4);
    expect(summary.dmi_bear).toBe(3);
    expect(summary.total).toBe(15);
  });
});

describe("signals.availableDates", () => {
  it("returns list of dates", async () => {
    const caller = appRouter.createCaller(createPublicCtx());
    const dates = await caller.signals.availableDates();
    expect(dates).toContain("20260311");
    expect(dates).toContain("20260310");
  });
});

describe("scan.status", () => {
  it("returns latest scan job", async () => {
    const caller = appRouter.createCaller(createPublicCtx());
    const job = await caller.scan.status({});
    expect(job).not.toBeNull();
    expect(job?.status).toBe("completed");
    expect(job?.signalsFound).toBe(15);
  });
});

describe("scan.trigger", () => {
  it("starts a new scan job when no running job", async () => {
    const { getLatestScanJob } = await import("./db");
    vi.mocked(getLatestScanJob).mockResolvedValueOnce(null);

    const caller = appRouter.createCaller(createPublicCtx());
    const result = await caller.scan.trigger({ scanDate: "20260311" });
    expect(result.status).toBe("started");
    expect(result.jobId).toBe(1);
  });

  it("returns already_running when scan is in progress", async () => {
    const { getLatestScanJob } = await import("./db");
    vi.mocked(getLatestScanJob).mockResolvedValueOnce({
      id: 2,
      scanDate: "20260311",
      status: "running",
      totalStocks: 5000,
      processedStocks: 1000,
      signalsFound: 5,
      errorMsg: null,
      startedAt: new Date(),
      completedAt: null,
      createdAt: new Date(),
    });

    const caller = appRouter.createCaller(createPublicCtx());
    const result = await caller.scan.trigger({ scanDate: "20260311" });
    expect(result.status).toBe("already_running");
  });
});

describe("watchlist", () => {
  it("requires authentication for list", async () => {
    const caller = appRouter.createCaller(createPublicCtx());
    await expect(caller.watchlist.list()).rejects.toThrow();
  });

  it("returns watchlist for authenticated user", async () => {
    const caller = appRouter.createCaller(createAuthCtx());
    const result = await caller.watchlist.list();
    expect(Array.isArray(result)).toBe(true);
  });

  it("adds stock to watchlist", async () => {
    const caller = appRouter.createCaller(createAuthCtx());
    const result = await caller.watchlist.add({
      stockCode: "000001",
      stockName: "平安银行",
    });
    expect(result.success).toBe(true);
  });

  it("removes stock from watchlist", async () => {
    const caller = appRouter.createCaller(createAuthCtx());
    const result = await caller.watchlist.remove({ stockCode: "000001" });
    expect(result.success).toBe(true);
  });
});

describe("analysis.getCached", () => {
  it("returns null when no cached report exists", async () => {
    const caller = appRouter.createCaller(createPublicCtx());
    const result = await caller.analysis.getCached({
      stockCode: "000001",
      signalDate: "20260311",
      signalType: "bull",
    });
    expect(result).toBeNull();
  });

  it("returns cached report when it exists", async () => {
    const { getLlmReport } = await import("./db");
    vi.mocked(getLlmReport).mockResolvedValueOnce({
      id: 1,
      stockCode: "000001",
      signalDate: "20260311",
      signalType: "bull",
      reportContent: "## 信号解读\n测试报告",
      createdAt: new Date("2026-03-11T10:00:00Z"),
    });
    const caller = appRouter.createCaller(createPublicCtx());
    const result = await caller.analysis.getCached({
      stockCode: "000001",
      signalDate: "20260311",
      signalType: "bull",
    });
    expect(result).not.toBeNull();
    expect(result?.report).toContain("信号解读");
    expect(result?.createdAt).toBeInstanceOf(Date);
  });
});

describe("analysis.generate", () => {
  it("returns cached report without calling DeepSeek when cache exists", async () => {
    const { getLlmReport } = await import("./db");
    vi.mocked(getLlmReport).mockResolvedValueOnce({
      id: 1,
      stockCode: "000001",
      signalDate: "20260311",
      signalType: "bull",
      reportContent: "## 缓存报告",
      createdAt: new Date(),
    });
    const caller = appRouter.createCaller(createPublicCtx());
    const result = await caller.analysis.generate({
      stockCode: "000001",
      stockName: "平安銀行",
      signalType: "bull",
      signalDate: "20260311",
      forceRefresh: false,
    });
    expect(result.cached).toBe(true);
    expect(result.report).toContain("缓存报告");
  });
});

describe("auth", () => {
  it("returns null user when not authenticated", async () => {
    const caller = appRouter.createCaller(createPublicCtx());
    const user = await caller.auth.me();
    expect(user).toBeNull();
  });

  it("logout clears session cookie", async () => {
    const ctx = createAuthCtx();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.auth.logout();
    expect(result.success).toBe(true);
  });
});
