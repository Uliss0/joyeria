ALTER TABLE `orders`
  ADD COLUMN `shippingWorkflow` VARCHAR(24) NULL,
  ADD COLUMN `shippingPreparation` JSON NULL,
  ADD COLUMN `shippingExportedAt` DATETIME(3) NULL,
  ADD COLUMN `shippingBatchId` VARCHAR(191) NULL,
  ADD INDEX `orders_shippingBatchId_idx` (`shippingBatchId`);

CREATE TABLE `shipping_csv_profiles` (
  `id` VARCHAR(32) NOT NULL DEFAULT 'micorreo',
  `config` JSON NOT NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `shipping_batches` (
  `id` VARCHAR(191) NOT NULL,
  `filename` VARCHAR(191) NOT NULL,
  `status` VARCHAR(16) NOT NULL DEFAULT 'EXPORTED',
  `profile` JSON NOT NULL,
  `csvContent` LONGTEXT NOT NULL,
  `orderIds` JSON NOT NULL,
  `orderNumbers` JSON NOT NULL,
  `createdBy` VARCHAR(191) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `shipping_batches_createdAt_idx` (`createdAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `orders` ADD CONSTRAINT `orders_shippingBatchId_fkey`
  FOREIGN KEY (`shippingBatchId`) REFERENCES `shipping_batches`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
