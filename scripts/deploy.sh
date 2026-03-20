#!/bin/bash
# 部署到远程服务器 165.154.231.158
set -e

REMOTE_HOST="165.154.231.158"
REMOTE_USER="ubuntu"
REMOTE_PASS="2bJvPpWn3r8c9u8"
REMOTE_DIR="/home/ubuntu/stock-monitor"
LOCAL_DIR="$(cd "$(dirname "$0")/.." && pwd)"

echo "=== 部署 stock-monitor 到 $REMOTE_USER@$REMOTE_HOST ==="

# 1. 同步代码（排除 node_modules、.env、dist 等）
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

# 2. 远程执行：安装依赖、构建、迁移、pm2 重启
echo "[2/5] 安装依赖并构建..."
sshpass -p "$REMOTE_PASS" ssh -o StrictHostKeyChecking=no "$REMOTE_USER@$REMOTE_HOST" << 'ENDSSH'
set -e
cd /home/ubuntu/stock-monitor

# 加载 .env 用于 drizzle
export $(grep -v '^#' .env | xargs)

echo "  - pnpm install (incl. devDeps for build)"
NODE_ENV=development pnpm install

echo "  - pnpm build"
pnpm build

echo "  - 数据库迁移"
pnpm db:push 2>/dev/null || echo "  迁移已完成或跳过"

echo "  - Python 扫描器依赖"
(fullpip=/home/ubuntu/.local/bin/pip; [ -x "$fullpip" ] || fullpip="python3 -m pip"; $fullpip install --break-system-packages -q -r requirements-scanner.txt 2>/dev/null) || true
ENDSSH

echo "[3/5] 确保 logs 目录存在..."
sshpass -p "$REMOTE_PASS" ssh -o StrictHostKeyChecking=no "$REMOTE_USER@$REMOTE_HOST" "mkdir -p $REMOTE_DIR/logs"

echo "[4/5] PM2 重启..."
sshpass -p "$REMOTE_PASS" ssh -o StrictHostKeyChecking=no "$REMOTE_USER@$REMOTE_HOST" << 'ENDSSH'
cd /home/ubuntu/stock-monitor
pm2 delete stock-monitor 2>/dev/null || true
pm2 start ecosystem.config.cjs
pm2 save
ENDSSH

echo "[5/5] 状态检查..."
sshpass -p "$REMOTE_PASS" ssh -o StrictHostKeyChecking=no "$REMOTE_USER@$REMOTE_HOST" "pm2 list | grep stock-monitor"

echo ""
echo "=== 部署完成 ==="
echo "访问: http://165.154.231.158:3636/"
echo "PM2: pm2 logs stock-monitor"
echo "若扫描功能需 Python: sudo apt install python3-pip && pip3 install -r requirements-scanner.txt"
echo ""
