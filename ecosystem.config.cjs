/** PM2 生产环境配置 */
module.exports = {
  apps: [
    {
      name: "stock-monitor",
      script: "dist/index.js",
      cwd: "/home/ubuntu/stock-monitor",
      instances: 1,
      exec_mode: "fork",
      env: {
        NODE_ENV: "production",
        PORT: "3636",
      },
      env_file: "/home/ubuntu/stock-monitor/.env",
      error_file: "/home/ubuntu/stock-monitor/logs/err.log",
      out_file: "/home/ubuntu/stock-monitor/logs/out.log",
      merge_logs: true,
      autorestart: true,
      max_restarts: 10,
    },
  ],
};
