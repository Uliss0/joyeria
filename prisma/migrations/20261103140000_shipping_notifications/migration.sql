ALTER TABLE `orders`
    ADD COLUMN `shippingSnapshot` JSON NULL,
    ADD COLUMN `trackingSnapshot` JSON NULL,
    ADD COLUMN `trackingCheckedAt` DATETIME(3) NULL;

CREATE TABLE `shipping_settings` (
    `id` VARCHAR(32) NOT NULL DEFAULT 'default',
    `config` JSON NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `order_notifications` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `eventKey` VARCHAR(191) NOT NULL,
    `type` VARCHAR(32) NOT NULL,
    `payload` JSON NOT NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `lastError` TEXT NULL,
    `providerId` VARCHAR(191) NULL,
    `sentAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    UNIQUE INDEX `order_notifications_eventKey_key` (`eventKey`),
    INDEX `order_notifications_orderId_status_idx` (`orderId`, `status`),
    PRIMARY KEY (`id`),
    CONSTRAINT `order_notifications_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
