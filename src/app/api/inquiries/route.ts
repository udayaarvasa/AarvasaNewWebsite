import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth-context"
import { createInquiry } from "@/lib/services/property.service"
import { inquirySchema } from "@/lib/validations/property"
import { authRateLimited, INQUIRY_LIMIT } from "@/lib/rate-limit"

// POST /api/inquiries
export async function POST(req: Request) {
  try {
    // Anonymous submissions are allowed, so the budget is per address (see clientIp).
    if (authRateLimited(req, "inquiry", INQUIRY_LIMIT))
      return NextResponse.json({ success: false, error: "Too many enquiries. Please try again later." }, { status: 429 })

    const user = await getAuthUser(req)
    const body = await req.json()

    const parsed = inquirySchema.safeParse(body)
    if (!parsed.success)
      return NextResponse.json(
        { success: false, error: parsed.error.flatten().fieldErrors },
        { status: 400 }
      )

    const inquiry = await createInquiry({
      ...parsed.data,
      userId: user?.id,
    })
    if (!inquiry)
      return NextResponse.json({ success: false, error: "Property not found" }, { status: 404 })

    return NextResponse.json({ success: true, data: inquiry }, { status: 201 })
  } catch (err) {
    console.error("[POST /api/inquiries]", err)
    return NextResponse.json({ success: false, error: "Server error" }, { status: 500 })
  }
}
