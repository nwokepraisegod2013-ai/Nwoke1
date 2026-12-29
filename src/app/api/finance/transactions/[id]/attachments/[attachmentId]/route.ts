import { NextResponse } from "next/server";
import { getAppUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { resolveFinanceScope } from "@/lib/finance-scope";
import { createPrivateAssetDownloadUrl, deletePrivateAsset } from "@/lib/cloudinary-storage";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string; attachmentId: string }> };

export async function GET(_request: Request, { params }: Context) {
  const user = await getAppUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id, attachmentId } = await params;
  const attachment = await prisma.financeTransactionAttachment.findFirst({
    where: { id: attachmentId, transactionId: id },
    select: { fileName: true, contentType: true, data: true, storageKey: true, transaction: { select: { ownerId: true, workspaceId: true } } },
  });
  if (!attachment) return NextResponse.json({ error: "Receipt not found." }, { status: 404 });
  const scope = await resolveFinanceScope(user.id, attachment.transaction.workspaceId);
  if (!scope || scope.ownerId !== attachment.transaction.ownerId) return NextResponse.json({ error: "Receipt not found." }, { status: 404 });
  if (attachment.storageKey) {
    try {
      const downloadUrl = createPrivateAssetDownloadUrl({ publicId: attachment.storageKey, expiresSeconds: 300 });
      return NextResponse.redirect(downloadUrl, { headers: { "Cache-Control": "private, no-store" } });
    } catch {
      return NextResponse.json({ error: "Receipt storage is temporarily unavailable." }, { status: 503 });
    }
  }
  if (!attachment.data) return NextResponse.json({ error: "Receipt data is unavailable." }, { status: 410 });
  const safeName = attachment.fileName.replace(/["\r\n]/g, "_");
  return new Response(new Uint8Array(attachment.data), { headers: { "Content-Type": attachment.contentType, "Content-Disposition": `attachment; filename="${safeName}"`, "Content-Length": String(attachment.data.byteLength), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

export async function DELETE(_request: Request, { params }: Context) {
  const user = await getAppUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id, attachmentId } = await params;
  const transaction = await prisma.financeTransaction.findUnique({ where: { id }, select: { ownerId: true, workspaceId: true } });
  if (!transaction) return NextResponse.json({ error: "Receipt not found." }, { status: 404 });
  const scope = await resolveFinanceScope(user.id, transaction.workspaceId);
  if (!scope || !scope.canManage || scope.ownerId !== transaction.ownerId) return NextResponse.json({ error: "Receipt not found or access denied." }, { status: 404 });
  const attachment = await prisma.financeTransactionAttachment.findFirst({
    where: { id: attachmentId, transactionId: id },
    select: { id: true, storageKey: true },
  });
  if (!attachment) return NextResponse.json({ error: "Receipt not found." }, { status: 404 });
  if (attachment.storageKey) {
    try {
      await deletePrivateAsset(attachment.storageKey);
    } catch {
      return NextResponse.json({ error: "Receipt storage is temporarily unavailable." }, { status: 503 });
    }
  }
  await prisma.financeTransactionAttachment.delete({ where: { id: attachment.id } });
  return NextResponse.json({ success: true });
}
