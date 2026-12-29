CREATE INDEX IF NOT EXISTS "Activity_user_type_created_idx"
ON "Activity"("userId", "type", "createdAt");

CREATE INDEX IF NOT EXISTS "BusinessProject_workspace_created_id_idx"
ON "BusinessProject"("workspaceId", "createdAt", "id");

CREATE INDEX IF NOT EXISTS "BusinessTask_project_created_id_idx"
ON "BusinessTask"("projectId", "createdAt", "id");

CREATE INDEX IF NOT EXISTS "BusinessMilestone_project_created_id_idx"
ON "BusinessMilestone"("projectId", "createdAt", "id");

CREATE INDEX IF NOT EXISTS "FinanceTransaction_owner_scope_type_currency_date_idx"
ON "FinanceTransaction"("ownerId", "workspaceId", "type", "currency", "occurredAt");

CREATE INDEX IF NOT EXISTS "FinanceTransaction_owner_scope_date_idx"
ON "FinanceTransaction"("ownerId", "workspaceId", "occurredAt");

CREATE INDEX IF NOT EXISTS "FinanceBudget_owner_scope_start_idx"
ON "FinanceBudget"("ownerId", "workspaceId", "startDate");
