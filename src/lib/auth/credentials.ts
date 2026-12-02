import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";

/** Authenticate every password sign-in against an existing database account. */
export async function authorizeCredentials(
  credentials: { email?: string; password?: string } | undefined,
) {
  if (!credentials?.email || !credentials?.password) {
    throw new Error("Email y contraseña son requeridos");
  }

  const user = await prisma.user.findUnique({
    where: { email: credentials.email },
  });
  if (
    !user?.password ||
    !(await bcrypt.compare(credentials.password, user.password))
  ) {
    throw new Error("Credenciales inválidas");
  }

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
}
