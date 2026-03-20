# Stock Monitor TODO

## 数据库 & 后端
- [x] 设计并创建 stock_signals 表（信号记录）
- [x] 设计并创建 watchlist 表（用户自选股）
- [x] 设计并创建 scan_jobs 表（扫描任务记录）
- [x] 设计并创建 llm_reports 表（LLM 报告缓存）
- [x] 实现 Python 指标计算引擎（SuperTrend ATR=13 mult=3.0 + DMI period=12）
- [x] 实现 akshare 数据获取脚本（股票列表 + 日线数据）
- [x] 实现全市场扫描脚本（多线程并发计算信号）
- [x] tRPC 路由：获取当日信号列表（支持筛选/分页/排序）
- [x] tRPC 路由：信号统计汇总
- [x] tRPC 路由：可用日期列表
- [x] tRPC 路由：触发手动扫描任务
- [x] tRPC 路由：查询扫描任务状态
- [x] tRPC 路由：自选股增删查
- [x] tRPC 路由：LLM 分析报告生成（含缓存）
- [x] 定时任务：每日收盘后自动扫描（15:35 CST 触发）
- [x] 通知：自选股触发信号时发送应用内通知

## 前端
- [x] 整体布局：深色金融主题
- [x] 顶部导航栏（扫描状态、自选股入口、登录/退出）
- [x] 首页：信号统计卡片（Bull/Bear/DMI多/DMI空数量）
- [x] 信号表格：展示当日触发信号股票
- [x] 表格筛选：按信号类型（Bull/Bear/DMI多/DMI空）
- [x] 表格搜索：按股票代码/名称搜索
- [x] 表格排序：涨跌幅、成交量、ATR、ADX 等字段
- [x] 股票详情侧边栏：指标数据 + LLM 分析报告
- [x] 自选股管理页面
- [x] 扫描状态显示（进度、最后扫描时间）
- [x] 历史信号查询（按日期切换）

## 测试
- [x] Python 指标计算单元测试（18 个测试全部通过）
- [x] TypeScript API 路由测试（15 个测试全部通过）

## Bug 修复
- [x] 修复信号日期逻辑：scan_stock 应按 scan_date 定位目标K线，而非固定取最后一根
- [x] scanner.py 传入 scan_date 给 scan_stock，确保只检测指定日期的信号
- [x] 修复 scan.status 查询时 jobId 为 NaN 的错误
- [x] 修复「立即扫描」按鈕无法点击的问题
- [x] 修复 createScanJob insertId undefined 问题
- [x] 扫描任务互斥：后端 running/pending 时拒绝新建，返回当前任务状态
- [x] 前端页面加载时自动检测进行中的扫描任务并显示进度
- [x] 按鈕在 running/pending 时禁用，显示实时进度条
- [x] 修复 ZJXC_DMI 多空信号逻辑：对齐 Pine Script 渲染条件（吸筹DMI mairu_fast/maichu_fast）
- [x] 修复扫描股票列表：覆盖全市场 5000+ 股票（沪深A股）
- [x] 替换 ZJXC_DMI 多空逻辑为新脚本的 mairu_fast/maichu_fast 条件
- [x] 修复扫描股票列表：覆盖全市场 5000+ 股票（沪深A股）
- [x] 清理数据库中所有手动插入的假测试数据（stock_signals 表）
- [x] 修复扫描失败后任务状态卡在 running 的问题
- [x] 增加扫描失败后的重置机制（清除卡住的 running 任务）
- [x] 修复 Python 版本混用（SRE module mismatch）：改用绝对路径 /usr/bin/python3.11
- [x] 安装 mysql-connector-python 到 /usr/bin/python3.11
- [x] 彻底修复股票列表获取：改用上交所+深交所官方接口，备用东方财富实时行情
- [x] 为 akshare 股票列表和日线数据请求加重试机制（最多3次，指数退避）
- [x] 修复信号计数 Bug：批量写入后 all_signals 被清空导致 signalsFound 计数不准
- [x] 验证端到端扫描：5013 只 A 股全市扫描成功，发现 37 个信号（2026-03-11）
- [x] 修复 ZJXC_DMI 指标对齐 Pine Script：len 改为 8（日线），dmi_long_filter 改为 di+>m_adx_thresh AND adx>di_threshold_n，301349 在 03-10 正确触发信号

