import { createHash, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const databaseUrl = process.env.DIRECT_URL;
if (!databaseUrl) throw new Error("DIRECT_URL is required for the receipt backfill.");

const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
const apiKey = process.env.CLOUDINARY_API_KEY;
const apiSecret = process.env.CLOUDINARY_API_SECRET;
if (!cloudName || !apiKey || !apiSecret) {
  throw new Error("Configure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET first.");
}

const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });

function signature(params) {
  const payload = Object.entries(params)
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([name, value]) => `${name}=${value}`)
    .join("&");
  return createHash("sha1").update(`${payload}${apiSecret}`).digest("hex");
}

function fileExtension(contentType) {
  if (contentType === "application/pdf") return "pdf";
  if (contentType === "image/jpeg") return "jpg";
  if (contentType === "image/png") return "png";
  if (contentType === "image/webp") return "webp";
  throw new Error("A receipt has an unsupported content type.");
}

async function upload(publicId, bytes, contentType, fileName) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signedParams = { public_id: publicId, timestamp, type: "authenticated" };
  const form = new FormData();
  const fileBytes = Uint8Array.from(bytes);
  form.set("file", new Blob([fileBytes.buffer], { type: contentType }), fileName);
  form.set("api_key", apiKey);
  form.set("public_id", publicId);
  form.set("timestamp", timestamp);
  form.set("type", "authenticated");
  form.set("signature", signature(signedParams));
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/raw/upload`, {
    method: "POST",
    body: form,
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Cloudinary upload failed (${response.status}).`);
  const result = await response.json();
  if (result.public_id !== publicId || result.resource_type !== "raw" || result.type !== "authenticated") {
    throw new Error("Cloudinary returned unexpected receipt metadata.");
  }
}

async function deleteAsset(publicId) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signedParams = { invalidate: "true", public_id: publicId, timestamp, type: "authenticated" };
  const form = new FormData();
  form.set("api_key", apiKey);
  form.set("public_id", publicId);
  form.set("timestamp", timestamp);
  form.set("type", "authenticated");
  form.set("invalidate", "true");
  form.set("signature", signature(signedParams));
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/raw/destroy`, {
    method: "POST",
    body: form,
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Cloudinary cleanup failed (${response.status}).`);
  const result = await response.json();
  if (result.result !== "ok" && result.result !== "not found") {
    throw new Error("Cloudinary did not confirm receipt cleanup.");
  }
}

let migrated = 0;
let cursor = "";
try {
  while (true) {
    const batch = await prisma.financeTransactionAttachment.findMany({
      where: {
        id: cursor ? { gt: cursor } : undefined,
        storageKey: null,
        data: { not: null },
      },
      orderBy: { id: "asc" },
      take: 12,
      select: { id: true, transactionId: true, fileName: true, contentType: true, data: true },
    });
    if (!batch.length) break;
    cursor = batch[batch.length - 1].id;

    for (let offset = 0; offset < batch.length; offset += 3) {
      await Promise.all(batch.slice(offset, offset + 3).map(async (attachment) => {
        if (!attachment.data) return;
        const publicId = `finance/receipts/${attachment.transactionId}/${randomUUID()}.${fileExtension(attachment.contentType)}`;
        const bytes = Buffer.from(attachment.data);
        await upload(publicId, bytes, attachment.contentType, attachment.fileName);
        try {
          const result = await prisma.financeTransactionAttachment.updateMany({
            where: { id: attachment.id, storageKey: null },
            data: { storageKey: publicId, data: null },
          });
          if (result.count === 0) {
            await deleteAsset(publicId);
            return;
          }
          migrated += 1;
        } catch (error) {
          await deleteAsset(publicId).catch(() => undefined);
          throw error;
        }
      }));
    }
    console.log(`Moved ${migrated} receipt files so far.`);
  }
  console.log(`Receipt backfill complete. Moved ${migrated} files.`);
} finally {
  await prisma.$disconnect();
}
