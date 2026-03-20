import { useState } from "react";
import { trpc } from "@/lib/trpc";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";
import { SECTOR_LABELS, SECTOR_ORDER, formatNetFlow, formatDate } from "@/lib/flowUtils";
import { Button } from "@/components/ui/button";

const SECTOR_COLORS: Record<string, string> = {
  crypto: "#f59e0b",
  us_stock: "#3b82f6",
  hk_stock: "#8b5cf6",
  cn_stock: "#ef4444",
  forex: "#06b6d4",
  precious_metals: "#d97706",
};

const TIME_RANGES = [
  { label: "7天", days: 7 },
  { label: "14天", days: 14 },
  { label: "30天", days: 30 },
  { label: "60天", days: 60 },
];

export default function HistoryChart() {
  const [days, setDays] = useState(14);

  const { data: sectorHistory, isLoading } = trpc.market.sectorFlowHistory.useQuery({ days });

  // 构建图表数据：按日期合并各板块数据
  const chartData = (() => {
    if (!sectorHistory || sectorHistory.length === 0) return [];

    // 收集所有日期
    const allDates = new Set<string>();
    sectorHistory.forEach((s) => s.data.forEach((d) => allDates.add(d.date)));
    const sortedDates = Array.from(allDates).sort();

    // 构建每个日期的数据点
    return sortedDates.map((date) => {
      const point: Record<string, string | number> = { date };
      sectorHistory.forEach((s) => {
        const dayData = s.data.find((d) => d.date === date);
        point[s.sector] = dayData ? dayData.netFlow : 0;
      });
      return point;
    });
  })();

  const formatYAxis = (value: number) => {
    if (Math.abs(value) >= 1e9) return `${(value / 1e9).toFixed(1)}B`;
    if (Math.abs(value) >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
    return `${value.toFixed(0)}`;
  };

  const CustomTooltip = ({ active, payload, label }: {
    active?: boolean;
    payload?: Array<{ name: string; value: number; color: string }>;
    label?: string;
  }) => {
    if (!active || !payload || !label) return null;
    return (
      <div className="bg-card border border-border rounded-lg p-3 shadow-xl text-xs space-y-1">
        <div className="font-semibold text-foreground mb-2">{label}</div>
        {payload
          .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
          .map((entry) => (
            <div key={entry.name} className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-1.5">
                <div className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
                <span className="text-muted-foreground">{SECTOR_LABELS[entry.name] ?? entry.name}</span>
              </div>
              <span className={`font-mono font-semibold ${entry.value >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                {formatNetFlow(entry.value)}
              </span>
            </div>
          ))}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="bg-card border border-border rounded-lg p-4">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-primary inline-block" />
            板块资金流向历史趋势
          </h3>
          <div className="flex gap-1">
            {TIME_RANGES.map((range) => (
              <Button
                key={range.days}
                variant={days === range.days ? "default" : "outline"}
                size="sm"
                onClick={() => setDays(range.days)}
                className="text-xs h-7 px-2"
              >
                {range.label}
              </Button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <div className="h-64 flex items-center justify-center text-muted-foreground text-sm">
            加载中...
          </div>
        ) : chartData.length === 0 ? (
          <div className="h-64 flex items-center justify-center text-muted-foreground text-sm">
            暂无历史数据，数据采集中...
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={320}>
            <LineChart data={chartData} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="oklch(0.22 0.02 240)" />
              <XAxis
                dataKey="date"
                tick={{ fill: "oklch(0.55 0.02 220)", fontSize: 11 }}
                tickFormatter={(v) => v.slice(5)} // MM-DD
              />
              <YAxis
                tick={{ fill: "oklch(0.55 0.02 220)", fontSize: 11 }}
                tickFormatter={formatYAxis}
                width={60}
              />
              <ReferenceLine y={0} stroke="oklch(0.35 0.02 240)" strokeDasharray="4 4" />
              <Tooltip content={<CustomTooltip />} />
              <Legend
                formatter={(value) => (
                  <span style={{ color: "oklch(0.75 0.01 200)", fontSize: "11px" }}>
                    {SECTOR_LABELS[value] ?? value}
                  </span>
                )}
              />
              {SECTOR_ORDER.map((sector) => (
                <Line
                  key={sector}
                  type="monotone"
                  dataKey={sector}
                  stroke={SECTOR_COLORS[sector] ?? "#888"}
                  strokeWidth={1.5}
                  dot={false}
                  activeDot={{ r: 4 }}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* 各板块独立趋势 */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {SECTOR_ORDER.map((sector) => {
          const sectorData = sectorHistory?.find((s) => s.sector === sector);
          const data = sectorData?.data ?? [];
          const color = SECTOR_COLORS[sector] ?? "#888";

          return (
            <div key={sector} className="bg-card border border-border rounded-lg p-3">
              <div className="text-xs font-semibold text-foreground mb-2">
                {SECTOR_LABELS[sector]}
              </div>
              {data.length === 0 ? (
                <div className="h-20 flex items-center justify-center text-xs text-muted-foreground">
                  暂无数据
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={80}>
                  <LineChart data={data} margin={{ top: 2, right: 5, left: 0, bottom: 2 }}>
                    <ReferenceLine y={0} stroke="oklch(0.30 0.02 240)" />
                    <Line
                      type="monotone"
                      dataKey="netFlow"
                      stroke={color}
                      strokeWidth={1.5}
                      dot={false}
                    />
                    <Tooltip
                      formatter={(value: number) => [formatNetFlow(value), "净流向"]}
                      labelFormatter={(label) => label}
                      contentStyle={{
                        background: "oklch(0.14 0.015 240)",
                        border: "1px solid oklch(0.22 0.02 240)",
                        borderRadius: "6px",
                        fontSize: "11px",
                        color: "oklch(0.92 0.01 200)",
                      }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