## 架构重构（2026-03-11）
- [x] 新增 stock_klines 表：缓存每只股票的完整历史日线数据（date, open, high, low, close, volume）
- [x] 修改扫描逻辑：首次扫描获取全量历史K线存入数据库，后续每日只增量追加新K线
- [x] 修复信号状态机：基于完整历史K线计算，信号只在状态首次切换当天记录（不重复）
- [x] 修复前端标签：DMI多头→多信号，DMI空头→空信号，筛选按鈕同步更新
- [x] 验证：688295（中复神鹰）在 20260311 无信号，20251222 正确触发多信号
- [x] 修复筛选按钮 Bug：根本原因是旧数据被清除后数据库无信号，重新扫描后已正常
- [x] 修复信号重复写入：添加唯一索引 uq_signal(stockCode, signalType, signalDate)，清除 15 组重复数据，现在 62 条无重复
- [x] 修复深交所接口备用方案：深交所失败时自动用东方财富补充深交所股票，确保始细扫描5013只

## 新功能（2026-03-11）
- [x] 信号列表每只股票代码/名称后显示所属板块（行业板块），批量获取并写入数据库
- [x] 集成 DeepSeek API 实现基本面分析：点击分析按鈕弹窗展示 AI 分析结果（含行业背景分析）

## 新功能（2026-03-11 第二批）
- [x] 信号列表显示市值和流通市值
- [x] 信号产生时自动触发 DeepSeek 分析并持久化存储
- [x] AnalysisPanel 打开时自动显示已缓存分析，无需手动点击
- [x] AnalysisPanel 新增「刷新」按钮（forceRefresh=true）
- [x] 重写 AI 分析 prompt：改为政策面/消息面/情绪面/机构持仓综合分析（去掉技术指标分析）
- [x] 同步更新 scanner.py 中的 auto_analyze_signals prompt
- [x] 更新 AnalysisPanel 说明文字

## 新功能（2026-03-11 第三批）
- [x] 修复市值获取：确保 totalMarketCap/circMarketCap 正确写入数据库
- [x] 数据库新增 institutionFlags（机构标记 JSON）和 aiScore（AI买入评分 0-100）字段
- [x] scanner.py 扫描时获取机构持仓标记（社保/明星基金/国企/外资），写入 institutionFlags
- [x] AI 分析完成后自动生成买入评分（0-100），写入 aiScore
- [x] 修复定时扫描为每天16:00（收盘后）
- [x] 信号列表添加机构持仓图标列（社保/明星基金/国企/外资各一个图标）
- [x] 信号列表添加 AI 买入评分列
- [x] 日期选择下方添加板块统计分布（各行业信号数量占比）

## Bug 修复（2026-03-11 第四批）
- [x] 修复板块分布点击筛选：用独立 selectedIndustry 状态，再次点击同一板块取消筛选
- [x] 移除信号列表中的 ATR 列和 DI+/DI- 列

## Bug 修复（2026-03-11 第五批）
- [x] 表格列不再响应式隐藏，所有列始终可见，窄屏时横向滚动

## Bug 修复（2026-03-11 第六批）
- [x] 修复板块筛选：后端 signals.list 新增独立 industry 参数，不再复用 search 字段
- [x] 确认 scanner.py 写入字段名与数据库 schema 一致（旧数据需重新扫描才能填充市值/机构/AI分）

## 功能改进（2026-03-12）
- [x] 扫描日期逻辑：北京时间 15:00 收盘前自动使用前一交易日日期，收盘后使用当天日期

