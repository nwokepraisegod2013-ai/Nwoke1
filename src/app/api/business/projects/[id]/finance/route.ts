import { NextResponse } from "next/server";
import { FinanceTransactionType, Prisma } from "@prisma/client";
import { getAppUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { getBusinessWorkspaceAccess } from "@/lib/business-access";
import { resolveFinanceScope } from "@/lib/finance-scope";

type Context = { params: Promise<{ id: string }> };
const zero = new Prisma.Decimal(0);

export async function GET(_request: Request, { params }: Context) {
  const user = await getAppUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const project = await prisma.businessProject.findUnique({
    where: { id },
    select: { id: true, name: true, workspaceId: true },
  });
  if (!project || !await getBusinessWorkspaceAccess(user.id, project.workspaceId)) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const financeScope = await resolveFinanceScope(user.id, project.workspaceId);
  if (!financeScope) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  const [groups, transactions, taskCounts, milestones] = await Promise.all([
    prisma.financeTransaction.groupBy({
      by: ["currency", "type"],
      where: { projectId: id, workspaceId: project.workspaceId },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.financeTransaction.findMany({
      where: { projectId: id, workspaceId: project.workspaceId },
      orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
      take: 50,
      select: { id: true, type: true, amount: true, currency: true, description: true, occurredAt: true, category: { select: { name: true } } },
    }),
    prisma.businessTask.groupBy({ by: ["status"], where: { projectId: id }, _count: { _all: true } }),
    prisma.businessMilestone.findMany({ where: { projectId: id }, select: { id: true, status: true } }),
  ]);
  const currencies = [...new Set(groups.map((group) => group.currency))].sort();
  const financials = currencies.map((currency) => {
    const income = groups.find((group) => group.currency === currency && group.type === FinanceTransactionType.INCOME)?._sum.amount ?? zero;
    const expenses = groups.find((group) => group.currency === currency && group.type === FinanceTransactionType.EXPENSE)?._sum.amount ?? zero;
    return { currency, income: income.toFixed(2), expenses: expenses.toFixed(2), net: income.minus(expenses).toFixed(2) };
  });
  const totalTasks = taskCounts.reduce((sum, group) => sum + group._count._all, 0);
  const completeTasks = taskCounts.find((group) => group.status === "DONE")?._count._all ?? 0;
  const completeMilestones = milestones.filter((milestone) => milestone.status === "COMPLETED").length;
  return NextResponse.json({
    project,
    canManageFinance: financeScope.canManage,
    financials,
    progress: { tasks: totalTasks, completedTasks: completeTasks, taskPercent: totalTasks ? Math.round(completeTasks / totalTasks * 100) : 0, milestones: milestones.length, completedMilestones: completeMilestones, milestonePercent: milestones.length ? Math.round(completeMilestones / milestones.length * 100) : 0 },
    transactionCount: groups.reduce((sum, group) => sum + group._count._all, 0),
    transactions: transactions.map((transaction) => ({ ...transaction, amount: transaction.amount.toFixed(2) })),
  }, { headers: { "Cache-Control": "private, no-store" } });
}
