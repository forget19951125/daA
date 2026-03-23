-- 新增趋势起点信号类型 qsdd
ALTER TABLE `stock_signals` MODIFY COLUMN `signalType` enum('bull','bear','zjxc_long','zjxc_short','qsdd') NOT NULL;
