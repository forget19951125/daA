/** PM2 生产环境配置 */
module.exports = {
  apps: [
    {
      name: "global-liquidity-monitor",
      script: "dist/index.js",
      node_args: "-r dotenv/config",
      cwd: "/home/ubuntu/global-liquidity-monitor",
      instances: 1,
      exec_mode: "fork",
      env: {
        NODE_ENV: "production",
        PORT: "3637",
      },
      env_file: "/home/ubuntu/global-liquidity-monitor/.env",
      error_file: "/home/ubuntu/global-liquidity-monitor/logs/err.log",
      out_file: "/home/ubuntu/global-liquidity-monitor/logs/out.log",
      merge_logs: true,
      autorestart: true,
      max_restarts: 10,
    },
  ],
};
