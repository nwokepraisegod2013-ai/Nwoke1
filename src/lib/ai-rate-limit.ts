import { prisma } from "@/lib/prisma";

function configuredLimit() {
  const value = Number(process.env.AI_REQUESTS_PER_MINUTE ?? 10);
  return Number.isInteger(value) && value >= 1 && value <= 120 ? value : 10;
}

export async function consumeAiRequest(userId: string) {
  const now = new Date();
  const windowStart = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
  const [row] = await prisma.$queryRaw<Array<{ requestCount: number }>>`
    INSERT INTO "AiRateLimit" ("userId", "windowStart", "requestCount")
    VALUES (${userId}, ${windowStart}, 1)
    ON CONFLICT ("userId", "windowStart")
    DO UPDATE SET "requestCount" = "AiRateLimit"."requestCount" + 1
    RETURNING "requestCount"
  `;
  const limit = configuredLimit();
  if (row.requestCount === 1) {
    await prisma.aiRateLimit.deleteMany({
      where: {
        userId,
        windowStart: { lt: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
      },
    });
  }
  return {
    allowed: row.requestCount <= limit,
    limit,
    retryAfter: Math.max(1, Math.ceil((windowStart.getTime() + 60_000 - now.getTime()) / 1000)),
  };
}
