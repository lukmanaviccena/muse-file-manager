// The file manager stores exactly one snapshot document: a JSON payload
// describing the workspace folder tree (its only root), storage stats, cleanliness
// notes, and toolchain status as of the last scan. It is replaced wholesale
// by the import and refresh save actions — never edited row by row.

import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const snapshot = sqliteTable("snapshot", {
  id: integer("id").primaryKey(),
  payload: text("payload").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
