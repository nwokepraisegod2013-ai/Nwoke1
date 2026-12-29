import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getAppUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { resolveFinanceScope } from "@/lib/finance-scope";
import { deletePrivateAsset, isCloudinaryConfigured, putPrivateAsset } from "@/lib/cloudinary-storage";

export const runtime = "nodejs";
const MAX_SIZE = 5 * 1024 * 1024;
const TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  const user = await getAppUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const transaction = await prisma.financeTransaction.findUnique({ where: { id }, select: { id: true, ownerId: true, workspaceId: true } });
  if (!transaction) return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
  const scope = await resolveFinanceScope(user.id, transaction.workspaceId);
  if (!scope || scope.ownerId !== transaction.ownerId) return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
  const attachments = await prisma.financeTransactionAttachment.findMany({
    where: { transactionId: id }, orderBy: { createdAt: "desc" },
    select: { id: true, fileName: true, contentType: true, size: true, createdAt: true },
    take: 50,
  });
  return NextResponse.json({ attachments }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request, { params }: Context) {
  const user = await getAppUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const transaction = await prisma.financeTransaction.findUnique({ where: { id }, select: { id: true, ownerId: true, workspaceId: true } });
  if (!transaction) return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
  const scope = await resolveFinanceScope(user.id, transaction.workspaceId);
  if (!scope || !scope.canManage || scope.ownerId !== transaction.ownerId) return NextResponse.json({ error: "Transaction not found or access denied." }, { status: 404 });
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_SIZE + 100_000) return NextResponse.json({ error: "Receipt upload exceeds the 5 MB limit." }, { status: 413 });
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a receipt file." }, { status: 400 });
  if (file.size < 1 || file.size > MAX_SIZE || !TYPES.has(file.type)) return NextResponse.json({ error: "Use a PDF, JPEG, PNG or WebP file up to 5 MB." }, { status: 400 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const valid = file.type === "application/pdf" ? bytes.subarray(0, 5).toString() === "%PDF-"
    : file.type === "image/png" ? bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
    : file.type === "image/jpeg" ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    : bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP";
  if (!valid) return NextResponse.json({ error: "The file contents do not match its type." }, { status: 400 });
  const safeName = file.name.replace(/[\\/\r\n\0]/g, "_").slice(0, 255) || "receipt";
  if (!isCloudinaryConfigured()) {
    const attachment = await prisma.financeTransactionAttachment.create({
      data: {
        transactionId: id,
        createdById: user.id,
        fileName: safeName,
        contentType: file.type,
        size: bytes.length,
        data: bytes,
      },
      select: { id: true, fileName: true, contentType: true, size: true, createdAt: true },
    });
    return NextResponse.json({ attachment }, { status: 201 });
  }

  const extension = file.type === "application/pdf" ? "pdf"
    : file.type === "image/jpeg" ? "jpg"
    : file.type === "image/png" ? "png"
    : "webp";
  const storageKey = `finance/receipts/${id}/${randomUUID()}.${extension}`;
  try {
    await putPrivateAsset({
      publicId: storageKey,
      body: bytes,
      contentType: file.type,
      fileName: safeName,
    });
    const attachment = await prisma.financeTransactionAttachment.create({
      data: {
        transactionId: id,
        createdById: user.id,
        fileName: safeName,
        contentType: file.type,
        size: bytes.length,
        storageKey,
      },
      select: { id: true, fileName: true, contentType: true, size: true, createdAt: true },
    });
    return NextResponse.json({ attachment }, { status: 201 });
  } catch {
    await deletePrivateAsset(storageKey).catch(() => undefined);
    return NextResponse.json({ error: "Receipt upload failed. Please try again." }, { status: 503 });
  }
}
