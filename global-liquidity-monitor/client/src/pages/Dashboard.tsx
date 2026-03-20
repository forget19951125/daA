import { useState, useEffect, useCallback } from "react";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import {
  SECTOR_LABELS,
  SECTOR_ORDER,
  formatNetFlow,
  formatPct,
  getFlowColor,
  formatTime,
} from "@/lib/flowUtils";
import SectorCard from "@/components/SectorCard";
import FlowHeatmap from "@/components/FlowHeatmap";
import HistoryChart from "@/components/HistoryChart";
import AlertPanel from "@/components/AlertPanel";
import { RefreshCw, Activity, TrendingUp, TrendingDown, Globe } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export default function Dashboard() {
  const [lastUpdate, setLastUpdate] = useState<Date>(new Date());
  const [autoRefresh, setAutoRefresh] = useState(true);

  // 获取最新快照
  const { data: snapshots, refetch: refetchSnapshots, isLoading } = trpc.market.latestSnapshots.useQuery(
    undefined,
    { refetchInterval: autoRefresh ? 5 * 60000 : false }
  );

  // 获取板块汇总
  const { data: sectorSummary, refetch: refetchSector } = trpc.market.sectorSummary.useQuery(
    undefined,
    { refetchInterval: autoRefresh ? 5 * 60000 : false }
  );

  // 获取预警记录
  const { data: alerts } = trpc.market.recentAlerts.useQuery({ limit: 20 });

  // 触发手动采集
  const triggerMutation = trpc.market.triggerCollection.useMutation({
    onSuccess: () => {
      toast.success("数据采集已触发，60秒后更新");
      setTimeout(() => {
        refetchSnapshots();
        refetchSector();
      }, 5000);
    },
  });

  const handleRefresh = useCallback(() => {
    triggerMutation.mutate();
    setLastUpdate(new Date());
  }, [triggerMutation]);

  // 自动更新时间戳
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => setLastUpdate(new Date()), 5 * 60000);
    return () => clearInterval(timer);
  }, [autoRefresh]);

  // 按板块分组快照
  const snapshotsBySector = snapshots?.reduce(
    (acc, s) => {
      if (!acc[s.sector]) acc[s.sector] = [];
      acc[s.sector]!.push(s);
      return acc;
    },
    {} as Record<string, typeof snapshots>
  ) ?? {};

  // 计算全局统计
  const totalInflow = sectorSummary?.filter((s) => s.totalNetFlow > 0).reduce((sum, s) => sum + s.totalNetFlow, 0) ?? 0;
  const totalOutflow = sectorSummary?.filter((s) => s.totalNetFlow < 0).reduce((sum, s) => sum + s.totalNetFlow, 0) ?? 0;
  const dominantSector = sectorSummary?.sort((a, b) => Math.abs(b.totalNetFlow) - Math.abs(a.totalNetFlow))[0];

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* 顶部导航栏 */}
      <header className="border-b border-border bg-card/80 backdrop-blur-sm sticky top-0 z-50">
        <div className="container py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Globe className="w-5 h-5 text-primary" />
            <h1 className="text-lg font-bold tracking-wider text-foreground">
              全球流动性监控
            </h1>
            <Badge variant="outline" className="text-xs border-primary/50 text-primary font-mono">
              LIVE
            </Badge>
          </div>

          <div className="flex items-center gap-4">
            <span className="text-xs text-muted-foreground font-mono">
              更新: {formatTime(lastUpdate)}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAutoRefresh(!autoRefresh)}
              className={`text-xs gap-1 ${autoRefresh ? "border-primary/60 text-primary" : "border-border text-muted-foreground"}`}
            >
              <Activity className="w-3 h-3" />
              {autoRefresh ? "自动刷新" : "已暂停"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              disabled={triggerMutation.isPending}
              className="text-xs gap-1 border-border"
            >
              <RefreshCw className={`w-3 h-3 ${triggerMutation.isPending ? "animate-spin" : ""}`} />
              刷新
            </Button>
          </div>
        </div>
      </header>

      <div className="container py-4 space-y-4">
        {/* 全局概览栏 */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-card border border-border rounded-lg p-3">
            <div className="text-xs text-muted-foreground mb-1">总净流入（USD）</div>
            <div className="text-xl font-bold font-mono text-emerald-400">
              {formatNetFlow(totalInflow)}
            </div>
          </div>
          <div className="bg-card border border-border rounded-lg p-3">
            <div className="text-xs text-muted-foreground mb-1">总净流出（USD）</div>
            <div className="text-xl font-bold font-mono text-red-400">
              {formatNetFlow(totalOutflow)}
            </div>
          </div>
          <div className="bg-card border border-border rounded-lg p-3">
            <div className="text-xs text-muted-foreground mb-1">净差额</div>
            <div className={`text-xl font-bold font-mono ${totalInflow + totalOutflow >= 0 ? "text-emerald-400" : "text-red-400"}`}>
              {formatNetFlow(totalInflow + totalOutflow)}
            </div>
          </div>
          <div className="bg-card border border-border rounded-lg p-3">
            <div className="text-xs text-muted-foreground mb-1">资金最活跃板块</div>
            <div className="text-base font-bold text-foreground flex items-center gap-2">
              {dominantSector ? (
                <>
                  <span>{SECTOR_LABELS[dominantSector.sector] ?? dominantSector.sector}</span>
                  {dominantSector.totalNetFlow >= 0 ? (
                    <TrendingUp className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <TrendingDown className="w-4 h-4 text-red-400" />
                  )}
                </>
              ) : (
                <span className="text-muted-foreground">--</span>
              )}
            </div>
          </div>
        </div>

        {/* 主内容区 */}
        <Tabs defaultValue="overview" className="space-y-4">
          <TabsList className="bg-card border border-border">
            <TabsTrigger value="overview" className="text-xs">板块概览</TabsTrigger>
            <TabsTrigger value="heatmap" className="text-xs">资金热力图</TabsTrigger>
            <TabsTrigger value="history" className="text-xs">历史趋势</TabsTrigger>
            <TabsTrigger value="alerts" className="text-xs">
              预警记录
              {alerts && alerts.length > 0 && (
                <Badge className="ml-1 text-xs bg-red-500/20 text-red-400 border-red-500/30">
                  {alerts.length}
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>

          {/* 板块概览 Tab */}
          <TabsContent value="overview" className="space-y-4">
            {isLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {[...Array(6)].map((_, i) => (
                  <div key={i} className="h-48 bg-card border border-border rounded-lg animate-pulse" />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {SECTOR_ORDER.map((sector) => {
                  const sectorData = snapshotsBySector[sector] ?? [];
                  const summary = sectorSummary?.find((s) => s.sector === sector);
                  return (
                    <SectorCard
                      key={sector}
                      sector={sector}
                      assets={sectorData}
                      summary={summary}
                    />
                  );
                })}
              </div>
            )}
          </TabsContent>

          {/* 热力图 Tab */}
          <TabsContent value="heatmap">
            <FlowHeatmap sectorSummary={sectorSummary ?? []} snapshots={snapshots ?? []} />
          </TabsContent>

          {/* 历史趋势 Tab */}
          <TabsContent value="history">
            <HistoryChart />
          </TabsContent>

          {/* 预警记录 Tab */}
          <TabsContent value="alerts">
            <AlertPanel alerts={alerts ?? []} />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
