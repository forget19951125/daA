import { describe, it, expect } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

function createPublicContext(): TrpcContext {
  return {
    user: null,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: () => {},
    } as TrpcContext["res"],
  };
}

describe("market router", () => {
  it("latestSnapshots returns an array", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.market.latestSnapshots();
    expect(Array.isArray(result)).toBe(true);
  });

  it("sectorSummary returns an array with sector fields", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.market.sectorSummary();
    expect(Array.isArray(result)).toBe(true);
    if (result.length > 0) {
      const first = result[0]!;
      expect(first).toHaveProperty("sector");
      expect(first).toHaveProperty("totalNetFlow");
      expect(first).toHaveProperty("avgNetFlowPct");
      expect(typeof first.totalNetFlow).toBe("number");
    }
  });

  it("flowHistory accepts days parameter", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.market.flowHistory({ days: 7 });
    expect(Array.isArray(result)).toBe(true);
  });

  it("recentAlerts returns an array", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.market.recentAlerts({ limit: 5 });
    expect(Array.isArray(result)).toBe(true);
  });

  it("assetList returns monitored assets", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.market.assetList();
    expect(Array.isArray(result)).toBe(true);
    expect(result.length).toBeGreaterThan(0);
    const first = result[0]!;
    expect(first).toHaveProperty("symbol");
    expect(first).toHaveProperty("name");
    expect(first).toHaveProperty("sector");
  });

  it("sectorFlowHistory accepts days parameter", async () => {
    const ctx = createPublicContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.market.sectorFlowHistory({ days: 7 });
    expect(Array.isArray(result)).toBe(true);
  });
});
