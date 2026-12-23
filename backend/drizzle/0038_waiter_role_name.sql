-- Waiters added from a JSON or CSV file were saved with the role "waiter".
-- The waiter app and the till list only "cafe_waiter", so those waiters
-- never showed up on the phones and tablets. Give them the real role name.
UPDATE "users" SET "role" = 'cafe_waiter', "updated_at" = now() WHERE lower("role") = 'waiter';
