CREATE TABLE `llm_reports` (
	`id` int AUTO_INCREMENT NOT NULL,
	`stockCode` varchar(10) NOT NULL,
	`signalDate` varchar(10) NOT NULL,
	`signalType` varchar(20) NOT NULL,
	`reportContent` text NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `llm_reports_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `scan_jobs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`scanDate` varchar(10) NOT NULL,
	`status` enum('pending','running','completed','failed') NOT NULL DEFAULT 'pending',
	`totalStocks` int DEFAULT 0,
	`processedStocks` int DEFAULT 0,
	`signalsFound` int DEFAULT 0,
	`errorMsg` text,
	`startedAt` timestamp,
	`completedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `scan_jobs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `stock_signals` (
	`id` int AUTO_INCREMENT NOT NULL,
	`stockCode` varchar(10) NOT NULL,
	`stockName` varchar(50) NOT NULL,
	`signalType` enum('bull','bear','dmi_bull','dmi_bear') NOT NULL,
	`signalDate` varchar(10) NOT NULL,
	`closePrice` decimal(10,3),
	`changePercent` decimal(8,3),
	`volume` bigint,
	`atrValue` decimal(10,4),
	`stBand` decimal(10,3),
	`diPlus` decimal(8,4),
	`diMinus` decimal(8,4),
	`adxValue` decimal(8,4),
	`market` varchar(5),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `stock_signals_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `watchlist` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`stockCode` varchar(10) NOT NULL,
	`stockName` varchar(50) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `watchlist_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `idx_report_key` ON `llm_reports` (`stockCode`,`signalDate`,`signalType`);--> statement-breakpoint
CREATE INDEX `idx_signal_date` ON `stock_signals` (`signalDate`);--> statement-breakpoint
CREATE INDEX `idx_stock_code` ON `stock_signals` (`stockCode`);--> statement-breakpoint
CREATE INDEX `idx_signal_type` ON `stock_signals` (`signalType`);--> statement-breakpoint
CREATE INDEX `idx_date_type` ON `stock_signals` (`signalDate`,`signalType`);--> statement-breakpoint
CREATE INDEX `idx_user_id` ON `watchlist` (`userId`);--> statement-breakpoint
CREATE INDEX `idx_user_stock` ON `watchlist` (`userId`,`stockCode`);