## Bug 修复（2026-03-12 第二批）
- [x] 修复 scanner.py update_job_progress 使用长连接导致超时崩溃（改为独立短连接+异常不崩溃）
- [x] 清理数据库中卡住的 running/pending 扫描任务
- [x] get_db_conn 增加指数退避重试机制（最多3次）

## Bug 修复（2026-03-12 第三批）
- [x] 修复 get_stock_list：新浪财经作为深交所主备用源（不依赖深交所官网 SSL），预期共获取 ~5000 只股票
- [x] 清理卡住的扫描进程（PID 49171）和数据库任务状态

## 功能改进（2026-03-12 第三批）
- [x] 修改网站标题：去掉中文和「A股」字样，改为 Signal Scanner
- [x] 远程服务器端口从 3636 改为 3535

## 新功能（2026-03-12 第四批）
- [x] 后端新增 stockPools.getAll tRPC 接口：从外部 API 代理获取股票池数据（社保池/今日5板/短期资金池等）
- [x] 前端在板块分布上方新增「股票池分布」模块：显示各池命中信号数量，支持点击筛选
- [x] 代码格式匹配：将 API 返回的 "sh600000"/"sz000001" 格式与信号列表的纯数字代码格式对应
- [x] 新增 5 个 stockPools vitest 测试（代码前缀剥离/港股过滤/错误处理/字段保留），24 个测试全部通过

## Bug 修复（2026-03-12 第七批）
- [x] 排查并修复扫描状态一直显示「扫描中」的 Bug：服务器重启后自动清理孤立 pending/running 任务，scan.status 自动超时检测，scheduler 已修复对山任务的处理

## Bug 修复（2026-03-12 第八批）
- [x] 排查并修复扫描任务再次报错的问题：修复启动清理逻辑误杀 running 任务，修复防重复触发逻辑对 running 加超时检测

## Bug 修复（2026-03-12 第九批）
- [x] 修复 getScanDate 逻辑：北京时间 16:00 前应使用前一交易日，16:00 后才用今天（routers.ts 和 scheduler.ts 均已修复）；同时修复 scheduler spawn 使用 /usr/bin/python3.11 绝对路径

## Bug 修复（2026-03-12 第十批）
- [x] 修复扫描进度 0/5013 不更新：进程正常运行，进度每 100 只更新一次，初始化阶段需等待几分钟
- [x] 修复前端「立即扫描」传 scanDate=今天：改为不传 scanDate，让后端 getScanDate() 自动判断正确日期

## Bug 修复（2026-03-12 第十一批）
- [x] 彻底排查扫描任务频繁报错的根本原因并修复

## Bug 修复（2026-03-12 第十二批）
- [x] 修复扫描完成后总市值未填充的问题：非交易时段批量 API 返回 "-"，改为 AI 分析阶段用个股接口补充市值
- [x] 修复扫描完成后机构信息未填充：随 AI 分析一起获取，已正常运行
- [x] 修复扫描完成后未自动触发 AI 基本面分析：已正常运行，62 条信号全部完成分析
- [x] 修复扫描完成后 AI 评分未填充：已正常运行

## 功能改进（2026-03-12 第十三批）
- [x] 机构图标可点击，弹窗显示具体机构名称列表（社保、公募、QFII、北向等）
- [x] 修复总市值未显示的问题：非交易时段批量 API 返回 "-"，改为 AI 分析阶段用个股接口补充市值
- [x] 成交量列改为成交额（schema 新增 amount 字段，indicators.py 估算，前端 formatAmount）
- [x] 详情页清晰展示机构持仓信息（AnalysisPanel 新增机构持仓区域）
- [x] 修复前端默认日期：改为 getDefaultScanDate()，北京时间 16:00 前用前一交易日

## Bug 修复（2026-03-12 第十四批）
- [x] 修复信号列表成交额列无数据显示（所有股票均为 —）：回填 amount = volume × closePrice × 100，sortMap 新增 amount/totalMarketCap/aiScore 三个排序字段
