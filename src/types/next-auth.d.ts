import { type DefaultSession } from "next-auth"

/** Mirrors the Prisma `Role` enum; kept literal so this file needs no generated client. */
export type UserRole = "USER" | "AGENT" | "BUILDER" | "ADMIN"

export type ExtendedUser = DefaultSession["user"] & {
  id: string
  role: UserRole
}

declare module "next-auth" {
  interface Session {
    user: ExtendedUser
  }
  interface User {
    role?: UserRole
  }
}
