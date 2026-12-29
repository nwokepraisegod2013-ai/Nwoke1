import { createHash } from "node:crypto";

type CloudinaryConfig = {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
};

function getConfig(): CloudinaryConfig {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("Cloudinary storage is not configured.");
  }
  return { cloudName, apiKey, apiSecret };
}

export function isCloudinaryConfigured() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );
}

function signParams(params: Record<string, string>, apiSecret: string) {
  const payload = Object.entries(params)
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([name, value]) => `${name}=${value}`)
    .join("&");
  return createHash("sha1").update(`${payload}${apiSecret}`).digest("hex");
}

function extensionForKey(key: string) {
  const extension = key.split("/").pop()?.split(".").pop()?.toLowerCase();
  if (!extension || !/^[a-z0-9]{1,8}$/.test(extension)) {
    throw new Error("Cloudinary receipt identifier has no valid extension.");
  }
  return extension;
}

export async function putPrivateAsset(input: {
  publicId: string;
  body: Buffer;
  contentType: string;
  fileName: string;
}) {
  const config = getConfig();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signedParams = {
    public_id: input.publicId,
    timestamp,
    type: "authenticated",
  };
  const form = new FormData();
  const fileBytes = Uint8Array.from(input.body);
  form.set("file", new Blob([fileBytes.buffer], { type: input.contentType }), input.fileName);
  form.set("api_key", config.apiKey);
  form.set("public_id", input.publicId);
  form.set("timestamp", timestamp);
  form.set("type", "authenticated");
  form.set("signature", signParams(signedParams, config.apiSecret));

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/raw/upload`,
    { method: "POST", body: form, cache: "no-store" }
  );
  if (!response.ok) throw new Error(`Cloudinary upload failed (${response.status}).`);
  const result = await response.json() as { public_id?: string; resource_type?: string; type?: string };
  if (
    result.public_id !== input.publicId ||
    result.resource_type !== "raw" ||
    result.type !== "authenticated"
  ) {
    throw new Error("Cloudinary returned unexpected receipt metadata.");
  }
}

export async function deletePrivateAsset(publicId: string) {
  const config = getConfig();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signedParams = {
    invalidate: "true",
    public_id: publicId,
    timestamp,
    type: "authenticated",
  };
  const form = new FormData();
  form.set("api_key", config.apiKey);
  form.set("public_id", publicId);
  form.set("timestamp", timestamp);
  form.set("type", "authenticated");
  form.set("invalidate", "true");
  form.set("signature", signParams(signedParams, config.apiSecret));

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/raw/destroy`,
    { method: "POST", body: form, cache: "no-store" }
  );
  if (!response.ok) throw new Error(`Cloudinary deletion failed (${response.status}).`);
  const result = await response.json() as { result?: string };
  if (result.result !== "ok" && result.result !== "not found") {
    throw new Error("Cloudinary did not confirm receipt deletion.");
  }
}

export function createPrivateAssetDownloadUrl(input: {
  publicId: string;
  expiresSeconds?: number;
}) {
  const config = getConfig();
  const timestamp = Math.floor(Date.now() / 1000);
  const expiresAt = timestamp + Math.max(30, Math.min(input.expiresSeconds ?? 300, 900));
  const signedParams = {
    attachment: "true",
    expires_at: String(expiresAt),
    format: extensionForKey(input.publicId),
    public_id: input.publicId,
    timestamp: String(timestamp),
    type: "authenticated",
  };
  const signature = signParams(signedParams, config.apiSecret);
  const query = new URLSearchParams({
    ...signedParams,
    api_key: config.apiKey,
    signature,
  });
  return `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/raw/download?${query.toString()}`;
}
