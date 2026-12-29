import { NextResponse } from "next/server";
import { z } from "zod";
import { getAppUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { askGemini } from "@/lib/gemini";
import { consumeAiRequest } from "@/lib/ai-rate-limit";

const schema = z.object({
  prompt: z.string().trim().min(1).max(12_000),
  context: z.string().max(24_000).optional(),
}).strict();

export async function POST(req: Request) {
  const user = await getAppUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid AI request." }, { status: 400 });

  try {
    const rate = await consumeAiRequest(user.id);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "AI request limit reached. Try again shortly." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfter), "Cache-Control": "no-store" } }
      );
    }
  } catch {
    return NextResponse.json({ error: "AI service is temporarily unavailable." }, { status: 503 });
  }

  try {
    const answer = await askGemini(parsed.data.prompt, parsed.data.context || "");
    await prisma.activity.create({ data: { userId: user.id, type: "AI_REQUESTED", metadata: { promptLength: parsed.data.prompt.length } } });
    return NextResponse.json({ answer });
  } catch {
    return NextResponse.json({ error: "AI service unavailable. Please try again later." }, { status: 503 });
  }
}
