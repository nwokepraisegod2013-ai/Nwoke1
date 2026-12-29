import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type BudgetRange = { from: Date; toExclusive: Date };

/** Calculates actual spending for a page of budgets with one database query. */
export async function getBudgetActuals(input: {
  budgetIds: string[];
  ownerId: string;
  workspaceId: string | null;
  range?: BudgetRange;
}) {
  const { budgetIds, ownerId, workspaceId, range } = input;
  if (budgetIds.length === 0) return new Map<string, Prisma.Decimal>();

  const budgetDateFilter = range
    ? Prisma.sql`
        AND t."occurredAt" >= GREATEST(b."startDate", ${range.from})
        AND t."occurredAt" < LEAST(
          date_trunc('day', b."endDate") + INTERVAL '1 day',
          ${range.toExclusive}
        )
      `
    : Prisma.sql`
        AND t."occurredAt" >= b."startDate"
        AND t."occurredAt" < date_trunc('day', b."endDate") + INTERVAL '1 day'
      `;

  const rows = await prisma.$queryRaw<Array<{ id: string; spent: Prisma.Decimal }>>`
    SELECT b."id", COALESCE(SUM(t."amount"), 0::numeric) AS "spent"
    FROM "FinanceBudget" b
    LEFT JOIN "FinanceTransaction" t
      ON t."ownerId" = b."ownerId"
      AND t."workspaceId" IS NOT DISTINCT FROM b."workspaceId"
      AND t."type" = 'EXPENSE'::"FinanceTransactionType"
      AND t."currency" = b."currency"
      AND (b."categoryId" IS NULL OR t."categoryId" = b."categoryId")
      ${budgetDateFilter}
    WHERE b."id" IN (${Prisma.join(budgetIds)})
      AND b."ownerId" = ${ownerId}
      AND b."workspaceId" IS NOT DISTINCT FROM ${workspaceId}
    GROUP BY b."id"
  `;

  return new Map(rows.map((row) => [row.id, new Prisma.Decimal(row.spent)]));
}

