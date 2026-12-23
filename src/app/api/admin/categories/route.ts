import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import type { Session } from "next-auth";
import { authOptions } from "@/lib/auth/config";
import { DIJES_CATEGORY } from "@/lib/categories";

export async function GET(req: Request) {
  const session = (await getServerSession(authOptions as any)) as Session | null;
  if (!session || session.user?.role !== "ADMIN") {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  let categories = await prisma.category.findMany({
    select: { id: true, name: true, slug: true },
    orderBy: { name: "asc" },
  });

  if (categories.length > 0 && !categories.some((c) => c.slug === DIJES_CATEGORY.slug)) {
    await prisma.category.createMany({
      data: [{ ...DIJES_CATEGORY }],
      skipDuplicates: true,
    });
    categories = await prisma.category.findMany({
      select: { id: true, name: true, slug: true },
      orderBy: { name: "asc" },
    });
  }

  return NextResponse.json(categories);
}
