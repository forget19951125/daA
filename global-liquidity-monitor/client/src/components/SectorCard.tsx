import { SECTOR_LABELS, SECTOR_ICONS, formatNetFlow, formatPct, getFlowColor, getFlowIntensity } from "@/lib/flowUtils";
import { TrendingUp, TrendingDown, Minus, Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface Asset {
  symbol: string;
  name: string;
  sector: string;
  price: number;
  volume: number;
  netFlow: number;
  netFlowPct: number;
  currency: string;
  capturedAt: Date;
}

interface SectorSummary {
  sector: string;
  totalNetFlow: number;
  totalVolume: number;
  assets: number;
  avgNetFlowPct: number;
}

interface SectorCardProps {
  sector: string;
  assets: Asset[];
  summary?: SectorSummary;
}

// 外汇板块说明
const SECTOR_NOTES: Record<string, string> = {
  forex: "外汇市场无集中成交量，净流向基于 BIS 名义成交额 × 价格变化幅度估算，反映资金流向方向",
};

export default function SectorCard({ sector, assets, summary }: SectorCardProps) {
  const label = SECTOR_LABELS[sector] ?? sector;
  const icon = SECTOR_ICONS[sector] ?? "📊";
  const netFlow = summary?.totalNetFlow ?? 0;
  const avgPct = summary?.avgNetFlowPct ?? 0;
  const flowColor = getFlowColor(avgPct);
  const intensity = getFlowIntensity(avgPct);
  const isInflow = netFlow >= 0;
  const hasNote = !!SECTOR_NOTES[sector];

  return (
    <div
      className={`
        bg-card border rounded-lg p-4 space-y-3 transition-all duration-300
        ${isInflow
          ? "border-emerald-800/40 hover:border-emerald-600/60"
          : "border-red-800/40 hover:border-red-600/60"
        }
      `}
      style={{
        boxShadow: intensity >= 3
          ? isInflow
            ? "0 0 12px oklch(0.45 0.18 145 / 0.2)"
            : "0 0 12px oklch(0.45 0.18 25 / 0.2)"
          : "none",
      }}
    >
      {/* 板块头部 */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-lg">{icon}</span>
          <span className="font-semibold text-foreground text-sm">{label}</span>
          {hasNote && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Info className="w-3 h-3 text-muted-foreground cursor-help" />
              </TooltipTrigger>
              <TooltipContent className="max-w-xs text-xs">
                {SECTOR_NOTES[sector]}
              </TooltipContent>
            </Tooltip>
          )}
        </div>
        <div className="flex items-center gap-1">
          {isInflow ? (
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          ) : netFlow === 0 ? (
            <Minus className="w-4 h-4 text-muted-foreground" />
          ) : (
            <TrendingDown className="w-4 h-4 text-red-400" />
          )}
          <span className={`text-sm font-bold font-mono ${flowColor.text}`}>
            {formatPct(avgPct)}
          </span>
        </div>
      </div>

      {/* 净流向总量 */}
      <div className={`rounded-md p-3 border ${flowColor.bg} ${flowColor.border}`}>
        <div className="text-xs text-muted-foreground mb-1">
          板块净流向（USD）
          {hasNote && <span className="ml-1 opacity-60">估算</span>}
        </div>
        <div className={`text-2xl font-bold font-mono ${flowColor.text}`}>
          {formatNetFlow(netFlow)}
        </div>
      </div>

      {/* 流向强度条 */}
      <div className="space-y-1">
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>流向强度</span>
          <span>{["极弱", "弱", "中", "强", "很强", "极强"][intensity]}</span>
        </div>
        <div className="h-1.5 bg-muted rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${isInflow ? "bg-emerald-500" : "bg-red-500"}`}
            style={{ width: `${(intensity / 5) * 100}%` }}
          />
        </div>
      </div>

      {/* 资产列表 */}
      <div className="space-y-1.5">
        {assets.slice(0, 6).map((asset) => {
          const assetColor = getFlowColor(asset.netFlowPct);
          const assetInflow = asset.netFlow >= 0;
          return (
            <div
              key={asset.symbol}
              className="flex items-center justify-between py-1 px-2 rounded hover:bg-accent/50 transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${assetInflow ? "bg-emerald-400" : "bg-red-400"}`}
                />
                <span className="text-xs text-muted-foreground truncate">{asset.name}</span>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <span className={`text-xs font-mono font-semibold ${assetColor.text}`}>
                  {formatNetFlow(asset.netFlow)}
                </span>
                <span className={`text-xs font-mono ${assetColor.text} opacity-70`}>
                  {formatPct(asset.netFlowPct)}
                </span>
              </div>
            </div>
          );
        })}
        {assets.length === 0 && (
          <div className="text-xs text-muted-foreground text-center py-2">
            暂无数据，正在采集...
          </div>
        )}
      </div>
    </div>
  );
}
