/**
 * One-shot: add missing debit_notes / credit_notes columns on all bizone_* tenant DBs.
 * Usage: node artifacts/api-server/scripts/heal-dn-cn-columns.mjs
 */
import pg from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const envText = readFileSync(resolve(root, ".env"), "utf8");
const match = envText.match(/^DATABASE_URL=["']?([^"'\r\n]+)/m);
if (!match) throw new Error("DATABASE_URL not found in .env");
const masterUrl = match[1];

const STATEMENTS = [
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS attachment_path text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS attachment_name text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS vendor_invoice_date text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS attachment_path text`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS attachment_name text`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS invoice_issue_date text`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
];

const master = new pg.Client({ connectionString: masterUrl });
await master.connect();
const { rows } = await master.query(
  `SELECT id, name, database_name FROM companies WHERE database_name IS NOT NULL AND database_name <> ''`,
);
await master.end();

for (const row of rows) {
  const dbName = row.database_name;
  const url = new URL(masterUrl);
  url.pathname = `/${dbName}`;
  const client = new pg.Client({ connectionString: url.toString() });
  try {
    await client.connect();
    for (const sql of STATEMENTS) {
      await client.query(sql);
    }
    console.log(`healed ${dbName} (company ${row.id} ${row.name})`);
  } catch (err) {
    console.error(`failed ${dbName}:`, err instanceof Error ? err.message : err);
  } finally {
    await client.end().catch(() => undefined);
  }
}
console.log("done");
