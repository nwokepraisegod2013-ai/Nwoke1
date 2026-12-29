import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn(),
    aiRateLimit: { deleteMany: vi.fn() },
  },
}));

import { prisma } from "@/lib/prisma";
import { consumeAiRequest } from "@/lib/ai-rate-limit";

describe("AI request limit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.AI_REQUESTS_PER_MINUTE;
    vi.mocked(prisma.aiRateLimit.deleteMany).mockResolvedValue({ count: 0 });
  });

  it("allows requests within the shared minute window", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ requestCount: 1 }]);
    const result = await consumeAiRequest("user-1");
    expect(result.allowed).toBe(true);
    expect(result.limit).toBe(10);
    expect(prisma.aiRateLimit.deleteMany).toHaveBeenCalledWith({
      where: {
        userId: "user-1",
        windowStart: { lt: expect.any(Date) },
      },
    });
  });

  it("rejects requests above the per-user limit", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ requestCount: 11 }]);
    const result = await consumeAiRequest("user-1");
    expect(result.allowed).toBe(false);
    expect(result.retryAfter).toBeGreaterThan(0);
  });

  it("honors a valid configured limit", async () => {
    process.env.AI_REQUESTS_PER_MINUTE = "2";
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ requestCount: 3 }]);
    expect((await consumeAiRequest("user-1")).allowed).toBe(false);
  });
});
