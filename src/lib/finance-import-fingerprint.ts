import { createHash } from "node:crypto";
import type { StatementRow } from "@/lib/finance-statement-import";

export function createStatementFingerprints(
  rows: StatementRow[],
  scopeKey: string
) {
  const seen = new Map<string, number>();

  return rows.map((row) => {
    const canonical = JSON.stringify([
      scopeKey,
      row.kind,
      row.amount,
      row.currency,
      row.occurredAt,
      row.description.trim().toLocaleLowerCase("en"),
      row.reference?.trim().toLocaleLowerCase("en") ?? null,
    ]);
    const occurrence = seen.get(canonical) ?? 0;
    seen.set(canonical, occurrence + 1);

    return createHash("sha256")
      .update(`${canonical}\u0000${occurrence}`)
      .digest("hex");
  });
}

