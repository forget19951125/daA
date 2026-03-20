import { SECTOR_LABELS, formatNetFlow, formatPct } from "@/lib/flowUtils";
import { AlertTriangle, TrendingUp, TrendingDown } from "lucide-react";
import { Badge } from "@/components/ui/badge";

interface Alert {
  id: number;
  symbol: string;
  sector: string;
  alertType: string;
  netFlow: number;
  netFlowPct: number;
  createdAt: Date;
}

interface AlertPanelProps {
  alerts: Alert[];
}

export default function AlertPanel({ alerts }: AlertPanelProps) {
  if (alerts.length === 0) {
    return (
      <div className="bg-card border border-border rounded-lg p-8 text-center">
        <AlertTriangle className="w-8 h-8 text-muted-foreground mx-auto mb-3" />
        <p className="text-muted-foreground text-sm">暂无异常资金流向预警</p>
        <p className="text-muted-foreground/60 text-xs mt-1">
          当某板块净流向变化超过 ±3% 时将自动触发预警
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="bg-card border border-border rounded-lg p-4">
        <h3 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400" />
          异常资金流向预警记录
          <Badge className="ml-auto text-xs bg-amber-500/20 text-amber-400 border-amber-500/30">
            {alerts.length} 条
          </Badge>
        </h3>

        <div className="space-y-2">
          {alerts.map((alert) => {
            const isInflow = alert.alertType === "large_inflow";
            return (
              <div
                key={alert.id}
                className={`
                  flex items-start gap-3 p-3 rounded-lg border transition-colors
                  ${isInflow
                    ? "bg-emerald-950/30 border-emerald-800/40"
                    : "bg-red-950/30 border-red-800/40"
                  }
                `}
              >
                {/* 图标 */}
                <div className={`mt-0.5 ${isInflow ? "text-emerald-400" : "text-red-400"}`}>
                  {isInflow ? (
                    <TrendingUp className="w-4 h-4" />
                  ) : (
                    <TrendingDown className="w-4 h-4" />
                  )}
                </div>

                {/* 内容 */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-sm text-foreground">
                      {alert.symbol}
                    </span>
                    <Badge
                      variant="outline"
                      className={`text-xs ${isInflow ? "border-emerald-700/50 text-emerald-400" : "border-red-700/50 text-red-400"}`}
                    >
                      {SECTOR_LABELS[alert.sector] ?? alert.sector}
                    </Badge>
                    <Badge
                      className={`text-xs ${isInflow ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30" : "bg-red-500/20 text-red-300 border-red-500/30"}`}
                    >
                      {isInflow ? "大额净流入" : "大额净流出"}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-4 mt-1">
                    <span className={`text-sm font-mono font-bold ${isInflow ? "text-emerald-300" : "text-red-300"}`}>
                      {formatNetFlow(alert.netFlow)}
                    </span>
                    <span className={`text-xs font-mono ${isInflow ? "text-emerald-400" : "text-red-400"}`}>
                      {formatPct(alert.netFlowPct)}
                    </span>
                  </div>
                </div>

                {/* 时间 */}
                <div className="text-xs text-muted-foreground flex-shrink-0">
                  {new Date(alert.createdAt).toLocaleString("zh-CN", {
                    month: "2-digit",
                    day: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: "Asia/Shanghai",
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 预警说明 */}
      <div className="bg-card border border-border rounded-lg p-4">
        <h4 className="text-xs font-semibold text-muted-foreground mb-2">预警规则说明</h4>
        <div className="text-xs text-muted-foreground space-y-1">
          <p>• 当某资产的净流向百分比变化超过 <span className="text-foreground font-mono">±3%</span> 时触发预警</p>
          <p>• 预警触发后将自动推送通知给项目所有者</p>
          <p>• 净流向计算：<span className="text-foreground font-mono">(收盘 - 开盘) / 开盘 × 成交规模</span>，正值=净流入，负值=净流出</p>
          <p>• 数据来源：Yahoo Finance，每 5 分钟更新一次</p>
        </div>
      </div>
    </div>
  );
}
