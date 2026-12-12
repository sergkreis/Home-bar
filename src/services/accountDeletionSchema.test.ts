import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

function sql(file: string) {
  return readFileSync(new URL(`../../supabase/${file}`, import.meta.url), "utf8")
    .replace(/\s+/g, " ").toLowerCase();
}

it("keeps recipes when the editor deletes their account", () => {
  expect(sql("schema.sql")).toContain("updated_by uuid references auth.users(id) on delete set null");
});

it("migrates only the editor FK atomically and tolerates repeat runs", () => {
  const migration = sql("20261212_cocktail_updated_by.sql");
  expect(migration).toMatch(/begin; .*alter table public\.cocktail_records .*commit;/);
  expect(migration).toContain("drop constraint if exists cocktail_records_updated_by_fkey");
  expect(migration).toContain("add constraint cocktail_records_updated_by_fkey foreign key (updated_by) references auth.users(id) on delete set null");
  expect(migration).not.toMatch(/drop table|delete from|cascade/);
});
