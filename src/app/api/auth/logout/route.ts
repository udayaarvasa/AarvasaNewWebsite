import { cookies } from "next/headers"
import { NextResponse } from "next/server"

export async function GET() {
  const cookieStore = await cookies();

  const cookiesToDelete = [
    "authjs.session-token",
    "__Secure-authjs.session-token",
    "next-auth.session-token",
    "__Secure-next-auth.session-token",
    "authjs.callback-url",
    "__Secure-authjs.callback-url",
    "authjs.csrf-token",
    "__Secure-authjs.csrf-token"
  ];

  // 1. Delete cookies from the async cookie store
  for (const cookieName of cookiesToDelete) {
    try {
      cookieStore.delete(cookieName);
    } catch {
      // Ignore errors if delete fails
    }
  }

  // 2. Redirect to the home page with a relative Location. Behind CloudFront
  //    and the load balancer, request.url carries the container's own address
  //    (http://ip-…ec2.internal:3000), which visitors cannot reach. A relative
  //    Location keeps the browser on the public domain it came from.
  const response = new NextResponse(null, { status: 303, headers: { Location: "/" } });

  // 3. Force expire the cookies in the response headers to be absolutely sure
  cookiesToDelete.forEach(name => {
    response.cookies.set(name, "", {
      path: "/",
      expires: new Date(0),
      maxAge: 0,
      secure: true,
      httpOnly: true
    });
    response.cookies.set(name, "", {
      path: "/",
      expires: new Date(0),
      maxAge: 0,
      secure: false,
      httpOnly: true
    });
  });

  // 4. Prevent caching of this API response
  response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("Expires", "0");

  return response;
}
