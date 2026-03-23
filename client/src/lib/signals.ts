export type SignalType = "bull" | "bear" | "zjxc_long" | "zjxc_short" | "qsdd" | "all";

export const SIGNAL_CONFIG: Record<
  string,
  { label: string; shortLabel: string; color: string; bgColor: string; borderColor: string; icon: string }
> = {
  bull: {
    label: "超级趋势多头",
    shortLabel: "Bull",
    color: "text-emerald-400",
    bgColor: "bg-emerald-400/10",
    borderColor: "border-emerald-400/30",
    icon: "▲",
  },
  bear: {
    label: "超级趋势空头",
    shortLabel: "Bear",
    color: "text-red-400",
    bgColor: "bg-red-400/10",
    borderColor: "border-red-400/30",
    icon: "▼",
  },
  zjxc_long: {
    label: "多信号",
    shortLabel: "多信号",
    color: "text-amber-400",
    bgColor: "bg-amber-400/10",
    borderColor: "border-amber-400/30",
    icon: "多",
  },
  zjxc_short: {
    label: "空信号",
    shortLabel: "空信号",
    color: "text-sky-400",
    bgColor: "bg-sky-400/10",
    borderColor: "border-sky-400/30",
    icon: "空",
  },
  qsdd: {
    label: "趋势起点",
    shortLabel: "趋势起点",
    color: "text-violet-400",
    bgColor: "bg-violet-400/10",
    borderColor: "border-violet-400/30",
    icon: "起",
  },
  panzhong: {
    label: "盘中信号",
    shortLabel: "盘中",
    color: "text-amber-400",
    bgColor: "bg-amber-400/10",
    borderColor: "border-amber-400/30",
    icon: "◆",
  },
};

export function getSignalConfig(type: string) {
  return SIGNAL_CONFIG[type] ?? {
    label: type,
    shortLabel: type,
    color: "text-muted-foreground",
    bgColor: "bg-muted",
    borderColor: "border-border",
    icon: "•",
  };
}

export function formatPercent(val: number | string | null | undefined): string {
  if (val == null) return "—";
  const n = Number(val);
  if (isNaN(n)) return "—";
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(2)}%`;
}

export function formatPrice(val: number | string | null | undefined): string {
  if (val == null) return "—";
  const n = Number(val);
  if (isNaN(n)) return "—";
  return n.toFixed(2);
}

export function formatVolume(val: number | string | null | undefined): string {
  if (val == null) return "—";
  const n = Number(val);
  if (isNaN(n)) return "—";
  if (n >= 100000000) return `${(n / 100000000).toFixed(1)}亿`;
  if (n >= 10000) return `${(n / 10000).toFixed(0)}万`;
  return String(n);
}

/** 成交额格式化（元 → 亿/万） */
export function formatAmount(val: number | string | null | undefined): string {
  if (val == null) return "—";
  const n = Number(val);
  if (isNaN(n) || n === 0) return "—";
  if (n >= 1e8) return `${(n / 1e8).toFixed(2)}亿`;
  if (n >= 1e4) return `${(n / 1e4).toFixed(0)}万`;
  return `${n.toFixed(0)}元`;
}

export function formatIndicator(val: number | string | null | undefined, decimals = 2): string {
  if (val == null) return "—";
  const n = Number(val);
  if (isNaN(n)) return "—";
  return n.toFixed(decimals);
}

export function getTodayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * 获取默认扫描日期：北京时间 15:10 前用前一交易日，15:10 后用今天
 * 与后端 getScanDate() 逻辑保持一致
 */
export function getDefaultScanDate(): string {
  const now = new Date();
  const bjTime = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const hours = bjTime.getUTCHours();
  const minutes = bjTime.getUTCMinutes();
  // 15:10 后数据可用
  const isAfterClose = hours > 15 || (hours === 15 && minutes >= 10);

  if (isAfterClose) {
    return getTodayStr();
  }

  // 前一交易日（跳过周末）
  const prev = new Date(now);
  prev.setUTCDate(prev.getUTCDate() - 1);
  // 如果是周日(0)，再往前一天到周六，再往前到周五
  const dow = prev.getUTCDay();
  if (dow === 0) prev.setUTCDate(prev.getUTCDate() - 2); // 周日 → 周五
  else if (dow === 6) prev.setUTCDate(prev.getUTCDate() - 1); // 周六 → 周五

  return `${prev.getUTCFullYear()}${String(prev.getUTCMonth() + 1).padStart(2, "0")}${String(prev.getUTCDate()).padStart(2, "0")}`;
}

export function formatDateStr(s: string): string {
  if (!s || s.length !== 8) return s;
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}
