import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { CSV_FIELDS, validateCsvProfile } from "@/lib/shipping/csv-format";
import { getCsvProfile } from "@/lib/shipping/bulk-export";
import { shippingAdmin, shippingFailure } from "@/lib/shipping/admin-response";
import { ShippingError } from "@/lib/shipping/settings";

export async function GET() {
  if (!(await shippingAdmin()))
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(
      { profile: await getCsvProfile(), fields: CSV_FIELDS },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return shippingFailure(error);
  }
}
export async function PUT(req: Request) {
  if (!(await shippingAdmin()))
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  try {
    let profile;
    try {
      profile = validateCsvProfile(await req.json());
    } catch (error) {
      throw new ShippingError(
        error instanceof Error ? error.message : "Perfil inválido.",
      );
    }
    const config = {
      ...profile,
      columns: profile.columns.map((column) => ({ ...column })),
    };
    await prisma.shippingCsvProfile.upsert({
      where: { id: "micorreo" },
      create: { id: "micorreo", config },
      update: { config },
    });
    return NextResponse.json(
      { profile },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return shippingFailure(error);
  }
}
