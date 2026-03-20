# 本地部署与运行

全本地部署：MySQL + Node 服务 + 扫描器，数据全部在本地。

## 1. 前置条件

- Node.js 18+
- pnpm
- Python 3 + akshare：`pip install akshare pandas mysql-connector-python requests`
- MySQL 本地运行，已创建数据库 `stock_monitor`

## 2. 初始化

```bash
# 安装依赖
pnpm install

# 创建数据库（若未创建）
mysql -u root -e "CREATE DATABASE IF NOT EXISTS stock_monitor;"

# 执行数据库迁移（建表）
pnpm db:push
```

## 3. 启动服务

```bash
# 开发模式启动（前端 + 后端）
pnpm dev
```

浏览器访问 http://localhost:3000

## 4. 执行扫描

新开终端：

```bash
# 扫描今天（15:10 后）或前一交易日
pnpm run scan:local

# 或指定日期
pnpm run scan:local 20260316
```

扫描完成后，在 http://localhost:3000 选择对应日期查看信号。
