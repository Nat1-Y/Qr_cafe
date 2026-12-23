-- Roles: every switch used to start ON, so pressing Save without changing
-- anything stored "everything allowed" for a role. Such rows were never a real
-- choice: forget them so the role gets its new starting set (see
-- src/common/permissions/role-rules.ts). Rows with at least one switch off
-- were real choices and stay. The manager ("admin") keeps an all-on row.
DELETE FROM "role_permissions" WHERE "role" <> 'admin' AND "permissions"::text NOT LIKE '%false%';
