import { NextResponse } from "next/server";
import { subDays, startOfDay } from "date-fns";
import { getAppUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const user = await getAppUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const since = startOfDay(subDays(new Date(), 6));
  const [totalNotes, favorites, dailyActivities, recentActivity, aiRequests, folders] = await Promise.all([
    prisma.note.count({ where: { ownerId: user.id, isDeleted: false } }),
    prisma.note.count({ where: { ownerId: user.id, isFavorite: true, isDeleted: false } }),
    prisma.$queryRaw<Array<{ day: Date; count: number }>>`
      SELECT date_trunc('day', "createdAt") AS "day", COUNT(*)::integer AS "count"
      FROM "Activity"
      WHERE "userId" = ${user.id} AND "createdAt" >= ${since}
      GROUP BY date_trunc('day', "createdAt")
      ORDER BY "day" ASC
    `,
    prisma.activity.findMany({
      where: { userId: user.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 12,
      select: { id: true, type: true, createdAt: true },
    }),
    prisma.activity.count({ where: { userId: user.id, type: "AI_REQUESTED" } }),
    prisma.folder.count({ where: { ownerId: user.id } })
  ]);
  const activityByDay = new Map(
    dailyActivities.map((row) => [row.day.toISOString().slice(0, 10), row.count])
  );
  const daily = Array.from({ length: 7 }, (_, i) => {
    const date = startOfDay(subDays(new Date(), 6 - i));
    const key = date.toISOString().slice(0, 10);
    return { date: key, activity: activityByDay.get(key) ?? 0 };
  });
  return NextResponse.json({ totalNotes, favorites, aiRequests, folders, activity: daily, recentActivity });
}
