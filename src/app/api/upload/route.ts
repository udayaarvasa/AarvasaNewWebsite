import { NextResponse } from "next/server"
import { getAuthUser } from "@/lib/auth-context"
import { authRateLimited } from "@/lib/rate-limit"
import {
  PROPERTY_IMAGE_UPLOAD_LIMITS,
  declaredUploadTooLarge,
  propertyImageUploadError,
} from "@/lib/property-image-upload"

const PROPERTY_UPLOAD_RATE = { maxTokens: 10, refillRatePerSecond: 10 / 3600 }

const uploadErrorResponse = (code: ReturnType<typeof propertyImageUploadError>) => {
  const errors = {
    NO_FILES: { status: 400, message: "No files provided" },
    TOO_MANY_FILES: { status: 400, message: `Maximum ${PROPERTY_IMAGE_UPLOAD_LIMITS.maxFiles} images allowed` },
    EMPTY_FILE: { status: 400, message: "Empty images are not allowed" },
    FILE_TOO_LARGE: { status: 413, message: "Each image must be 5 MB or smaller" },
    UNSUPPORTED_TYPE: { status: 415, message: "Only JPEG, PNG and WebP images are allowed" },
  } as const
  const error = code ? errors[code] : errors.NO_FILES
  return NextResponse.json({ success: false, error: error.message }, { status: error.status })
}

// POST /api/upload — Cloudinary upload
export async function POST(req: Request) {
  try {
    const user = await getAuthUser(req)
    if (!user)
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })

    if (authRateLimited(req, `property-upload:${user.id}`, PROPERTY_UPLOAD_RATE))
      return NextResponse.json({ success: false, error: "Too many upload attempts" }, { status: 429 })

    if (declaredUploadTooLarge(req.headers.get("content-length")))
      return NextResponse.json({ success: false, error: "Upload request is too large" }, { status: 413 })

    const formData = await req.formData()
    const entries = formData.getAll("files")
    const files = entries.filter((entry): entry is File => typeof entry !== "string")

    if (files.length !== entries.length)
      return NextResponse.json({ success: false, error: "Invalid file upload" }, { status: 400 })

    const validationError = propertyImageUploadError(files)
    if (validationError) return uploadErrorResponse(validationError)

    const cloudName = process.env.CLOUDINARY_CLOUD_NAME
    const uploadPreset = process.env.CLOUDINARY_UPLOAD_PRESET

    if (!cloudName || !uploadPreset) {
      return NextResponse.json(
        { success: false, error: "Cloudinary not configured. Set CLOUDINARY_CLOUD_NAME and CLOUDINARY_UPLOAD_PRESET in .env" },
        { status: 500 }
      )
    }

    const uploadedUrls: string[] = []

    for (const file of files) {
      const arrayBuffer = await file.arrayBuffer()
      const buffer = Buffer.from(arrayBuffer)
      const base64 = buffer.toString("base64")
      const dataUri = `data:${file.type};base64,${base64}`

      const uploadData = new FormData()
      uploadData.append("file", dataUri)
      uploadData.append("upload_preset", uploadPreset)
      uploadData.append("folder", "aarvasa/properties")

      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
        { method: "POST", body: uploadData }
      )

      if (!response.ok) {
        throw new Error(`CloudinaryUploadError:${response.status}`)
      }

      const data = await response.json() as { secure_url?: unknown }
      if (typeof data.secure_url !== "string" || !data.secure_url.startsWith("https://"))
        throw new Error("CloudinaryUploadError:InvalidResponse")
      uploadedUrls.push(data.secure_url)
    }

    return NextResponse.json({ success: true, urls: uploadedUrls })
  } catch (err) {
    console.error("[POST /api/upload]", err instanceof Error ? err.name : "UnknownError")
    return NextResponse.json(
      { success: false, error: "Upload failed" },
      { status: 500 }
    )
  }
}
