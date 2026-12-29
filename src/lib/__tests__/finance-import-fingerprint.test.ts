import { describe, expect, it } from "vitest";
import { createStatementFingerprints } from "@/lib/finance-import-fingerprint";
import type { StatementRow } from "@/lib/finance-statement-import";

const row: StatementRow = {
  kind: "EXPENSE",
  amount: "2500.00",
  currency: "NGN",
  occurredAt: "2026-12-10",
  description: "Corner Shop",
  reference: "REF-123",
};

describe("bank statement import fingerprints", () => {
  it("produces a stable fingerprint for the same statement row and scope", () => {
    expect(createStatementFingerprints([row], "personal:user-1")).toEqual(
      createStatementFingerprints([row], "personal:user-1")
    );
  });

  it("keeps identical repeated purchases as separate rows", () => {
    const [first, second] = createStatementFingerprints(
      [row, row],
      "personal:user-1"
    );

    expect(first).not.toBe(second);
  });

  it("isolates imports between finance scopes", () => {
    expect(createStatementFingerprints([row], "personal:user-1")[0]).not.toBe(
      createStatementFingerprints([row], "workspace:workspace-1")[0]
    );
  });
});
