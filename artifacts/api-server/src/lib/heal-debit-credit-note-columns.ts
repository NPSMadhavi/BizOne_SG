import type pg from "pg";

/** Minimal column heal so debit/credit note list + save work on older tenant DBs. */
const STATEMENTS = [
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS attachment_path text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS attachment_name text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS vendor_invoice_date text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS so_id integer`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS so_number text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS void_reason text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS email_sent_to text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS terms_and_conditions text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS delivery_instructions text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS customer_note text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS authorised_signature text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS discount_amount numeric(15,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS tax_rate numeric(5,2) NOT NULL DEFAULT 9`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS contact_person text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS contact_email text`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS attachment_path text`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS attachment_name text`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS invoice_issue_date text`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
] as const;

export async function healDebitCreditNoteColumns(pool: pg.Pool): Promise<void> {
  for (const statement of STATEMENTS) {
    try {
      await pool.query(statement);
    } catch {
      // Ignore per-statement failures (table missing, etc.); callers retry queries after.
    }
  }
}
