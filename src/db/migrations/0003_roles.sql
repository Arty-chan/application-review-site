-- The roles are now contributor < editor < admin (see roles in
-- src/db/schema.ts). Editors can do everything 'user' accounts could, so every
-- existing one becomes an editor.
UPDATE `users` SET `role` = 'editor' WHERE `role` = 'user';
--> statement-breakpoint
-- Visibility settings now name the lowest role allowed. 'user' meant anyone
-- signed in, which is now 'contributor' — except for the Import page and
-- exporting, which go to 'editor': the same people who had them before (and
-- contributors can't add companies by default).
UPDATE `visibility_settings` SET `visibility` = 'editor' WHERE `visibility` = 'user' AND `key` IN ('importPage', 'exportCompanies');
--> statement-breakpoint
UPDATE `visibility_settings` SET `visibility` = 'contributor' WHERE `visibility` = 'user';

-- The default role for users.role is now 'contributor'. A database made from
-- here on gets it from 0000_initial_schema.sql, edited to say so. One made
-- before keeps DEFAULT 'user': changing a column's default in SQLite means
-- rebuilding the table, and drizzle runs migrations inside a transaction, where
-- foreign keys can't be switched off, so dropping the old users table would
-- cascade-delete everyone's tokens and favourites and blank out who wrote each
-- review. That old default never applies to the app's own inserts: drizzle puts
-- the schema's default ('contributor') into an insert that leaves the role out.
-- (Editing 0000 is safe because drizzle only runs migrations newer than the
-- last one a database has applied: it never runs 0000 again.)
