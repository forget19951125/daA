DROP INDEX `idx_report_key` ON `llm_reports`;--> statement-breakpoint
ALTER TABLE `stock_signals` ADD `industry` varchar(50);--> statement-breakpoint
ALTER TABLE `stock_signals` ADD `totalMarketCap` bigint;--> statement-breakpoint
ALTER TABLE `stock_signals` ADD `circMarketCap` bigint;--> statement-breakpoint
ALTER TABLE `stock_signals` ADD `institutionFlags` text;--> statement-breakpoint
ALTER TABLE `stock_signals` ADD `aiScore` int;--> statement-breakpoint
ALTER TABLE `llm_reports` ADD CONSTRAINT `uq_report` UNIQUE(`stockCode`,`signalDate`,`signalType`);--> statement-breakpoint
ALTER TABLE `stock_signals` ADD CONSTRAINT `uq_signal` UNIQUE(`stockCode`,`signalType`,`signalDate`);