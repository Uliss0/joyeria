ALTER TABLE `orders`
    ADD COLUMN `trackingAttemptedAt` DATETIME(3) NULL,
    ADD COLUMN `trackingLastError` TEXT NULL,
    ADD COLUMN `trackingCompletedAt` DATETIME(3) NULL,
    ADD INDEX `orders_status_trackingAttemptedAt_idx` (`status`, `trackingAttemptedAt`);

ALTER TABLE `order_notifications`
    ADD COLUMN `nextAttemptAt` DATETIME(3) NULL,
    ADD INDEX `order_notifications_status_nextAttemptAt_idx` (`status`, `nextAttemptAt`);
