import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { Star, Trash2, ArrowLeft, Search } from "lucide-react";
import { Link } from "wouter";
import { getLoginUrl } from "@/const";
import { formatDateStr } from "@/lib/signals";

export default function WatchlistPage() {
  const { user, isAuthenticated } = useAuth();
  const [search, setSearch] = useState("");

  const { data: watchlist = [], refetch } = trpc.watchlist.list.useQuery(undefined, {
    enabled: isAuthenticated,
  });

  const removeMutation = trpc.watchlist.remove.useMutation({
    onSuccess: () => {
      toast.success("已从自选股移除");
      refetch();
    },
    onError: () => toast.error("操作失败"),
  });

  const filtered = watchlist.filter(
    (w) =>
      w.stockCode.includes(search) ||
      w.stockName.includes(search)
  );

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="text-center">需要登录</CardTitle>
          </CardHeader>
          <CardContent className="text-center space-y-4">
            <p className="text-muted-foreground">请登录后管理您的自选股</p>
            <Button asChild>
              <a href={getLoginUrl()}>登录</a>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="border-b border-border bg-card/50 backdrop-blur-sm sticky top-0 z-10">
        <div className="container py-4 flex items-center gap-4">
          <Link href="/">
            <Button variant="ghost" size="sm" className="gap-2">
              <ArrowLeft className="w-4 h-4" />
              返回
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <Star className="w-5 h-5 text-amber-400" />
            <h1 className="text-lg font-semibold">我的自选股</h1>
          </div>
          <Badge variant="secondary" className="ml-auto">
            {watchlist.length} 只
          </Badge>
        </div>
      </div>

      <div className="container py-6">
        {/* Search */}
        <div className="relative mb-6 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="搜索股票代码或名称..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>

        {filtered.length === 0 ? (
          <div className="text-center py-20 text-muted-foreground">
            <Star className="w-12 h-12 mx-auto mb-4 opacity-20" />
            <p className="text-lg">暂无自选股</p>
            <p className="text-sm mt-2">在信号列表中点击星标图标添加自选股</p>
            <Link href="/">
              <Button variant="outline" className="mt-4">
                去添加自选股
              </Button>
            </Link>
          </div>
        ) : (
          <div className="grid gap-3">
            {filtered.map((item) => (
              <Card key={item.id} className="hover:border-border/60 transition-colors">
                <CardContent className="py-4 flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div>
                      <span className="font-mono text-sm text-muted-foreground mr-3">
                        {item.stockCode}
                      </span>
                      <span className="font-medium">{item.stockName}</span>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      添加于 {formatDateStr(
                        new Date(item.createdAt).toISOString().slice(0, 10).replace(/-/g, "")
                      )}
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive hover:bg-destructive/10"
                    onClick={() => removeMutation.mutate({ stockCode: item.stockCode })}
                    disabled={removeMutation.isPending}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
