import { useState, useCallback } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  Star,
  StarOff,
  LogIn,
  LogOut,
  ArrowLeft,
  RefreshCw,
  Activity,
} from "lucide-react";
import { Link } from "wouter";
import { getLoginUrl } from "@/const";
import { AnalysisPanel } from "@/components/AnalysisPanel";
import { getSignalConfig } from "@/lib/signals";
import type { StockSignal } from "../../../drizzle/schema";

export default function IntradaySelectPage() {
  const { user, isAuthenticated, logout } = useAuth();
  const [selectedSignal, setSelectedSignal] = useState<StockSignal | null>(null);

  const { data, isLoading, refetch, isRefetching } = trpc.intraday.getList.useQuery(undefined, {
    staleTime: 60 * 1000, // 1 分钟
  });

  const { data: watchlistData = [], refetch: refetchWatchlist } = trpc.watchlist.list.useQuery(
    undefined,
    { enabled: isAuthenticated }
  );
  const watchlistCodes = new Set(watchlistData.map((w) => w.stockCode));

  const addWatchlistMutation = trpc.watchlist.add.useMutation({
    onSuccess: () => {
      toast.success("已加入自选股");
      refetchWatchlist();
    },
    onError: () => toast.error("操作失败"),
  });
  const removeWatchlistMutation = trpc.watchlist.remove.useMutation({
    onSuccess: () => {
      toast.success("已移出自选股");
      refetchWatchlist();
    },
    onError: () => toast.error("操作失败"),
  });

  const handleWatchlistToggle = useCallback(
    (code: string, name: string) => {
      if (!isAuthenticated) return;
      if (watchlistCodes.has(code)) {
        removeWatchlistMutation.mutate({ stockCode: code });
      } else {
        addWatchlistMutation.mutate({ stockCode: code, stockName: name });
      }
    },
    [isAuthenticated, watchlistCodes, addWatchlistMutation, removeWatchlistMutation]
  );

  const items = data?.items ?? [];
  const cfg = getSignalConfig("panzhong");
  const updatedAt = data?.updatedAt
    ? new Date(data.updatedAt).toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="border-b border-border bg-card/60 backdrop-blur-sm sticky top-0 z-20">
        <div className="container py-3 flex items-center gap-4">
          <Link href="/">
            <Button variant="ghost" size="sm" className="gap-2 h-8 text-xs">
              <ArrowLeft className="w-3.5 h-3.5" />
              返回
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded bg-amber-400/20 flex items-center justify-center">
              <Activity className="w-4 h-4 text-amber-400" />
            </div>
            <span className="font-bold text-base">盘中选股</span>
            <Badge variant="outline" className="text-xs hidden sm:flex">
              盘中
            </Badge>
          </div>
          <div className="flex-1" />
          <Button
            variant="ghost"
            size="sm"
            className="gap-2 h-8 text-xs"
            onClick={() => refetch()}
            disabled={isRefetching}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefetching ? "animate-spin" : ""}`} />
            刷新
          </Button>
          <div className="flex items-center gap-2 border-l border-border pl-3">
            {isAuthenticated ? (
              <>
                <Link href="/watchlist">
                  <Button variant="ghost" size="sm" className="gap-2 h-8 text-xs">
                    <Star className="w-3.5 h-3.5 text-amber-400" />
                    <span className="hidden sm:inline">自选股</span>
                  </Button>
                </Link>
                <Button variant="ghost" size="sm" className="gap-2 h-8 text-xs" onClick={logout}>
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{user?.name ?? "退出"}</span>
                </Button>
              </>
            ) : (
              <Button asChild size="sm" variant="outline" className="gap-2 h-8 text-xs">
                <a href={getLoginUrl()}>
                  <LogIn className="w-3.5 h-3.5" />
                  登录
                </a>
              </Button>
            )}
          </div>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        <div
          className={`flex-1 flex flex-col overflow-hidden transition-all ${
            selectedSignal ? "hidden lg:flex" : "flex"
          }`}
        >
          <div className="container py-4 space-y-4 flex-1 overflow-y-auto">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-sm text-muted-foreground">
                共 <span className="text-foreground font-medium">{items.length}</span> 只
                {updatedAt && (
                  <span className="ml-3 text-muted-foreground/80">更新于 {updatedAt}</span>
                )}
              </span>
            </div>

            <div className="rounded-lg border border-border overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm" style={{ minWidth: "400px" }}>
                  <thead>
                    <tr className="bg-muted/50 border-b border-border">
                      <th className="text-left px-2 py-2.5 text-xs font-medium text-muted-foreground w-10">
                        #
                      </th>
                      <th className="text-left px-2 py-2.5 text-xs font-medium text-muted-foreground">
                        股票代码
                      </th>
                      <th className="text-left px-2 py-2.5 text-xs font-medium text-muted-foreground">
                        信号
                      </th>
                      <th className="text-center px-2 py-2.5 text-xs font-medium text-muted-foreground w-12">
                        ★
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {isLoading && (
                      <tr>
                        <td colSpan={4} className="text-center py-16 text-muted-foreground">
                          <div className="flex flex-col items-center gap-2">
                            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                            <span className="text-sm">加载中...</span>
                          </div>
                        </td>
                      </tr>
                    )}
                    {!isLoading && items.length === 0 && (
                      <tr>
                        <td colSpan={4} className="text-center py-16 text-muted-foreground">
                          <Activity className="w-10 h-10 mx-auto mb-3 opacity-20" />
                          <p className="text-sm">暂无盘中选股数据</p>
                          <p className="text-xs mt-1 opacity-60">
                            请先运行通达信选股自动化脚本生成 tdx_selected_codes.txt
                          </p>
                        </td>
                      </tr>
                    )}
                    {!isLoading &&
                      items.map((item, idx) => {
                        const isSelected = selectedSignal?.stockCode === item.stockCode;
                        const inWatchlist = watchlistCodes.has(item.stockCode);
                        return (
                          <tr
                            key={item.stockCode}
                            className={`border-b border-border/50 cursor-pointer transition-colors ${
                              isSelected
                                ? "bg-primary/5 border-l-2 border-l-primary"
                                : "hover:bg-muted/30"
                            }`}
                            onClick={() =>
                              setSelectedSignal(isSelected ? null : item.signal)
                            }
                          >
                            <td className="px-2 py-2.5 text-xs text-muted-foreground">
                              {idx + 1}
                            </td>
                            <td className="px-2 py-2.5">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs text-muted-foreground">
                                  {item.stockCode}
                                </span>
                                <span className="font-medium text-xs">{item.stockName}</span>
                              </div>
                            </td>
                            <td className="px-2 py-2.5">
                              <span
                                className={`inline-flex items-center gap-0.5 text-xs px-1.5 py-0.5 rounded-full border font-medium ${cfg.color} ${cfg.bgColor} ${cfg.borderColor}`}
                              >
                                {cfg.icon} {cfg.shortLabel}
                              </span>
                            </td>
                            <td className="px-2 py-2.5 text-center">
                              {isAuthenticated ? (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleWatchlistToggle(item.stockCode, item.stockName);
                                  }}
                                  className="p-1 rounded hover:bg-muted/50"
                                >
                                  {inWatchlist ? (
                                    <Star className="w-3.5 h-3.5 text-amber-400 fill-current" />
                                  ) : (
                                    <StarOff className="w-3.5 h-3.5 text-muted-foreground/40 hover:text-amber-400" />
                                  )}
                                </button>
                              ) : (
                                <span className="text-muted-foreground/30">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        {selectedSignal && (
          <div className="w-full lg:w-96 xl:w-[420px] flex-shrink-0 border-l border-border overflow-hidden">
            <AnalysisPanel
              signal={selectedSignal}
              onClose={() => setSelectedSignal(null)}
              isInWatchlist={watchlistCodes.has(selectedSignal.stockCode)}
              onWatchlistToggle={handleWatchlistToggle}
            />
          </div>
        )}
      </div>
    </div>
  );
}
