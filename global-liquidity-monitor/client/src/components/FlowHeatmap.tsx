import { SECTOR_LABELS, SECTOR_ICONS, SECTOR_ORDER, formatNetFlow, formatPct, getHeatmapColor, getFlowIntensity } from "@/lib/flowUtils";

interface SectorSummary {
  sector: string;
  totalNetFlow: number;
  totalVolume: number;
  assets: number;
  avgNetFlowPct: number;
}

interface Asset {
  symbol: string;
  name: string;
  sector: string;
  netFlow: number;
  netFlowPct: number;
}

interface FlowHeatmapProps {
  sectorSummary: SectorSummary[];
  snapshots: Asset[];
}

export default function FlowHeatmap({ sectorSummary, snapshots }: FlowHeatmapProps) {
  // 找出最大净流向绝对值，用于归一化
  const maxAbsFlow = Math.max(
    ...sectorSummary.map((s) => Math.abs(s.totalNetFlow)),
    1
  );

  return (
    <div className="space-y-4">
      {/* 板块热力图 */}
      <div className="bg-card border border-border rounded-lg p-4">
        <h3 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-primary inline-block" />
          板块资金流向热力图
        </h3>

        {/* 图例 */}
        <div className="flex items-center gap-4 mb-4 text-xs text-muted-foreground">
          <div className="flex items-center gap-1">
            <div className="w-16 h-3 rounded" style={{ background: "linear-gradient(to right, rgb(6,78,59), rgb(16,185,129), rgb(52,211,153))" }} />
            <span>净流入</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="w-16 h-3 rounded" style={{ background: "linear-gradient(to right, rgb(69,10,10), rgb(185,28,28), rgb(248,113,113))" }} />
            <span>净流出</span>
          </div>
          <span className="ml-auto">色块面积 = 资金量级</span>
        </div>

        {/* 热力格子 */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {SECTOR_ORDER.map((sector) => {
            const summary = sectorSummary.find((s) => s.sector === sector);
            const pct = summary?.avgNetFlowPct ?? 0;
            const flow = summary?.totalNetFlow ?? 0;
            const intensity = getFlowIntensity(pct);
            const bgColor = getHeatmapColor(pct);
            const relSize = summary ? Math.abs(flow) / maxAbsFlow : 0;

            return (
              <div
                key={sector}
                className="relative rounded-lg overflow-hidden border border-border/50 cursor-default"
                style={{ minHeight: "100px" }}
              >
                {/* 背景热力色 */}
                <div
                  className="absolute inset-0 transition-all duration-700"
                  style={{
                    backgroundColor: bgColor,
                    opacity: 0.15 + relSize * 0.6,
                  }}
                />
                {/* 强度条 */}
                <div
                  className="absolute bottom-0 left-0 right-0 h-1 transition-all duration-700"
                  style={{ backgroundColor: bgColor, opacity: 0.8 }}
                />

                <div className="relative p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-base">{SECTOR_ICONS[sector]}</span>
                    <span className={`text-xs font-mono font-bold ${pct >= 0 ? "text-emerald-300" : "text-red-300"}`}>
                      {formatPct(pct)}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-foreground">
                    {SECTOR_LABELS[sector]}
                  </div>
                  <div className={`text-sm font-bold font-mono ${pct >= 0 ? "text-emerald-300" : "text-red-300"}`}>
                    {formatNetFlow(flow)}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {summary?.assets ?? 0} 个资产
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 资产级别热力图 */}
      <div className="bg-card border border-border rounded-lg p-4">
        <h3 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-primary inline-block" />
          资产级别资金流向
        </h3>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
          {snapshots
            .sort((a, b) => Math.abs(b.netFlowPct) - Math.abs(a.netFlowPct))
            .map((asset) => {
              const pct = asset.netFlowPct;
              const bgColor = getHeatmapColor(pct);
              const intensity = getFlowIntensity(pct);

              return (
                <div
                  key={asset.symbol}
                  className="relative rounded-md overflow-hidden border border-border/30 p-2"
                  style={{
                    backgroundColor: bgColor,
                    opacity: 0.7 + intensity * 0.06,
                  }}
                >
                  <div className="text-xs font-mono font-bold text-white/90 truncate">
                    {asset.symbol.replace("-USD", "").replace(".HK", "").replace(".SS", "").replace(".SZ", "")}
                  </div>
                  <div className="text-xs text-white/70 truncate">{asset.name.split(" ")[0]}</div>
                  <div className={`text-xs font-mono font-semibold mt-1 ${pct >= 0 ? "text-emerald-200" : "text-red-200"}`}>
                    {formatPct(pct)}
                  </div>
                  <div className="text-xs text-white/60 font-mono">
                    {formatNetFlow(asset.netFlow)}
                  </div>
                </div>
              );
            })}
          {snapshots.length === 0 && (
            <div className="col-span-full text-center text-muted-foreground text-sm py-8">
              暂无资产数据，正在采集中...
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
