import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth-context"
import { isRateLimited } from "@/lib/ai/rate-limiter"
import {
  PROPERTY_IMAGE_REQUEST_ERRORS,
  PROPERTY_UPLOAD_RATE,
  parsePropertyImageUpload,
  propertyUploadRateKey,
} from "@/lib/property-image-upload"

// POST /api/upload — Cloudinary upload of listing photos for a signed-in account.
export async function POST(req: Request) {
  try {
    const user = await getAuthUser(req)
    if (!user)
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })

    if (isRateLimited(propertyUploadRateKey(user.id), PROPERTY_UPLOAD_RATE))
      return NextResponse.json({ success: false, error: "Too many upload attempts" }, { status: 429 })

    // Size, count, type and file signatures are all checked before anything is sent on.
    const parsed = await parsePropertyImageUpload(req)
    if (!parsed.ok) {
      const { status, message } = PROPERTY_IMAGE_REQUEST_ERRORS[parsed.error]
      return NextResponse.json({ success: false, error: message }, { status })
    }

    const cloudName = process.env.CLOUDINARY_CLOUD_NAME
    const uploadPreset = process.env.CLOUDINARY_UPLOAD_PRESET
    if (!cloudName || !uploadPreset) {
      console.error("[POST /api/upload] image hosting is not configured")
      return NextResponse.json({ success: false, error: "Image uploads are not available right now" }, { status: 503 })
    }

    const uploadedUrls: string[] = []
    for (const file of parsed.files) {
      // The type is the one the bytes were verified to be, never the browser's claim.
      const dataUri = `data:${file.type};base64,${Buffer.from(file.bytes).toString("base64")}`
      const uploadData = new FormData()
      uploadData.append("file", dataUri)
      uploadData.append("upload_preset", uploadPreset)
      uploadData.append("folder", "aarvasa/properties")

      const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, { method: "POST", body: uploadData })
      if (!response.ok) throw new Error(`CloudinaryUploadError:${response.status}`)

      const data = (await response.json()) as { secure_url?: unknown }
      if (typeof data.secure_url !== "string" || !data.secure_url.startsWith("https://"))
        throw new Error("CloudinaryUploadError:InvalidResponse")
      uploadedUrls.push(data.secure_url)
    }

    return NextResponse.json({ success: true, urls: uploadedUrls })
  } catch (err) {
    console.error("[POST /api/upload]", err instanceof Error ? err.message.split(":")[0] : "UnknownError")
    return NextResponse.json({ success: false, error: "Upload failed" }, { status: 500 })
  }
}
