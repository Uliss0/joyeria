CREATE TABLE `modo_payments` (
  `orderId` VARCHAR(191) NOT NULL,
  `environment` VARCHAR(12) NOT NULL,
  `status` ENUM('PENDING', 'STARTING', 'OPEN', 'PROCESSING', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'REVIEW') NOT NULL DEFAULT 'PENDING',
  `reference` VARCHAR(36) NULL,
  `paymentRequestId` VARCHAR(36) NULL,
  `transactionId` VARCHAR(191) NULL,
  `paidAmount` DECIMAL(65, 30) NULL,
  `installments` INTEGER NULL,
  `expiresAt` DATETIME(3) NOT NULL,
  `nextCheckAt` DATETIME(3) NOT NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `modo_payments_reference_key` (`reference`),
  UNIQUE INDEX `modo_payments_paymentRequestId_key` (`paymentRequestId`),
  INDEX `modo_payments_environment_status_nextCheckAt_idx` (`environment`, `status`, `nextCheckAt`),
  PRIMARY KEY (`orderId`),
  CONSTRAINT `modo_payments_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
