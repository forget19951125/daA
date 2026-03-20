import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

function createPublicContext(): TrpcContext {
  return {
    user: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  };
}

describe("stockPools.getAll", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("returns pools with normalized codes (strips sh/sz/bj prefix)", async () => {
    // Mock fetch to return sample pool data
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: {
          pools: [
            {
              id: "social-security",
              name: "社保池",
              count: 3,
              codes: ["sh600000", "sz000001", "bj920121"],
            },
            {
              id: "today-5board",
              name: "今日5板",
              count: 1,
              codes: ["sh605268"],
            },
          ],
        },
      }),
    } as Response);

    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.stockPools.getAll();

    expect(result.success).toBe(true);
    expect(result.pools).toHaveLength(2);

    // Check that sh/sz/bj prefixes are stripped
    const socialPool = result.pools.find((p) => p.id === "social-security");
    expect(socialPool).toBeDefined();
    expect(socialPool?.codes).toContain("600000");
    expect(socialPool?.codes).toContain("000001");
    expect(socialPool?.codes).toContain("920121");
    expect(socialPool?.codes).not.toContain("sh600000");
    expect(socialPool?.codes).not.toContain("sz000001");
  });

  it("filters out hk (Hong Kong) stock codes", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: {
          pools: [
            {
              id: "golden-stock-pool",
              name: "金股池",
              count: 3,
              codes: ["sh600000", "hk02331", "sz000001"],
            },
          ],
        },
      }),
    } as Response);

    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.stockPools.getAll();

    expect(result.success).toBe(true);
    const pool = result.pools[0];
    expect(pool?.codes).toContain("600000");
    expect(pool?.codes).toContain("000001");
    // hk stocks should be filtered out
    expect(pool?.codes).not.toContain("hk02331");
    expect(pool?.codes).not.toContain("02331");
  });

  it("returns success=false and empty pools on fetch error", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("Network error"));

    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.stockPools.getAll();

    expect(result.success).toBe(false);
    expect(result.pools).toEqual([]);
  });

  it("returns success=false on non-ok HTTP response", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({}),
    } as Response);

    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.stockPools.getAll();

    expect(result.success).toBe(false);
    expect(result.pools).toEqual([]);
  });

  it("preserves pool name and count fields", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: {
          pools: [
            {
              id: "stock-yanbao-pool",
              name: "个股研报池",
              count: 327,
              codes: ["sh600000"],
            },
          ],
        },
      }),
    } as Response);

    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.stockPools.getAll();

    expect(result.success).toBe(true);
    const pool = result.pools[0];
    expect(pool?.id).toBe("stock-yanbao-pool");
    expect(pool?.name).toBe("个股研报池");
    expect(pool?.count).toBe(327);
  });
});
