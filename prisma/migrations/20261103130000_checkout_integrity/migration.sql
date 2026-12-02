-- Preserve existing orders while making every new checkout idempotent.
ALTER TABLE `orders`
    ADD COLUMN `checkoutKey` VARCHAR(36) NULL,
    ADD COLUMN `checkoutRequestHash` VARCHAR(64) NULL,
    ADD COLUMN `contactEmail` VARCHAR(254) NULL,
    ADD COLUMN `shippingMethod` VARCHAR(16) NULL,
    ADD COLUMN `variantReservations` JSON NULL,
    MODIFY COLUMN `notes` TEXT NULL,
    ADD UNIQUE INDEX `orders_checkoutKey_key` (`checkoutKey`);

-- Historical addresses remain available; new order-only addresses can be hidden
-- from the address book without removing the order's shipping snapshot.
ALTER TABLE `addresses`
    ADD COLUMN `isSaved` BOOLEAN NOT NULL DEFAULT true;
