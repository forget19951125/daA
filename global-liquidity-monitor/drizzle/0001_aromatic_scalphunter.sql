CREATE TABLE `alert_logs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`symbol` varchar(32) NOT NULL,
	`sector` enum('crypto','us_stock','hk_stock','cn_stock','forex','precious_metals') NOT NULL,
	`alertType` enum('large_inflow','large_outflow') NOT NULL,
	`netFlow` decimal(24,2) NOT NULL,
	`netFlowPct` decimal(10,4) NOT NULL,
	`threshold` decimal(10,4) NOT NULL,
	`notified` int NOT NULL DEFAULT 0,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `alert_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `flow_history` (
	`id` int AUTO_INCREMENT NOT NULL,
	`symbol` varchar(32) NOT NULL,
	`sector` enum('crypto','us_stock','hk_stock','cn_stock','forex','precious_metals') NOT NULL,
	`date` varchar(16) NOT NULL,
	`netFlowTotal` decimal(24,2) NOT NULL,
	`netFlowPctAvg` decimal(10,4) NOT NULL DEFAULT '0',
	`dataPoints` int NOT NULL DEFAULT 1,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `flow_history_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `market_snapshots` (
	`id` int AUTO_INCREMENT NOT NULL,
	`symbol` varchar(32) NOT NULL,
	`name` varchar(128) NOT NULL,
	`sector` enum('crypto','us_stock','hk_stock','cn_stock','forex','precious_metals') NOT NULL,
	`price` decimal(20,6) NOT NULL,
	`volume` bigint NOT NULL DEFAULT 0,
	`netFlow` decimal(24,2) NOT NULL,
	`netFlowPct` decimal(10,4) NOT NULL DEFAULT '0',
	`currency` varchar(8) NOT NULL DEFAULT 'USD',
	`exchangeRate` decimal(12,6) NOT NULL DEFAULT '1',
	`dataSource` varchar(32) NOT NULL DEFAULT 'yahoo',
	`capturedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `market_snapshots_id` PRIMARY KEY(`id`)
);
