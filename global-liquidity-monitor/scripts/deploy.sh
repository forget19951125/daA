#!/bin/bash
# 部署 global-liquidity-monitor 到远程服务器，端口 3637（3636 保留给 stock-monitor）
set -e

REMOTE_HOST="165.154.231.158"
REMOTE_USER="ubuntu"
REMOTE_PASS="2bJvPpWn3r8c9u8"
REMOTE_DIR="/home/ubuntu/global-liquidity-monitor"
LOCAL_DIR="$(cd "$(dirname "$0")/.." && pwd)"

echo "=== 部署 global-liquidity-monitor 到 $REMOTE_USER@$REMOTE_HOST (端口 3637) ==="

# 1. 同步代码
echo "[1/5] 同步代码..."
sshpass -p "$REMOTE_PASS" rsync -avz --delete \
  --exclude "node_modules" \
  --exclude ".env" \
  --exclude "dist" \
  --exclude ".git" \
  --exclude "*.log" \
  --exclude ".manus-logs" \
  -e "ssh -o StrictHostKeyChecking=no" \
  "$LOCAL_DIR/" \
  "$REMOTE_USER@$REMOTE_HOST:$REMOTE_DIR/"

# 2. 远程执行：安装依赖、构建、迁移
echo "[2/5] 安装依赖并构建..."
sshpass -p "$REMOTE_PASS" ssh -o StrictHostKeyChecking=no "$REMOTE_USER@$REMOTE_HOST" << 'ENDSSH'
set -e
cd /home/ubuntu/global-liquidity-monitor

# 加载 .env（若存在）
if [ -f .env ]; then
  export $(grep -v '^#' .env | xargs)
fi

echo "  - pnpm install (incl. devDeps for build)"
NODE_ENV=development pnpm install

echo "  - pnpm build"
pnpm build

echo "  - 数据库迁移"
pnpm db:push 2>/dev/null || echo "  迁移已完成或跳过"
ENDSSH

# 3. 确保 logs 目录存在
echo "[3/5] 确保 logs 目录存在..."
sshpass -p "$REMOTE_PASS" ssh -o StrictHostKeyChecking=no "$REMOTE_USER@$REMOTE_HOST" "mkdir -p $REMOTE_DIR/logs"

# 4. PM2 重启（3637 端口，不影响 stock-monitor 的 3636）
echo "[4/5] PM2 重启..."
sshpass -p "$REMOTE_PASS" ssh -o StrictHostKeyChecking=no "$REMOTE_USER@$REMOTE_HOST" << 'ENDSSH'
cd /home/ubuntu/global-liquidity-monitor
pm2 delete global-liquidity-monitor 2>/dev/null || true
pm2 start ecosystem.config.cjs
pm2 save
ENDSSH

# 5. 状态检查
echo "[5/5] 状态检查..."
sshpass -p "$REMOTE_PASS" ssh -o StrictHostKeyChecking=no "$REMOTE_USER@$REMOTE_HOST" "pm2 list | grep global-liquidity-monitor"

echo ""
echo "=== 部署完成 ==="
echo "访问: http://165.154.231.158:3637/"
echo "PM2: pm2 logs global-liquidity-monitor"
echo ""
echo "【重要】若页面无数据，需在服务器创建 $REMOTE_DIR/.env 并配置："
echo "  DATABASE_URL=mysql://user:pass@host:3306/dbname   # 必填，存储市场数据"
echo "  BUILT_IN_FORGE_API_URL=...                       # 必填，Yahoo Finance API 代理"
echo "  BUILT_IN_FORGE_API_KEY=...                       # 必填"
echo "配置后执行: cd $REMOTE_DIR && pnpm db:push && pm2 restart global-liquidity-monitor"
echo ""
