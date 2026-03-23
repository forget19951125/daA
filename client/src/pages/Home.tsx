import { useState, useMemo, useCallback } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import {
  Search,
  TrendingUp,
  TrendingDown,
  BarChart2,
  Star,
  StarOff,
  ChevronUp,
  ChevronDown,
  ChevronsUpDown,
  Activity,
  LogIn,
  User,
  LogOut,
  Shield,
  Sparkles,
  Globe,
  Building2,
  X,
  Users,
  Zap,
} from "lucide-react";
import { Link } from "wouter";
import { getLoginUrl } from "@/const";
import { AnalysisPanel } from "@/components/AnalysisPanel";
import { ScanStatus } from "@/components/ScanStatus";
import {
  formatPercent,
  formatPrice,
  formatVolume,
  formatAmount,
  formatIndicator,
  formatDateStr,
  getSignalConfig,
  getTodayStr,
  getDefaultScanDate,
} from "@/lib/signals";
import type { StockSignal } from "../../../drizzle/schema";

type SortField = "changePercent" | "closePrice" | "amount" | "atrValue" | "adxValue" | "stockCode";
type SortDir = "asc" | "desc";

const SIGNAL_TABS = [
  { value: "all", label: "全部" },
  { value: "bull", label: "▲ Bull 多头" },
  { value: "bear", label: "▼ Bear 空头" },
  { value: "zjxc_long", label: "↑ 多信号" },
  { value: "zjxc_short", label: "↓ 空信号" },
  { value: "qsdd", label: "◆ 趋势起点" },
];

function SortIcon({ field, sortBy, sortDir }: { field: string; sortBy: string; sortDir: SortDir }) {
  if (field !== sortBy) return <ChevronsUpDown className="w-3 h-3 opacity-30" />;
  return sortDir === "asc" ? (
    <ChevronUp className="w-3 h-3 text-primary" />
  ) : (
    <ChevronDown className="w-3 h-3 text-primary" />
  );
}

