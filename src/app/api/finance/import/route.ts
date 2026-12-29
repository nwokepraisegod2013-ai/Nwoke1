import { NextResponse } from "next/server";
import { z } from "zod";
import { FinanceTransactionType, Prisma } from "@prisma/client";
import { getAppUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { resolveFinanceScope } from "@/lib/finance-scope";
import { withFinanceWriteScope } from "@/lib/finance-write";
import { consumeAiRequest } from "@/lib/ai-rate-limit";
import { createStatementFingerprints } from "@/lib/finance-import-fingerprint";
import { decodeStatementText, extractStatementTransactions } from "@/lib/finance-statement-import";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const currencySchema = z.string().regex(/^[A-Z]{3}$/);
const amountSchema = z.string().regex(/^\d{1,16}(\.\d{1,2})?$/);

const importTransactionSchema = z.object({
  type: z.enum([FinanceTransactionType.INCOME, FinanceTransactionType.EXPENSE]),
  amount: amountSchema,
  currency: currencySchema,
  occurredAt: dateSchema,
  description: z.string().trim().min(1).max(300),
  reference: z.string().trim().max(120).nullable(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  accountId: z.string().cuid().nullable(),
  categoryId: z.string().cuid().nullable(),
  projectId: z.string().cuid().nullable(),
}).strict();

const commitSchema = z.object({
  workspaceId: z.string().cuid().nullable(),
  transactions: z.array(importTransactionSchema).min(1).max(250),
}).strict().superRefine((data, context) => {
  const fingerprints = new Set<string>();
  for (const [index, row] of data.transactions.entries()) {
    if (fingerprints.has(row.fingerprint)) {
      context.addIssue({
        code: "custom",
        path: ["transactions", index, "fingerprint"],
        message: "Duplicate statement row.",
      });
    }
    fingerprints.add(row.fingerprint);

    const parsedDate = new Date(`${row.occurredAt}T00:00:00.000Z`);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== row.occurredAt) {
      context.addIssue({
        code: "custom",
        path: ["transactions", index, "occurredAt"],
        message: "Enter a valid transaction date.",
      });
    }

    if (!new Prisma.Decimal(row.amount).greaterThan(0)) {
      context.addIssue({
        code: "custom",
        path: ["transactions", index, "amount"],
        message: "Amount must be greater than zero.",
      });
    }
  }
});

function errorResponse(message: string, status = 400) {
  return NextResponse.json({ error: message }, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function previewStatement(request: Request, userId: string) {
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > MAX_UPLOAD_BYTES + 128 * 1024) {
    return errorResponse("Statement files must be 8 MB or smaller.", 413);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorResponse("Choose a valid PDF, CSV, or TSV statement file.");
  }

  const file = form.get("file");
  const rawWorkspaceId = form.get("workspaceId");
  const workspaceId = typeof rawWorkspaceId === "string" && rawWorkspaceId
    ? rawWorkspaceId
    : null;

  if (!file || typeof file === "string") return errorResponse("Choose a statement file.");
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
    return errorResponse("Statement files must be between 1 byte and 8 MB.", 413);
  }
  if (workspaceId && !z.string().cuid().safeParse(workspaceId).success) {
    return errorResponse("Invalid finance workspace.");
  }

  const extension = file.name.toLowerCase().split(".").pop();
  if (extension !== "pdf" && extension !== "csv" && extension !== "tsv") {
    return errorResponse("Upload a PDF, CSV, or TSV bank statement.");
  }

  const scope = await resolveFinanceScope(userId, workspaceId);
  if (!scope) return errorResponse("Finance workspace not found or access denied.", 404);
  if (!scope.canManage) return errorResponse("You do not have permission to import finance transactions.", 403);

  const bytes = Buffer.from(await file.arrayBuffer());
  if (extension === "pdf" && bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
    return errorResponse("The uploaded file does not appear to be a valid PDF.");
  }
  if (extension !== "pdf") {
    const text = decodeStatementText(bytes);
    if (text.includes("\u0000")) return errorResponse("This CSV or TSV file contains unsupported binary data.");
    if (text.length > 200_000 || text.split(/\r?\n/).length > 600) {
      return errorResponse("Split statements with more than 600 rows into smaller files.", 413);
    }
  }

  try {
    const rate = await consumeAiRequest(userId);
    if (!rate.allowed) {
      return NextResponse.json({ error: "AI request limit reached. Try again shortly." }, {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfter), "Cache-Control": "no-store" },
      });
    }
  } catch {
    return errorResponse("AI service is temporarily unavailable.", 503);
  }

  try {
    const extracted = await extractStatementTransactions({
      fileType: extension,
      bytes,
    });
    if (extracted.hasMore) {
      return errorResponse("This statement has more transactions than can be safely reviewed at once. Split it into smaller files and upload each part.", 422);
    }
    if (extracted.transactions.length === 0) {
      return errorResponse("No posted transactions were found in this statement.", 422);
    }

    const scopeKey = workspaceId ? `workspace:${workspaceId}` : `personal:${userId}`;
    const fingerprints = createStatementFingerprints(extracted.transactions, scopeKey);
    const importable = fingerprints.filter((value): value is string => value !== null);
    const existing = importable.length
      ? await prisma.financeTransaction.findMany({
          where: {
            ownerId: scope.ownerId,
            workspaceId: scope.workspaceId,
            importFingerprint: { in: importable },
          },
          select: { importFingerprint: true },
        })
      : [];
    const existingSet = new Set(existing.map((row) => row.importFingerprint));

    return NextResponse.json({
      transactions: extracted.transactions.map((row, index) => ({
        id: String(index),
        ...row,
        fingerprint: fingerprints[index],
        duplicate: fingerprints[index] ? existingSet.has(fingerprints[index]) : false,
      })),
      fileName: file.name,
      workspaceId,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return errorResponse("The statement could not be read. Check the file and try again.", 422);
  }
}

async function commitTransactions(body: unknown, userId: string) {
  const parsed = commitSchema.safeParse(body);
  if (!parsed.success) return errorResponse("Review and correct the selected transaction rows, then try again.");

  const { workspaceId, transactions } = parsed.data;
  const result = await withFinanceWriteScope(userId, workspaceId, async (tx, scope) => {
    if (!scope.workspaceId) {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE
      `;
    }

    const fingerprints = transactions.map((row) => row.fingerprint);
    const existing = await tx.financeTransaction.findMany({
      where: {
        ownerId: scope.ownerId,
        workspaceId: scope.workspaceId,
        importFingerprint: { in: fingerprints },
      },
      select: { importFingerprint: true },
    });
    const existingSet = new Set(existing.map((row) => row.importFingerprint));
    const pending = transactions.filter((row) => !existingSet.has(row.fingerprint));

    if (pending.length === 0) {
      return { kind: "success" as const, created: 0, duplicates: transactions.length };
    }

    const accountIds = [...new Set(pending.flatMap((row) => row.accountId ? [row.accountId] : []))];
    const categoryIds = [...new Set(pending.flatMap((row) => row.categoryId ? [row.categoryId] : []))];
    const projectIds = [...new Set(pending.flatMap((row) => row.projectId ? [row.projectId] : []))];

    const [accounts, categories, projects] = await Promise.all([
      accountIds.length ? tx.financeAccount.findMany({
        where: {
          id: { in: accountIds },
          ownerId: scope.ownerId,
          workspaceId: scope.workspaceId,
          isArchived: false,
        },
        select: { id: true, currency: true },
      }) : Promise.resolve([]),
      categoryIds.length ? tx.financeCategory.findMany({
        where: {
          id: { in: categoryIds },
          ownerId: scope.ownerId,
          workspaceId: scope.workspaceId,
        },
        select: { id: true, type: true },
      }) : Promise.resolve([]),
      projectIds.length && scope.workspaceId ? tx.businessProject.findMany({
        where: { id: { in: projectIds }, workspaceId: scope.workspaceId },
        select: { id: true },
      }) : Promise.resolve([]),
    ]);

    if (accounts.length !== accountIds.length) {
      return { kind: "error" as const, error: "One or more selected accounts are unavailable in this finance scope." };
    }
    if (categories.length !== categoryIds.length) {
      return { kind: "error" as const, error: "One or more selected categories are unavailable in this finance scope." };
    }
    if (projects.length !== projectIds.length) {
      return { kind: "error" as const, error: "One or more selected projects are unavailable in this finance workspace." };
    }

    const accountById = new Map(accounts.map((account) => [account.id, account]));
    const categoryById = new Map(categories.map((category) => [category.id, category]));
    for (const row of pending) {
      if (row.accountId && accountById.get(row.accountId)?.currency !== row.currency) {
        return { kind: "error" as const, error: "Each selected account must use the transaction currency." };
      }
      if (row.categoryId && categoryById.get(row.categoryId)?.type !== row.type) {
        return { kind: "error" as const, error: "Each selected category must match the transaction type." };
      }
      if (row.projectId && !scope.workspaceId) {
        return { kind: "error" as const, error: "Projects can only be selected for business finance." };
      }
    }

    const created = await tx.financeTransaction.createManyAndReturn({
      data: pending.map((row) => ({
        ownerId: scope.ownerId,
        workspaceId: scope.workspaceId,
        type: row.type,
        amount: new Prisma.Decimal(row.amount),
        currency: row.currency,
        occurredAt: new Date(`${row.occurredAt}T12:00:00.000Z`),
        description: row.description,
        reference: row.reference || null,
        importFingerprint: row.fingerprint,
        accountId: row.accountId,
        categoryId: row.categoryId,
        projectId: row.projectId,
      })),
      select: { id: true, type: true, amount: true, currency: true, description: true, projectId: true },
    });

    await tx.financeTransactionAudit.createMany({
      data: created.map((transaction) => ({
        transactionId: transaction.id,
        ownerId: scope.ownerId,
        workspaceId: scope.workspaceId,
        actorId: userId,
        action: "CREATED" as const,
        after: {
          source: "BANK_STATEMENT_IMPORT",
          type: transaction.type,
          amount: transaction.amount.toFixed(2),
          currency: transaction.currency,
          description: transaction.description,
          projectId: transaction.projectId,
        },
      })),
    });

    return {
      kind: "success" as const,
      created: created.length,
      duplicates: transactions.length - created.length,
    };
  });

  if (result.status === "not-found") return errorResponse("Finance workspace not found or access denied.", 404);
  if (result.status === "forbidden") return errorResponse("You do not have permission to import finance transactions.", 403);
  if (result.value.kind === "error") return errorResponse(result.value.error, 400);

  return NextResponse.json(result.value, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  try {
    const user = await getAppUser();
    if (!user) return errorResponse("Unauthorized.", 401);

    if (request.headers.get("content-type")?.includes("multipart/form-data")) {
      return await previewStatement(request, user.id);
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return errorResponse("Invalid import request.");
    }
    return await commitTransactions(body, user.id);
  } catch {
    return errorResponse("Unable to process this finance import.", 500);
  }
}

