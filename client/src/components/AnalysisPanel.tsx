import { useState, useEffect } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Streamdown } from "streamdown";
import {
  X,
  Sparkles,
  TrendingUp,
  TrendingDown,
  BarChart2,
  Loader2,
  Star,
  StarOff,
  RefreshCw,
  Building2,
  Shield,
  Globe,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import {
  formatPercent,
  formatPrice,
  formatVolume,
  formatAmount,
  formatIndicator,
  getSignalConfig,
  formatDateStr,
} from "@/lib/signals";
import type { StockSignal } from "../../../drizzle/schema";

interface AnalysisPanelProps {
  signal: StockSignal;
  onClose: () => void;
  isInWatchlist: boolean;
  onWatchlistToggle: (code: string, name: string) => void;
}

/** 格式化市值（元 → 亿/万亿） */
function formatMarketCap(v: number | null | undefined): string {
  if (!v || v === 0) return "—";
  if (v >= 1e12) return `${(v / 1e12).toFixed(2)}万亿`;
  if (v >= 1e8) return `${(v / 1e8).toFixed(2)}亿`;
  if (v >= 1e4) return `${(v / 1e4).toFixed(0)}万`;
  return String(v);
}

export function AnalysisPanel({
  signal,
  onClose,
  isInWatchlist,
  onWatchlistToggle,
}: AnalysisPanelProps) {
  const { isAuthenticated } = useAuth();
  const [report, setReport] = useState<string | null>(null);
  const [reportTime, setReportTime] = useState<Date | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  // 盘中信号：补充股票名称、股东信息（DB 无记录时）
  const needEnrich =
    signal.signalType === "panzhong" &&
    (signal.stockName === signal.stockCode || !(signal as any).holdersStr);
  const { data: enrichedData, isLoading: isEnrichLoading } = trpc.intraday.getStockDetail.useQuery(
    { stockCode: signal.stockCode },
    { enabled: !!needEnrich }
  );

  const displayName = enrichedData?.name ?? signal.stockName;
  const displayHoldersStr = enrichedData?.holdersStr ?? (signal as any).holdersStr;
  const displayInstitutionFlags = enrichedData?.institutionFlags
    ? JSON.stringify(enrichedData.institutionFlags)
    : (signal as any).institutionFlags;

  const cfg = getSignalConfig(signal.signalType);
  const changeNum = Number(signal.changePercent);
  const isUp = changeNum > 0;

  // 打开面板时自动查询缓存报告
  const { data: cachedReport, isLoading: isCacheLoading } = trpc.analysis.getCached.useQuery(
    {
      stockCode: signal.stockCode,
      signalDate: signal.signalDate,
      signalType: signal.signalType,
    },
    {
      // 每次 signal 变化时重新查询
      refetchOnWindowFocus: false,
    }
  );

  // 当缓存报告加载完成后，自动填充
  useEffect(() => {
    if (cachedReport) {
      setReport(cachedReport.report);
      setReportTime(cachedReport.createdAt ? new Date(cachedReport.createdAt) : null);
    } else {
      setReport(null);
      setReportTime(null);
    }
  }, [cachedReport, signal.stockCode, signal.signalDate, signal.signalType]);

  const generateMutation = trpc.analysis.generate.useMutation({
    onSuccess: (data) => {
      setReport(data.report);
      setReportTime(new Date());
      setIsGenerating(false);
      if (data.cached) {
        toast.info("已加载缓存分析报告");
      } else {
        toast.success("AI 分析报告已生成");
      }
    },
    onError: (err) => {
      toast.error(err.message || "分析报告生成失败");
      setIsGenerating(false);
    },
  });

  const handleGenerate = (forceRefresh = false) => {
    setIsGenerating(true);
    generateMutation.mutate({
      stockCode: signal.stockCode,
      stockName: displayName,
      signalType: signal.signalType,
      signalDate: signal.signalDate,
      closePrice: signal.closePrice ? Number(signal.closePrice) : null,
      changePercent: signal.changePercent ? Number(signal.changePercent) : null,
      volume: signal.volume ? Number(signal.volume) : null,
      atrValue: signal.atrValue ? Number(signal.atrValue) : null,
      stBand: signal.stBand ? Number(signal.stBand) : null,
      diPlus: signal.diPlus ? Number(signal.diPlus) : null,
      diMinus: signal.diMinus ? Number(signal.diMinus) : null,
      adxValue: signal.adxValue ? Number(signal.adxValue) : null,
      market: signal.market,
      industry: signal.industry,
      totalMarketCap: signal.totalMarketCap ? Number(signal.totalMarketCap) : null,
      circMarketCap: signal.circMarketCap ? Number(signal.circMarketCap) : null,
      forceRefresh,
    });
  };

  const hasMv = signal.totalMarketCap || signal.circMarketCap;

  return (
    <div className="h-full flex flex-col bg-card border-l border-border">
      {/* Header */}
      <div className="flex items-start justify-between p-4 border-b border-border">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="font-mono text-sm text-muted-foreground">{signal.stockCode}</span>
            <Badge
              variant="outline"
              className={`text-xs ${cfg.color} ${cfg.bgColor} ${cfg.borderColor}`}
            >
              {cfg.icon} {cfg.label}
            </Badge>
          </div>
          <h2 className="text-lg font-bold truncate">{displayName}</h2>
          <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1.5 flex-wrap">
            {formatDateStr(signal.signalDate)} · {signal.market ?? "A股"}
            {signal.industry && (
              <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border/50 text-xs">
                {signal.industry}
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-1 ml-2">
          {isAuthenticated && (
            <Button
              variant="ghost"
              size="icon"
              className={isInWatchlist ? "text-amber-400" : "text-muted-foreground"}
              onClick={() => onWatchlistToggle(signal.stockCode, displayName)}
              title={isInWatchlist ? "移出自选股" : "加入自选股"}
            >
              {isInWatchlist ? <Star className="w-4 h-4 fill-current" /> : <StarOff className="w-4 h-4" />}
            </Button>
          )}
          <Button variant="ghost" size="icon" onClick={onClose}>
            <X className="w-4 h-4" />
          </Button>
        </div>
      </div>

      <ScrollArea className="flex-1">
        <div className="p-4 space-y-4">
          {/* Price Summary */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-background rounded-lg p-3">
              <p className="text-xs text-muted-foreground mb-1">收盘价</p>
              <p className="text-xl font-bold font-mono">{formatPrice(signal.closePrice)}</p>
            </div>
            <div className="bg-background rounded-lg p-3">
              <p className="text-xs text-muted-foreground mb-1">涨跌幅</p>
              <p
                className={`text-xl font-bold font-mono flex items-center gap-1 ${
                  isUp ? "text-emerald-400" : changeNum < 0 ? "text-red-400" : "text-foreground"
                }`}
              >
                {isUp ? <TrendingUp className="w-4 h-4" /> : changeNum < 0 ? <TrendingDown className="w-4 h-4" /> : null}
                {formatPercent(signal.changePercent)}
              </p>
            </div>
          </div>

          {/* Volume & Amount */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-background rounded-lg p-3">
              <p className="text-xs text-muted-foreground mb-1 flex items-center gap-1">
                <BarChart2 className="w-3 h-3" /> 成交量
              </p>
              <p className="font-mono font-medium">{formatVolume(signal.volume)}</p>
            </div>
            <div className="bg-background rounded-lg p-3">
              <p className="text-xs text-muted-foreground mb-1 flex items-center gap-1">
                <BarChart2 className="w-3 h-3" /> 成交额
              </p>
              <p className="font-mono font-medium">{formatAmount((signal as any).amount)}</p>
            </div>
          </div>

          {/* Market Cap */}
          {hasMv && (
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-background rounded-lg p-3">
                <p className="text-xs text-muted-foreground mb-1 flex items-center gap-1">
                  <Building2 className="w-3 h-3" /> 总市值
                </p>
                <p className="font-mono text-sm font-medium text-sky-400">
                  {formatMarketCap(signal.totalMarketCap ? Number(signal.totalMarketCap) : null)}
                </p>
              </div>
              <div className="bg-background rounded-lg p-3">
                <p className="text-xs text-muted-foreground mb-1 flex items-center gap-1">
                  <Building2 className="w-3 h-3" /> 流通市值
                </p>
                <p className="font-mono text-sm font-medium text-violet-400">
                  {formatMarketCap(signal.circMarketCap ? Number(signal.circMarketCap) : null)}
                </p>
              </div>
            </div>
          )}

          {/* 机构持仓 / 股东信息 */}
          {(() => {
            const flagsJson = displayInstitutionFlags;
            const holdersStr = displayHoldersStr;
            let flags = { shebao: false, mingxing: false, guoqi: false, waizi: false };
            try {
              if (flagsJson) flags = JSON.parse(flagsJson);
            } catch {}
            const hasFlags = flags.shebao || flags.mingxing || flags.guoqi || flags.waizi;
            if (!hasFlags && !holdersStr) {
              if (needEnrich && isEnrichLoading) {
                return (
                  <div className="bg-background rounded-lg p-3">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                      <Users className="w-3 h-3" /> 股东信息
                    </p>
                    <p className="text-xs text-muted-foreground mt-2 flex items-center gap-2">
                      <span className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                      加载中...
                    </p>
                  </div>
                );
              }
              return null;
            }
            return (
              <div className="bg-background rounded-lg p-3 space-y-3">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                  <Users className="w-3 h-3" /> 机构持仓
                </p>
                {/* 机构标记 */}
                {hasFlags && (
                  <div className="flex flex-wrap gap-1.5">
                    {flags.shebao && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-medium bg-emerald-500/20 text-emerald-400 border-emerald-500/40">
                        <Shield className="w-3 h-3" /> 社保基金
                      </span>
                    )}
                    {flags.mingxing && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-medium bg-amber-500/20 text-amber-400 border-amber-500/40">
                        <Sparkles className="w-3 h-3" /> 明星公募
                      </span>
                    )}
                    {flags.guoqi && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-medium bg-red-500/20 text-red-400 border-red-500/40">
                        <Building2 className="w-3 h-3" /> 国企/国家队
                      </span>
                    )}
                    {flags.waizi && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-medium bg-blue-500/20 text-blue-400 border-blue-500/40">
                        <Globe className="w-3 h-3" /> 外资/北向
                      </span>
                    )}
                  </div>
                )}
                {/* 十大流通股东 */}
                {holdersStr && (
                  <div>
                    <p className="text-xs text-muted-foreground mb-1.5">十大流通股东</p>
                    <div className="space-y-1">
                      {holdersStr.split('、').map((holder: string, i: number) => (
                        <div key={i} className="flex items-start gap-2 text-xs">
                          <span className="text-muted-foreground/60 font-mono w-4 flex-shrink-0">{i + 1}.</span>
                          <span className="text-foreground/80 leading-relaxed">{holder.trim()}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          <Separator />

          {/* SuperTrend Indicators */}
          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
              SuperTrend 指标
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div className="bg-background rounded-lg p-3">
                <p className="text-xs text-muted-foreground mb-1">ATR (13)</p>
                <p className="font-mono text-sm font-medium">{formatIndicator(signal.atrValue, 4)}</p>
              </div>
              <div className="bg-background rounded-lg p-3">
                <p className="text-xs text-muted-foreground mb-1">ST 轨道</p>
                <p className="font-mono text-sm font-medium">{formatIndicator(signal.stBand, 3)}</p>
              </div>
            </div>
          </div>

          {/* DMI Indicators */}
          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
              DMI 指标 (8)
            </p>
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-background rounded-lg p-3">
                <p className="text-xs text-muted-foreground mb-1">DI+</p>
                <p className="font-mono text-sm font-medium text-emerald-400">
                  {formatIndicator(signal.diPlus, 2)}
                </p>
              </div>
              <div className="bg-background rounded-lg p-3">
                <p className="text-xs text-muted-foreground mb-1">DI-</p>
                <p className="font-mono text-sm font-medium text-red-400">
                  {formatIndicator(signal.diMinus, 2)}
                </p>
              </div>
              <div className="bg-background rounded-lg p-3">
                <p className="text-xs text-muted-foreground mb-1">ADX</p>
                <p className="font-mono text-sm font-medium text-amber-400">
                  {formatIndicator(signal.adxValue, 2)}
                </p>
              </div>
            </div>
          </div>

          <Separator />

          {/* LLM Analysis */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                AI 基本面分析
              </p>
                {reportTime && (
                  <p className="text-xs text-muted-foreground/50 mt-0.5">
                    生成于 {reportTime.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1">
                {/* 自动分析按钮 */}
                {!report && !isCacheLoading && (
                  <Button
                    size="sm"
                    onClick={() => handleGenerate(false)}
                    disabled={isGenerating}
                    className="gap-2 h-7 text-xs"
                  >
                    {isGenerating ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    {isGenerating ? "生成中..." : "生成分析"}
                  </Button>
                )}
                {/* 刷新按钮（已有报告时显示） */}
                {report && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleGenerate(true)}
                    disabled={isGenerating}
                    className="gap-2 h-7 text-xs"
                    title="重新生成（忽略缓存）"
                  >
                    {isGenerating ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3 h-3" />
                    )}
                    刷新
                  </Button>
                )}
              </div>
            </div>

            {/* 缓存加载中 */}
            {isCacheLoading && (
              <div className="bg-background rounded-lg p-4 text-center text-muted-foreground text-sm">
                <Loader2 className="w-6 h-6 mx-auto mb-2 animate-spin opacity-40" />
                <p className="text-xs">检查缓存分析...</p>
              </div>
            )}

            {/* 无报告且未加载 */}
            {!report && !isGenerating && !isCacheLoading && (
              <div className="bg-muted/30 rounded-lg p-6 text-center border border-border/50">
                <Sparkles className="w-10 h-10 mx-auto mb-3 text-primary/50" />
                <p className="text-sm text-foreground/90 font-medium">点击「生成分析」获取 AI 基本面分析报告</p>
                <p className="text-xs text-muted-foreground mt-2">包含政策面、消息面、市场情绪、机构持仓分析</p>
                <Button
                  size="sm"
                  className="mt-4 gap-2"
                  onClick={() => handleGenerate(false)}
                  disabled={isGenerating}
                >
                  <Sparkles className="w-4 h-4" />
                  生成分析
                </Button>
              </div>
            )}

            {/* 生成中 */}
            {isGenerating && (
              <div className="bg-background rounded-lg p-4 text-center text-muted-foreground text-sm">
                <Loader2 className="w-8 h-8 mx-auto mb-2 animate-spin opacity-50" />
                <p>AI 正在分析...</p>
                <p className="text-xs mt-1 opacity-60">通常需要 10-30 秒</p>
              </div>
            )}

            {/* 报告内容 */}
            {report && !isGenerating && (
              <div className="bg-background rounded-lg p-4 prose prose-sm prose-invert max-w-none">
                <Streamdown>{report}</Streamdown>
              </div>
            )}
          </div>

          {/* Disclaimer */}
          <p className="text-xs text-muted-foreground/50 text-center pb-2">
            以上内容仅供参考，不构成投资建议。投资有风险，入市需谨慎。
          </p>
        </div>
      </ScrollArea>
    </div>
  );
}
