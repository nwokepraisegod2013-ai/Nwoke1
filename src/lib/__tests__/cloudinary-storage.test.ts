import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createPrivateAssetDownloadUrl,
  putPrivateAsset,
} from "@/lib/cloudinary-storage";

const envKeys = [
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
] as const;
const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));

beforeEach(() => {
  process.env.CLOUDINARY_CLOUD_NAME = "nwoke-test";
  process.env.CLOUDINARY_API_KEY = "test-api-key";
  process.env.CLOUDINARY_API_SECRET = "test-api-secret";
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of envKeys) {
    const value = originalEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("private Cloudinary receipts", () => {
  it("creates a short lived authenticated raw download URL", () => {
    const url = new URL(createPrivateAssetDownloadUrl({
      publicId: "finance/receipts/transaction-1/receipt-1.pdf",
      expiresSeconds: 300,
    }));

    expect(url.origin).toBe("https://api.cloudinary.com");
    expect(url.pathname).toBe("/v1_1/nwoke-test/raw/download");
    expect(url.searchParams.get("public_id")).toBe("finance/receipts/transaction-1/receipt-1.pdf");
    expect(url.searchParams.get("type")).toBe("authenticated");
    expect(url.searchParams.get("format")).toBe("pdf");
    expect(url.searchParams.get("attachment")).toBe("true");
    expect(url.searchParams.get("api_key")).toBe("test-api-key");
    expect(url.searchParams.get("signature")).toMatch(/^[a-f0-9]{40}$/);
    expect(url.searchParams.get("expires_at")).toBeTruthy();
  });

  it("uploads receipts as signed authenticated raw assets", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      public_id: "finance/receipts/transaction-1/receipt-1.pdf",
      resource_type: "raw",
      type: "authenticated",
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await putPrivateAsset({
      publicId: "finance/receipts/transaction-1/receipt-1.pdf",
      body: Buffer.from("receipt bytes"),
      contentType: "application/pdf",
      fileName: "receipt.pdf",
    });

    const [url, request] = fetchMock.mock.calls[0];
    const form = request?.body as FormData;
    const timestamp = String(form.get("timestamp"));
    const signedPayload = [
      `public_id=${form.get("public_id")}`,
      `timestamp=${timestamp}`,
      `type=${form.get("type")}`,
    ].sort().join("&");
    const expectedSignature = createHash("sha1")
      .update(`${signedPayload}test-api-secret`)
      .digest("hex");

    expect(String(url)).toBe("https://api.cloudinary.com/v1_1/nwoke-test/raw/upload");
    expect(form.get("type")).toBe("authenticated");
    expect(form.get("api_key")).toBe("test-api-key");
    expect(form.get("signature")).toBe(expectedSignature);
    expect(String(form.get("signature"))).not.toContain("test-api-secret");
  });
});
