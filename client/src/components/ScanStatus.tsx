import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { RefreshCw, Play, CheckCircle, AlertCircle, Loader2, Clock, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useState, useEffect, useRef } from "react";
import { getTodayStr } from "@/lib/signals";

interface ScanStatusProps {
  onScanComplete?: () => void;
}

export function ScanStatus({ onScanComplete }: ScanStatusProps) {
  const [jobId, setJobId] = useState<number | null>(null);

  // 页面加载时立即查询最新任务状态（无需等待用户点击）
  const { data: latestJob, refetch: refetchJob } = trpc.scan.status.useQuery(
    { jobId: jobId ?? undefined },
    {
      // 若任务正在运行或等待中，每 3 秒轮询一次；否则不轮询
      refetchInterval: (query) => {
        const s = query.state.data?.status;
        return s === "running" || s === "pending" ? 3000 : false;
      },
      // 页面加载时立即获取一次
      refetchOnMount: true,
    }
  );

  const resetMutation = trpc.scan.reset.useMutation({
    onSuccess: () => {
      setJobId(null);
      refetchJob();
      toast.success("扫描任务已重置，可重新启动");
    },
    onError: () => toast.error("重置失败，请刷新页面"),
  });

  const triggerMutation = trpc.scan.trigger.useMutation({
    onSuccess: (data) => {
      if (data.status === "already_running") {
        // 已有任务在运行，切换到该任务的 jobId 并开始轮询
        const safeJobId = data.jobId && Number.isFinite(data.jobId) && data.jobId > 0 ? data.jobId : null;
        setJobId(safeJobId);
        toast.info(`已有扫描任务正在进行中 (${data.scanDate})，请等待完成`);
      } else {
        // 新任务启动成功
        const safeJobId = data.jobId && Number.isFinite(data.jobId) && data.jobId > 0 ? data.jobId : null;
        setJobId(safeJobId);
        toast.success(`扫描任务已启动 (${data.scanDate})`);
      }
    },
    onError: (err) => toast.error(err.message || "启动扫描失败"),
  });

  // 任务完成或失败时通知（用 ref 记录上一次 status，避免页面加载时重复 toast）
  const prevStatusRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevStatusRef.current;
    const curr = latestJob?.status ?? null;
    if (prev !== null && prev !== curr) {
      if (curr === "completed") {
        toast.success(`扫描完成！发现 ${latestJob?.signalsFound ?? 0} 个信号`);
        onScanComplete?.();
      } else if (curr === "failed") {
        const errMsg = latestJob?.errorMsg ?? "未知错误";
        toast.error(`扫描失败: ${errMsg.slice(0, 80)}`);
      }
    }
    prevStatusRef.current = curr;
  }, [latestJob?.status]);  // eslint-disable-line react-hooks/exhaustive-deps

  const handleTrigger = () => {
    // 不传 scanDate，让后端根据北京时间自动判断（16:00 前→前一交易日，16:00 后→今天）
    triggerMutation.mutate({});
  };

  const status = latestJob?.status ?? null;
  const isActive = status === "running" || status === "pending";

  const progress =
    latestJob && latestJob.totalStocks && latestJob.totalStocks > 0
      ? Math.round((latestJob.processedStocks! / latestJob.totalStocks) * 100)
      : 0;

  const statusConfig = {
    pending: { icon: <Clock className="w-3 h-3" />, label: "等待中", color: "text-amber-400" },
    running: { icon: <Loader2 className="w-3 h-3 animate-spin" />, label: "扫描中", color: "text-blue-400" },
    completed: { icon: <CheckCircle className="w-3 h-3" />, label: "已完成", color: "text-emerald-400" },
    failed: { icon: <AlertCircle className="w-3 h-3" />, label: "失败", color: "text-red-400" },
  };

  const cfg = status ? statusConfig[status] : null;

  return (
    <div className="flex items-center gap-3 flex-wrap">
      {/* Status Badge */}
      {latestJob && cfg && (
        <div className={`flex items-center gap-1.5 text-xs ${cfg.color}`}>
          {cfg.icon}
          <span>{cfg.label}</span>
          {status === "running" && latestJob.totalStocks ? (
            <span className="text-muted-foreground">
              ({latestJob.processedStocks}/{latestJob.totalStocks})
            </span>
          ) : null}
          {status === "completed" && (
            <span className="text-muted-foreground">
              · {latestJob.signalsFound} 个信号 · {latestJob.scanDate}
            </span>
          )}
          {status === "failed" && latestJob.errorMsg && (
            <span className="text-muted-foreground truncate max-w-[160px]" title={latestJob.errorMsg}>
              · {latestJob.errorMsg.slice(0, 30)}
            </span>
          )}
        </div>
      )}

      {/* Progress bar — 运行中且有总数时显示 */}
      {isActive && latestJob?.totalStocks ? (
        <div className="flex items-center gap-2">
          <Progress value={progress} className="w-28 h-1.5" />
          <span className="text-xs text-muted-foreground">{progress}%</span>
        </div>
      ) : null}

      {/* 重置按钮 — 任务 failed、running 或 pending 时显示 */}
      {(status === "failed" || isActive) && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => resetMutation.mutate()}
          disabled={resetMutation.isPending}
          className="gap-1.5 h-7 text-xs text-red-400 hover:text-red-300"
          title={isActive ? "中止扫描并重置，可重新启动" : "重置失败的扫描任务"}
        >
          <RotateCcw className="w-3 h-3" />
          重置
        </Button>
      )}

      {/* Trigger button — running 或 pending 时禁用 */}
      <Button
        size="sm"
        variant="outline"
        onClick={handleTrigger}
        disabled={triggerMutation.isPending || isActive}
        className="gap-2 h-7 text-xs"
        title={isActive ? "扫描任务进行中，请等待完成" : "启动全市场扫描"}
      >
        {triggerMutation.isPending || isActive ? (
          <Loader2 className="w-3 h-3 animate-spin" />
        ) : (
          <Play className="w-3 h-3" />
        )}
        {isActive ? "扫描中..." : "立即扫描"}
      </Button>

      {/* Refresh */}
      <Button
        size="sm"
        variant="ghost"
        onClick={() => refetchJob()}
        className="h-7 w-7 p-0"
        title="刷新状态"
      >
        <RefreshCw className="w-3 h-3" />
      </Button>
    </div>
  );
}
