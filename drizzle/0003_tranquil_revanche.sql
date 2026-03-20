CREATE TABLE `stock_klines` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`stockCode` varchar(10) NOT NULL,
	`tradeDate` varchar(10) NOT NULL,
	`open` decimal(10,3) NOT NULL,
	`high` decimal(10,3) NOT NULL,
	`low` decimal(10,3) NOT NULL,
	`close` decimal(10,3) NOT NULL,
	`volume` bigint NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `stock_klines_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_stock_date` UNIQUE(`stockCode`,`tradeDate`)
);
--> statement-breakpoint
CREATE INDEX `idx_kline_code` ON `stock_klines` (`stockCode`);--> statement-breakpoint
CREATE INDEX `idx_kline_date` ON `stock_klines` (`tradeDate`);