CREATE TABLE `newsletter_subscribers` (
  `id` VARCHAR(191) NOT NULL,
  `email` VARCHAR(254) NOT NULL,
  `name` VARCHAR(120) NULL,
  `source` VARCHAR(32) NOT NULL DEFAULT 'footer',
  `status` VARCHAR(16) NOT NULL DEFAULT 'SUBSCRIBED',
  `unsubscribeToken` VARCHAR(64) NOT NULL,
  `brevoSyncedAt` DATETIME(3) NULL,
  `brevoLastError` TEXT NULL,
  `subscribedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `unsubscribedAt` DATETIME(3) NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `newsletter_subscribers_email_key` (`email`),
  UNIQUE INDEX `newsletter_subscribers_unsubscribeToken_key` (`unsubscribeToken`),
  INDEX `newsletter_subscribers_status_idx` (`status`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
