import { cookies } from "next/headers"
import { NextResponse } from "next/server"
import { AUTH_COOKIES, isAuthCookie, mustBeSecure } from "@/lib/auth-cookies"

export async function GET() {
  const cookieStore = await cookies()

  // Every auth cookie the browser sent, chunks included, plus the known base names.
  const names = new Set<string>(AUTH_COOKIES)
  for (const { name } of cookieStore.getAll()) if (isAuthCookie(name)) names.add(name)

  // Redirect to the home page with a relative Location. Behind CloudFront and
  // the load balancer, request.url carries the container's own address
  // (http://ip-…ec2.internal:3000), which visitors cannot reach. A relative
  // Location keeps the browser on the public domain it came from.
  const response = new NextResponse(null, { status: 303, headers: { Location: "/" } })

  // Exactly one expiring Set-Cookie per name, Secure where the prefix demands
  // it. (Setting a name twice keeps only the last call, which is how the Secure
  // flag was lost and the session cookie survived sign-out.)
  for (const name of names) {
    response.cookies.set(name, "", {
      path: "/",
      expires: new Date(0),
      maxAge: 0,
      httpOnly: true,
      sameSite: "lax",
      secure: mustBeSecure(name),
    })
  }

  response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate")
  response.headers.set("Pragma", "no-cache")
  response.headers.set("Expires", "0")

  return response
}
