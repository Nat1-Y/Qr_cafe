-- Kitchen and Barista are now one role: Tablet (the person on a kitchen or bar
-- order tablet). Old accounts get the new name, so the Staff page, the Roles
-- page and the tablet list all show them as Tablet. Their PIN stays the same.
UPDATE "users" SET "role" = 'tablet', "updated_at" = now() WHERE lower("role") IN ('kitchen_staff', 'kitchen', 'barista');
