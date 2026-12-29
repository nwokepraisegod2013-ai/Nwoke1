import { NextResponse } from "next/server";
import { z } from "zod";
import { getAppUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { resolveFinanceScope } from "@/lib/finance-scope";

const input = z.object({ content: z.string().trim().min(1).max(5000) }).strict();
type Context = { params: Promise<{ id: string }> };

async function getAuthorizedTransaction(id: string, userId: string) {
  const record = await prisma.financeTransaction.findUnique({
    where: { id },
    select: { id: true, ownerId: true, workspaceId: true },
  });
  if (!record) return null;
  const scope = await resolveFinanceScope(userId, record.workspaceId);
  if (!scope || scope.ownerId !== record.ownerId || scope.workspaceId !== record.workspaceId) return null;
  return { record, scope };
}

export async function GET(_request: Request, { params }: Context) {
  const user = await getAppUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const access = await getAuthorizedTransaction(id, user.id);
  if (!access) return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
  const [comments, history] = await Promise.all([
    prisma.financeTransactionComment.findMany({
      where: { transactionId: id }, orderBy: { createdAt: "asc" }, take: 200,
      include: { author: { select: { id: true, name: true, email: true } } },
    }),
    prisma.financeTransactionAudit.findMany({
      where: { transactionId: id, ownerId: access.scope.ownerId, workspaceId: access.scope.workspaceId },
      orderBy: { createdAt: "desc" }, take: 100,
      include: { actor: { select: { name: true, email: true } } },
    }),
  ]);
  return NextResponse.json({ comments, history }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request, { params }: Context) {
  const user = await getAppUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a comment of 1 to 5000 characters." }, { status: 400 });
  const { id } = await params;
  if (!await getAuthorizedTransaction(id, user.id)) return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
  const comment = await prisma.financeTransactionComment.create({
    data: { transactionId: id, authorId: user.id, content: parsed.data.content },
    include: { author: { select: { id: true, name: true, email: true } } },
  });
  return NextResponse.json({ comment }, { status: 201 });
}
