/**
 * 资金流向工具函数
 */

export const SECTOR_LABELS: Record<string, string> = {
  crypto: "加密货币",
  us_stock: "美股",
  hk_stock: "港股",
  cn_stock: "A股",
  forex: "外汇",
  precious_metals: "贵金属",
};

export const SECTOR_ICONS: Record<string, string> = {
  crypto: "₿",
  us_stock: "🇺🇸",
  hk_stock: "🇭🇰",
  cn_stock: "🇨🇳",
  forex: "💱",
  precious_metals: "🥇",
};

export const SECTOR_ORDER = ["crypto", "us_stock", "hk_stock", "cn_stock", "forex", "precious_metals"];

/**
 * 格式化资金流向金额（USD）
 */
export function formatNetFlow(value: number): string {
  const abs = Math.abs(value);
  const sign = value >= 0 ? "+" : "-";

  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(2)}K`;
  return `${sign}${abs.toFixed(2)}`;
}

/**
 * 格式化净流向百分比
 */
export function formatPct(value: number): string {
  const sign = value >= 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

/**
 * 根据净流向百分比获取强度等级（0-5）
 */
export function getFlowIntensity(pct: number): number {
  const abs = Math.abs(pct);
  if (abs >= 5) return 5;
  if (abs >= 3) return 4;
  if (abs >= 2) return 3;
  if (abs >= 1) return 2;
  if (abs >= 0.3) return 1;
  return 0;
}

/**
 * 根据净流向值获取颜色样式
 */
export function getFlowColor(pct: number): {
  text: string;
  bg: string;
  border: string;
  hex: string;
} {
  const intensity = getFlowIntensity(pct);
  const isInflow = pct >= 0;

  if (isInflow) {
    const greens = [
      { text: "text-emerald-400/60", bg: "bg-emerald-950/20", border: "border-emerald-800/30", hex: "#064e3b" },
      { text: "text-emerald-400", bg: "bg-emerald-950/40", border: "border-emerald-700/50", hex: "#065f46" },
      { text: "text-emerald-300", bg: "bg-emerald-900/50", border: "border-emerald-600/60", hex: "#047857" },
      { text: "text-emerald-200", bg: "bg-emerald-800/50", border: "border-emerald-500/70", hex: "#059669" },
      { text: "text-green-200", bg: "bg-green-700/60", border: "border-green-400/80", hex: "#10b981" },
      { text: "text-green-100", bg: "bg-green-600/70", border: "border-green-300/90", hex: "#34d399" },
    ];
    return greens[intensity]!;
  } else {
    const reds = [
      { text: "text-red-400/60", bg: "bg-red-950/20", border: "border-red-800/30", hex: "#450a0a" },
      { text: "text-red-400", bg: "bg-red-950/40", border: "border-red-700/50", hex: "#7f1d1d" },
      { text: "text-red-300", bg: "bg-red-900/50", border: "border-red-600/60", hex: "#991b1b" },
      { text: "text-red-200", bg: "bg-red-800/50", border: "border-red-500/70", hex: "#b91c1c" },
      { text: "text-rose-200", bg: "bg-rose-700/60", border: "border-rose-400/80", hex: "#ef4444" },
      { text: "text-rose-100", bg: "bg-rose-600/70", border: "border-rose-300/90", hex: "#f87171" },
    ];
    return reds[intensity]!;
  }
}

/**
 * 获取热力图颜色（用于 recharts）
 */
export function getHeatmapColor(pct: number): string {
  const intensity = Math.min(Math.abs(pct) / 5, 1); // 0-1
  if (pct > 0) {
    // 绿色渐变
    const r = Math.round(6 + intensity * 20);
    const g = Math.round(78 + intensity * 120);
    const b = Math.round(59 + intensity * 40);
    return `rgb(${r}, ${g}, ${b})`;
  } else {
    // 红色渐变
    const r = Math.round(69 + intensity * 120);
    const g = Math.round(10 + intensity * 20);
    const b = Math.round(10 + intensity * 10);
    return `rgb(${r}, ${g}, ${b})`;
  }
}

/**
 * 格式化时间戳
 */
export function formatTime(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "Asia/Shanghai",
  });
}

export function formatDate(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Shanghai",
  });
}
