import { PrismaClient } from "@prisma/client";

const directUrl = process.env.DIRECT_URL;
if (!directUrl) {
  throw new Error("DIRECT_URL is required so index builds bypass the pooled connection.");
}

const prisma = new PrismaClient({ datasources: { db: { url: directUrl } } });

const indexes = [
  {
    name: "Activity_user_type_created_idx",
    sql: 'CREATE INDEX CONCURRENTLY IF NOT EXISTS "Activity_user_type_created_idx" ON "Activity"("userId", "type", "createdAt")',
  },
  {
    name: "BusinessProject_workspace_created_id_idx",
    sql: 'CREATE INDEX CONCURRENTLY IF NOT EXISTS "BusinessProject_workspace_created_id_idx" ON "BusinessProject"("workspaceId", "createdAt", "id")',
  },
  {
    name: "BusinessTask_project_created_id_idx",
    sql: 'CREATE INDEX CONCURRENTLY IF NOT EXISTS "BusinessTask_project_created_id_idx" ON "BusinessTask"("projectId", "createdAt", "id")',
  },
  {
    name: "BusinessMilestone_project_created_id_idx",
    sql: 'CREATE INDEX CONCURRENTLY IF NOT EXISTS "BusinessMilestone_project_created_id_idx" ON "BusinessMilestone"("projectId", "createdAt", "id")',
  },
  {
    name: "FinanceTransaction_owner_scope_type_currency_date_idx",
    sql: 'CREATE INDEX CONCURRENTLY IF NOT EXISTS "FinanceTransaction_owner_scope_type_currency_date_idx" ON "FinanceTransaction"("ownerId", "workspaceId", "type", "currency", "occurredAt")',
  },
  {
    name: "FinanceTransaction_owner_scope_date_idx",
    sql: 'CREATE INDEX CONCURRENTLY IF NOT EXISTS "FinanceTransaction_owner_scope_date_idx" ON "FinanceTransaction"("ownerId", "workspaceId", "occurredAt")',
  },
  {
    name: "FinanceBudget_owner_scope_start_idx",
    sql: 'CREATE INDEX CONCURRENTLY IF NOT EXISTS "FinanceBudget_owner_scope_start_idx" ON "FinanceBudget"("ownerId", "workspaceId", "startDate")',
  },
];

try {
  for (const index of indexes) {
    const rows = await prisma.$queryRaw`
      SELECT pg_index.indisvalid AS valid
      FROM pg_catalog.pg_index
      JOIN pg_catalog.pg_class ON pg_class.oid = pg_index.indexrelid
      JOIN pg_catalog.pg_namespace ON pg_namespace.oid = pg_class.relnamespace
      WHERE pg_class.relname = ${index.name}
        AND pg_namespace.nspname = current_schema()
      LIMIT 1
    `;

    if (rows[0]?.valid === true) {
      console.log(`Already ready: ${index.name}`);
      continue;
    }

    if (rows.length) {
      await prisma.$executeRawUnsafe(`DROP INDEX CONCURRENTLY IF EXISTS "${index.name}"`);
    }

    await prisma.$executeRawUnsafe(index.sql);
    console.log(`Built concurrently: ${index.name}`);
  }
} finally {
  await prisma.$disconnect();
}