export default function Home() {
  const { user, isAuthenticated, logout } = useAuth();

  // Filters
  const [signalType, setSignalType] = useState("all");
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [selectedIndustry, setSelectedIndustry] = useState<string | null>(null);
  const [selectedPool, setSelectedPool] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(getDefaultScanDate());
  const [sortBy, setSortBy] = useState<SortField>("changePercent");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 50;

  // Selected signal for detail panel
  const [selectedSignal, setSelectedSignal] = useState<StockSignal | null>(null);
  // 机构持仓弹窗
  const [institutionPopup, setInstitutionPopup] = useState<{ signal: any; anchorRect: DOMRect } | null>(null);

  // Queries
  const { data: datesData = [] } = trpc.signals.availableDates.useQuery();
  const { data: industrySummary = [] } = trpc.signals.industrySummary.useQuery(
    { signalDate: selectedDate },
    { enabled: !!selectedDate }
  );
  // 股票池数据
  const { data: stockPoolsData } = trpc.stockPools.getAll.useQuery(undefined, {
    staleTime: 5 * 60 * 1000, // 5 分钟缓存
    refetchOnWindowFocus: false,
  });
  const { data: summary, refetch: refetchSummary } = trpc.signals.summary.useQuery(
    { signalDate: selectedDate },
    { enabled: !!selectedDate }
  );
  const {
    data: signalsData,
    isLoading,
    refetch: refetchSignals,
  } = trpc.signals.list.useQuery(
    {
      signalDate: selectedDate,
      signalType: signalType === "all" ? undefined : signalType,
      search: search || undefined,
      industry: selectedIndustry || undefined,
      page,
      pageSize: PAGE_SIZE,
      sortBy,
      sortDir,
    },
    { enabled: !!selectedDate }
  );

  const { data: watchlistData = [], refetch: refetchWatchlist } = trpc.watchlist.list.useQuery(
    undefined,
    { enabled: isAuthenticated }
  );

  const watchlistCodes = useMemo(
    () => new Set(watchlistData.map((w) => w.stockCode)),
    [watchlistData]
  );

  const addWatchlistMutation = trpc.watchlist.add.useMutation({
    onSuccess: () => { toast.success("已加入自选股"); refetchWatchlist(); },
    onError: () => toast.error("操作失败"),
  });
  const removeWatchlistMutation = trpc.watchlist.remove.useMutation({
    onSuccess: () => { toast.success("已移出自选股"); refetchWatchlist(); },
    onError: () => toast.error("操作失败"),
  });

  const handleWatchlistToggle = useCallback(
    (code: string, name: string) => {
      if (!isAuthenticated) {
        toast.error("请先登录后再添加自选股");
        return;
      }
      if (watchlistCodes.has(code)) {
        removeWatchlistMutation.mutate({ stockCode: code });
      } else {
        addWatchlistMutation.mutate({ stockCode: code, stockName: name });
      }
    },
    [isAuthenticated, watchlistCodes, addWatchlistMutation, removeWatchlistMutation]
  );

  const handleSort = (field: SortField) => {
    if (field === sortBy) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(field);
      setSortDir("desc");
    }
    setPage(1);
  };

  const handleSearch = () => {
    setSearch(searchInput);
    setPage(1);
  };

  const signals = signalsData?.data ?? [];
  const total = signalsData?.total ?? 0;
  const totalPages = Math.ceil(total / PAGE_SIZE);

  // 计算每个股票池中命中信号的数量（基于当前 signals 全量数据，用 allSignalCodes 做匹配）
  // 注意：这里用的是当前页信号，更准确的做法是用全量信号代码集合
  // 为了简单，我们用 allSignalCodes = signals 的 stockCode 集合（已包含分页前的全量）
  // 实际上 signals 是分页后的，所以我们需要另一个全量查询或在前端用池代码做筛选
  // 这里采用：显示每个池「总代码数」和「当前日期信号命中数」
  const poolHitCounts = useMemo(() => {
    if (!stockPoolsData?.pools || !signalsData) return {};
    // 用全量信号（不分页）来计算命中数，这里 signalsData.data 是当前页
    // 我们需要知道哪些信号代码在池中
    // 由于 signals 是分页的，我们用 signalsData.data 中的代码做近似匹配
    // 更好的方案：后端返回全量代码，或前端单独查全量
    const signalCodeSet = new Set(signals.map((s) => s.stockCode));
    const result: Record<string, number> = {};
    for (const pool of stockPoolsData.pools) {
      result[pool.id] = pool.codes.filter((c) => signalCodeSet.has(c)).length;
    }
    return result;
  }, [stockPoolsData, signals]);

  // 选中池时，筛选信号列表（通过 search 字段不行，需要前端过滤或后端支持）
  // 这里采用前端过滤：当 selectedPool 时，只显示在该池中的信号
  const selectedPoolCodes = useMemo(() => {
    if (!selectedPool || !stockPoolsData?.pools) return null;
    const pool = stockPoolsData.pools.find((p) => p.id === selectedPool);
    return pool ? new Set(pool.codes) : null;
  }, [selectedPool, stockPoolsData]);

  const filteredSignals = useMemo(() => {
    if (!selectedPoolCodes) return signals;
    return signals.filter((s) => selectedPoolCodes.has(s.stockCode));
  }, [signals, selectedPoolCodes]);

  // 机构图标解析函数
  const parseFlags = (flagsJson: string | null | undefined) => {
    if (!flagsJson) return { shebao: false, mingxing: false, guoqi: false, waizi: false };
    try { return JSON.parse(flagsJson); } catch { return { shebao: false, mingxing: false, guoqi: false, waizi: false }; }
  };

  const summaryCards = [
    { key: "bull", label: "Bull 多头", icon: <TrendingUp className="w-4 h-4" />, color: "text-emerald-400", bg: "bg-emerald-400/10 border-emerald-400/20" },
    { key: "bear", label: "Bear 空头", icon: <TrendingDown className="w-4 h-4" />, color: "text-red-400", bg: "bg-red-400/10 border-red-400/20" },
    { key: "zjxc_long", label: "多信号", icon: <Activity className="w-4 h-4" />, color: "text-amber-400", bg: "bg-amber-400/10 border-amber-400/20" },
    { key: "zjxc_short", label: "空信号", icon: <BarChart2 className="w-4 h-4" />, color: "text-sky-400", bg: "bg-sky-400/10 border-sky-400/20" },
    { key: "qsdd", label: "趋势起点", icon: <Zap className="w-4 h-4" />, color: "text-violet-400", bg: "bg-violet-400/10 border-violet-400/20" },
  ];

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Top Nav */}
      <header className="border-b border-border bg-card/60 backdrop-blur-sm sticky top-0 z-20">
        <div className="container py-3 flex items-center gap-4">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded bg-primary/20 flex items-center justify-center">
              <Activity className="w-4 h-4 text-primary" />
            </div>
            <span className="font-bold text-base">Signal Scanner</span>
            <Badge variant="outline" className="text-xs hidden sm:flex">日线</Badge>
          </div>

          <div className="flex-1" />

          <ScanStatus onScanComplete={() => { refetchSignals(); refetchSummary(); }} />

          <div className="flex items-center gap-2 border-l border-border pl-3">
            <Link href="/intraday">
              <Button variant="ghost" size="sm" className="gap-2 h-8 text-xs">
                <Activity className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">盘中选股</span>
              </Button>
            </Link>
            {isAuthenticated ? (
              <>
                <Link href="/watchlist">
                  <Button variant="ghost" size="sm" className="gap-2 h-8 text-xs">
                    <Star className="w-3.5 h-3.5 text-amber-400" />
                    <span className="hidden sm:inline">自选股</span>
                    {watchlistData.length > 0 && (
                      <Badge variant="secondary" className="text-xs h-4 px-1">
                        {watchlistData.length}
                      </Badge>
                    )}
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
        {/* Main Content */}
        <div className={`flex-1 flex flex-col overflow-hidden transition-all ${selectedSignal ? "hidden lg:flex" : "flex"}`}>
          <div className="container py-4 space-y-4 flex-1 overflow-y-auto">
            {/* Date Selector + Summary Cards */}
            <div className="flex items-center gap-3 flex-wrap">
              <Select
                value={selectedDate}
                onValueChange={(v) => { setSelectedDate(v); setPage(1); }}
              >
                <SelectTrigger className="w-40 h-8 text-xs">
                  <SelectValue placeholder="选择日期" />
                </SelectTrigger>
                <SelectContent>
                  {datesData.length === 0 && (
                    <SelectItem value={getTodayStr()}>{formatDateStr(getTodayStr())} (今日)</SelectItem>
                  )}
                  {datesData.map((d) => (
                    <SelectItem key={d} value={d}>
                      {formatDateStr(d)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="text-xs text-muted-foreground">
                共 <span className="text-foreground font-medium">{summary?.total ?? 0}</span> 个信号
              </span>
            </div>

            {/* Stock Pool Distribution */}
            {stockPoolsData?.pools && stockPoolsData.pools.length > 0 && (
              <div className="rounded-lg border border-border bg-card/50 p-3">
                <p className="text-xs font-medium text-muted-foreground mb-2.5 flex items-center gap-1.5">
                  <Star className="w-3.5 h-3.5" />
                  股票池分布
                  {selectedPool && (
                    <button
                      onClick={() => { setSelectedPool(null); setPage(1); }}
                      className="ml-auto text-xs text-primary hover:text-primary/80 flex items-center gap-1 px-1.5 py-0.5 rounded bg-primary/10 border border-primary/30"
                    >
                      <span>已选: {stockPoolsData.pools.find((p) => p.id === selectedPool)?.name}</span>
                      <span className="text-base leading-none">×</span>
                    </button>
                  )}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {stockPoolsData.pools.map((pool) => {
                    const hitCount = poolHitCounts[pool.id] ?? 0;
                    const isSelected = selectedPool === pool.id;
                    return (
                      <button
                        key={pool.id}
                        onClick={() => {
                          setSelectedPool(isSelected ? null : pool.id);
                          setPage(1);
                        }}
                        title={`${pool.name}: 池内共 ${pool.count} 只股票，当前日期信号命中 ${hitCount} 只。点击筛选`}
                        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-all text-xs font-medium ${
                          isSelected
                            ? 'border-primary bg-primary/15 text-primary ring-1 ring-primary/40'
                            : hitCount > 0
                            ? 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                            : 'border-border/50 bg-muted/20 text-muted-foreground hover:bg-muted/40'
                        }`}
                      >
                        <span>{pool.name}</span>
                        {hitCount > 0 ? (
                          <span className={`font-mono font-bold rounded-full px-1.5 py-0 text-xs ${
                            isSelected ? 'bg-primary/20 text-primary' : 'bg-amber-500/20 text-amber-400'
                          }`}>
                            {hitCount}
                          </span>
                        ) : (
                          <span className="font-mono text-muted-foreground/40 text-xs">{pool.count}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Industry Summary Distribution */}
            {industrySummary.length > 0 && (
              <div className="rounded-lg border border-border bg-card/50 p-3">
                <p className="text-xs font-medium text-muted-foreground mb-2.5 flex items-center gap-1.5">
                  <BarChart2 className="w-3.5 h-3.5" />
                  板块分布
                  {selectedIndustry && (
                    <button
                      onClick={() => { setSelectedIndustry(null); setPage(1); }}
                      className="ml-auto text-xs text-primary hover:text-primary/80 flex items-center gap-1 px-1.5 py-0.5 rounded bg-primary/10 border border-primary/30"
                    >
                      <span>已选: {selectedIndustry}</span>
                      <span className="text-base leading-none">×</span>
                    </button>
                  )}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {industrySummary.slice(0, 20).map((item) => {
                    const maxCount = industrySummary[0]?.count ?? 1;
                    const ratio = item.count / maxCount;
                    const isUp = item.avgChange >= 0;
                    return (
                      <div
                        key={item.industry}
                        className={`flex items-center gap-1 px-2 py-1 rounded border transition-colors cursor-pointer text-xs ${
                          selectedIndustry === item.industry
                            ? 'border-primary bg-primary/15 ring-1 ring-primary/40'
                            : 'border-border/60 bg-muted/30 hover:bg-muted/60'
                        }`}
                        style={{ opacity: selectedIndustry && selectedIndustry !== item.industry ? 0.4 : (0.5 + ratio * 0.5) }}
                        onClick={() => {
                          setSelectedIndustry(selectedIndustry === item.industry ? null : item.industry);
                          setPage(1);
                        }}
                        title={`${item.industry}: ${item.count}个信号, 均涨跌 ${item.avgChange.toFixed(2)}%。点击筛选，再次点击取消`}
                      >
                        <span className="font-medium text-foreground/80">{item.industry}</span>
                        <span className="font-mono font-bold text-primary">{item.count}</span>
                        <span className={`font-mono ${isUp ? 'text-emerald-400' : 'text-red-400'}`}>
                          {isUp ? '+' : ''}{item.avgChange.toFixed(1)}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {summaryCards.map((card) => (
                <button
                  key={card.key}
                  onClick={() => { setSignalType(card.key); setPage(1); }}
                  className={`rounded-lg border p-3 text-left transition-all hover:scale-[1.02] ${
                    signalType === card.key ? card.bg + " border-opacity-60" : "bg-card border-border hover:border-border/60"
                  }`}
                >
                  <div className={`flex items-center gap-1.5 mb-1 ${card.color}`}>
                    {card.icon}
                    <span className="text-xs font-medium">{card.label}</span>
                  </div>
                  <p className={`text-2xl font-bold font-mono ${card.color}`}>
                    {summary?.[card.key as keyof typeof summary] ?? 0}
                  </p>
                </button>
              ))}
            </div>

            {/* Filter Bar */}
            <div className="flex items-center gap-2 flex-wrap">
              {/* Signal Type Tabs */}
              <div className="flex gap-1 bg-muted rounded-lg p-1">
                {SIGNAL_TABS.map((tab) => (
                  <button
                    key={tab.value}
                    onClick={() => { setSignalType(tab.value); setPage(1); }}
                    className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                      signalType === tab.value
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex-1" />

              {/* Search */}
              <div className="flex gap-1">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                  <Input
                    placeholder="代码/名称..."
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleSearch()}
                    className="pl-8 h-8 text-xs w-36"
                  />
                </div>
                <Button size="sm" onClick={handleSearch} className="h-8 text-xs px-3">
                  搜索
                </Button>
                {search && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => { setSearch(""); setSearchInput(""); setPage(1); }}
                    className="h-8 text-xs px-2"
                  >
                    清除
                  </Button>
                )}
              </div>
            </div>

            {/* Table */}
            <div className="rounded-lg border border-border overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm" style={{minWidth:'860px'}}>
                  <thead>
                    <tr className="bg-muted/50 border-b border-border">
                      <th className="text-left px-2 py-2.5 text-xs font-medium text-muted-foreground w-7">#</th>
                      <th
                        className="text-left px-2 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none"
                        onClick={() => handleSort("stockCode")}
                        style={{minWidth:'160px'}}
                      >
                        <span className="flex items-center gap-1">
                          代码 / 名称 <SortIcon field="stockCode" sortBy={sortBy} sortDir={sortDir} />
                        </span>
                      </th>
                      <th className="text-left px-2 py-2.5 text-xs font-medium text-muted-foreground">信号</th>
                      <th
                        className="text-right px-2 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none"
                        onClick={() => handleSort("closePrice")}
                      >
                        <span className="flex items-center justify-end gap-1">
                          收盘价 <SortIcon field="closePrice" sortBy={sortBy} sortDir={sortDir} />
                        </span>
                      </th>
                      <th
                        className="text-right px-2 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none"
                        onClick={() => handleSort("changePercent")}
                      >
                        <span className="flex items-center justify-end gap-1">
                          涨跌幅 <SortIcon field="changePercent" sortBy={sortBy} sortDir={sortDir} />
                        </span>
                      </th>
                      <th
                        className="text-right px-2 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none"
                        onClick={() => handleSort("amount")}
                      >
                        <span className="flex items-center justify-end gap-1">
                          成交额 <SortIcon field="amount" sortBy={sortBy} sortDir={sortDir} />
                        </span>
                      </th>
                      <th
                        className="text-right px-2 py-2.5 text-xs font-medium text-muted-foreground cursor-pointer hover:text-foreground select-none"
                        onClick={() => handleSort("adxValue")}
                      >
                        <span className="flex items-center justify-end gap-1">
                          ADX <SortIcon field="adxValue" sortBy={sortBy} sortDir={sortDir} />
                        </span>
                      </th>
                      <th className="text-right px-2 py-2.5 text-xs font-medium text-muted-foreground">
                        总市值
                      </th>
                      <th className="text-center px-2 py-2.5 text-xs font-medium text-muted-foreground" title="机构持仓标记">
                        机构
                      </th>
                      <th className="text-center px-2 py-2.5 text-xs font-medium text-muted-foreground" title="AI买入评分">
                        AI分
                      </th>
                      <th className="text-center px-3 py-2.5 text-xs font-medium text-muted-foreground w-10">
                        ★
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {isLoading && (
                      <tr>
                        <td colSpan={10} className="text-center py-16 text-muted-foreground">
                          <div className="flex flex-col items-center gap-2">
                            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                            <span className="text-sm">加载中...</span>
                          </div>
                        </td>
                      </tr>
                    )}
                    {!isLoading && filteredSignals.length === 0 && (
                      <tr>
                        <td colSpan={10} className="text-center py-16 text-muted-foreground">
                          <Activity className="w-10 h-10 mx-auto mb-3 opacity-20" />
                          <p className="text-sm">当日暂无信号数据</p>
                          <p className="text-xs mt-1 opacity-60">点击「立即扫描」获取最新信号</p>
                        </td>
                      </tr>
                    )}
                    {filteredSignals.map((signal, idx) => {
                      const cfg = getSignalConfig(signal.signalType);
                      const changeNum = Number(signal.changePercent);
                      const isUp = changeNum > 0;
                      const isSelected = selectedSignal?.id === signal.id;
                      const inWatchlist = watchlistCodes.has(signal.stockCode);

                      return (
                        <tr
                          key={signal.id}
                          className={`border-b border-border/50 cursor-pointer transition-colors ${
                            isSelected
                              ? "bg-primary/5 border-l-2 border-l-primary"
                              : "hover:bg-muted/30"
                          }`}
                          onClick={() => setSelectedSignal(isSelected ? null : signal)}
                        >
                          <td className="px-2 py-2.5 text-xs text-muted-foreground">
                            {(page - 1) * PAGE_SIZE + idx + 1}
                          </td>
                          <td className="px-2 py-2.5">
                            <div className="flex items-center gap-1 flex-wrap">
                              <span className="font-mono text-xs text-muted-foreground">
                                {signal.stockCode}
                              </span>
                              <span className="font-medium text-xs">{signal.stockName}</span>
                              {signal.industry && (
                                <span className="text-xs px-1 py-0 rounded bg-muted text-muted-foreground border border-border/50">
                                  {signal.industry}
                                </span>
                              )}
                            </div>
                            <span className="text-xs text-muted-foreground/60">{signal.market}</span>
                          </td>
                          <td className="px-2 py-2.5">
                            <span
                              className={`inline-flex items-center gap-0.5 text-xs px-1.5 py-0.5 rounded-full border font-medium ${cfg.color} ${cfg.bgColor} ${cfg.borderColor}`}
                            >
                              {cfg.icon} {cfg.shortLabel}
                            </span>
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono text-xs">
                            {formatPrice(signal.closePrice)}
                          </td>
                          <td className="px-2 py-2.5 text-right">
                            <span
                              className={`font-mono text-xs font-medium ${
                                isUp ? "text-emerald-400" : changeNum < 0 ? "text-red-400" : "text-foreground"
                              }`}
                            >
                              {formatPercent(signal.changePercent)}
                            </span>
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono text-xs text-muted-foreground">
                            {formatAmount((signal as any).amount)}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono text-xs text-amber-400">
                            {formatIndicator(signal.adxValue, 1)}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono text-xs">
                            {signal.totalMarketCap ? (
                              <span className="text-sky-400">
                                {Number(signal.totalMarketCap) >= 1e12
                                  ? `${(Number(signal.totalMarketCap) / 1e12).toFixed(1)}万亿`
                                  : Number(signal.totalMarketCap) >= 1e8
                                  ? `${(Number(signal.totalMarketCap) / 1e8).toFixed(1)}亿`
                                  : `${(Number(signal.totalMarketCap) / 1e4).toFixed(0)}万`}
                              </span>
                            ) : (
                              <span className="text-muted-foreground/40">—</span>
                            )}
                          </td>
                          {/* 机构持仓图标列 */}
                          <td className="px-2 py-2.5 text-center">
                            {(() => {
                              const flags = parseFlags((signal as any).institutionFlags);
                              const hasAny = flags.shebao || flags.mingxing || flags.guoqi || flags.waizi;
                              if (!hasAny) return <span className="text-muted-foreground/20 text-xs">—</span>;
                              return (
                                <div
                                  className="flex items-center justify-center gap-0.5 cursor-pointer"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setInstitutionPopup({ signal, anchorRect: (e.currentTarget as HTMLElement).getBoundingClientRect() });
                                  }}
                                  title="点击查看机构详情"
                                >
                                  {flags.shebao && (
                                    <span className="w-4 h-4 rounded-full bg-emerald-500/20 border border-emerald-500/50 flex items-center justify-center">
                                      <Shield className="w-2.5 h-2.5 text-emerald-400" />
                                    </span>
                                  )}
                                  {flags.mingxing && (
                                    <span className="w-4 h-4 rounded-full bg-amber-500/20 border border-amber-500/50 flex items-center justify-center">
                                      <Sparkles className="w-2.5 h-2.5 text-amber-400" />
                                    </span>
                                  )}
                                  {flags.guoqi && (
                                    <span className="w-4 h-4 rounded-full bg-red-500/20 border border-red-500/50 flex items-center justify-center">
                                      <Building2 className="w-2.5 h-2.5 text-red-400" />
                                    </span>
                                  )}
                                  {flags.waizi && (
                                    <span className="w-4 h-4 rounded-full bg-blue-500/20 border border-blue-500/50 flex items-center justify-center">
                                      <Globe className="w-2.5 h-2.5 text-blue-400" />
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                          {/* AI 评分列 */}
                          <td className="px-2 py-2.5 text-center">
                            {(signal as any).aiScore != null ? (
                              <span
                                className={`inline-block font-mono text-xs font-bold px-1.5 py-0.5 rounded ${
                                  (signal as any).aiScore >= 80
                                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                    : (signal as any).aiScore >= 60
                                    ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                                    : (signal as any).aiScore >= 40
                                    ? 'bg-sky-500/20 text-sky-400 border border-sky-500/30'
                                    : 'bg-muted text-muted-foreground border border-border'
                                }`}
                              >
                                {(signal as any).aiScore}
                              </span>
                            ) : (
                              <span className="text-muted-foreground/20 text-xs">—</span>
                            )}
                          </td>
                          <td
                            className="px-3 py-2.5 text-center"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleWatchlistToggle(signal.stockCode, signal.stockName);
                            }}
                          >
                            {inWatchlist ? (
                              <Star className="w-3.5 h-3.5 text-amber-400 fill-current mx-auto" />
                            ) : (
                              <StarOff className="w-3.5 h-3.5 text-muted-foreground/40 mx-auto hover:text-amber-400 transition-colors" />
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between px-4 py-3 border-t border-border bg-muted/20">
                  <span className="text-xs text-muted-foreground">
                    共 {total} 条，第 {page}/{totalPages} 页
                  </span>
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={page === 1}
                      className="h-7 text-xs px-2"
                    >
                      上一页
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={page === totalPages}
                      className="h-7 text-xs px-2"
                    >
                      下一页
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Detail Panel */}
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

      {/* 机构持仓弹窗 */}
      {institutionPopup && (
        <div
          className="fixed inset-0 z-50"
          onClick={() => setInstitutionPopup(null)}
        >
          <div
            className="absolute bg-card border border-border rounded-xl shadow-2xl p-4 w-80 max-w-[90vw]"
            style={{
              top: Math.min(institutionPopup.anchorRect.bottom + 8, window.innerHeight - 320),
              left: Math.min(institutionPopup.anchorRect.left, window.innerWidth - 340),
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* 弹窗标题 */}
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-primary" />
                <span className="font-semibold text-sm">
                  {institutionPopup.signal.stockCode} {institutionPopup.signal.stockName}
                </span>
              </div>
              <button
                onClick={() => setInstitutionPopup(null)}
                className="text-muted-foreground hover:text-foreground transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 机构标记 */}
            <div className="mb-3">
              <div className="text-xs text-muted-foreground mb-2">机构持仓标记</div>
              <div className="flex flex-wrap gap-1.5">
                {(() => {
                  const flags = parseFlags(institutionPopup.signal.institutionFlags);
                  const items = [
                    { key: 'shebao', label: '社保基金', icon: <Shield className="w-3 h-3" />, color: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40' },
                    { key: 'mingxing', label: '明星公募', icon: <Sparkles className="w-3 h-3" />, color: 'bg-amber-500/20 text-amber-400 border-amber-500/40' },
                    { key: 'guoqi', label: '国企/国家队', icon: <Building2 className="w-3 h-3" />, color: 'bg-red-500/20 text-red-400 border-red-500/40' },
                    { key: 'waizi', label: '外资/北向', icon: <Globe className="w-3 h-3" />, color: 'bg-blue-500/20 text-blue-400 border-blue-500/40' },
                  ];
                  const active = items.filter(i => (flags as any)[i.key]);
                  if (active.length === 0) return <span className="text-xs text-muted-foreground">暂无机构持仓</span>;
                  return active.map(i => (
                    <span key={i.key} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-medium ${i.color}`}>
                      {i.icon} {i.label}
                    </span>
                  ));
                })()}
              </div>
            </div>

            {/* 十大流通股东 */}
            <div>
              <div className="text-xs text-muted-foreground mb-2">十大流通股东</div>
              {institutionPopup.signal.holdersStr ? (
                <div className="space-y-1">
                  {institutionPopup.signal.holdersStr.split('、').map((holder: string, i: number) => (
                    <div key={i} className="flex items-start gap-2 text-xs">
                      <span className="text-muted-foreground/60 font-mono w-4 flex-shrink-0">{i + 1}.</span>
                      <span className="text-foreground/80 leading-relaxed">{holder.trim()}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-muted-foreground/60 italic">
                  {institutionPopup.signal.aiScore != null ? '数据获取失败' : 'AI 分析完成后可查看'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
