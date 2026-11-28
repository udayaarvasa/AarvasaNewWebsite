/**
 * Server-side rules for the legacy property-image upload (POST /api/upload).
 *
 * Everything here runs before a byte reaches Cloudinary, and the request body is
 * never held beyond `maxRequestBytes`: the declared Content-Length is checked
 * first, and the body is then read as a stream and cut off at the limit, so a
 * missing, chunked or understated Content-Length buys nothing. Each file must
 * also start with the signature of the type it claims (JPEG, PNG or WebP); the
 * browser-declared type alone is not trusted.
 */
export const PROPERTY_IMAGE_UPLOAD_LIMITS = {
  maxFiles: 6,
  maxFileBytes: 5 * 1024 * 1024,
  // Leaves room for multipart boundaries and headers around six maximum-size files.
  maxRequestBytes: 32 * 1024 * 1024,
  acceptedTypes: ["image/jpeg", "image/png", "image/webp"],
} as const;

export type AcceptedImageType = (typeof PROPERTY_IMAGE_UPLOAD_LIMITS.acceptedTypes)[number];

export type PropertyImageUploadError =
  | "NO_FILES"
  | "TOO_MANY_FILES"
  | "EMPTY_FILE"
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_TYPE";

export type PropertyImageRequestError =
  | PropertyImageUploadError
  | "NOT_MULTIPART"
  | "BODY_TOO_LARGE"
  | "INVALID_BODY"
  | "SIGNATURE_MISMATCH";

export function propertyImageUploadError(
  files: readonly Pick<File, "size" | "type">[],
): PropertyImageUploadError | null {
  if (files.length === 0) return "NO_FILES";
  if (files.length > PROPERTY_IMAGE_UPLOAD_LIMITS.maxFiles) return "TOO_MANY_FILES";

  for (const file of files) {
    if (file.size <= 0) return "EMPTY_FILE";
    if (file.size > PROPERTY_IMAGE_UPLOAD_LIMITS.maxFileBytes) return "FILE_TOO_LARGE";
    if (!(PROPERTY_IMAGE_UPLOAD_LIMITS.acceptedTypes as readonly string[]).includes(file.type.toLowerCase())) {
      return "UNSUPPORTED_TYPE";
    }
  }
  return null;
}

export function declaredUploadTooLarge(contentLength: string | null): boolean {
  if (contentLength === null) return false;
  if (!/^\d+$/.test(contentLength)) return true;
  return Number(contentLength) > PROPERTY_IMAGE_UPLOAD_LIMITS.maxRequestBytes;
}

/**
 * Read a request body, giving up as soon as it passes `maxBytes`. Returns null
 * when the body is larger than allowed; the rest of the stream is cancelled
 * rather than read.
 */
export async function readBodyWithinLimit(req: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!req.body) return new Uint8Array(new ArrayBuffer(0));
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/** The image type the bytes actually are, from their signature, or null. */
export function detectImageType(bytes: Uint8Array): AcceptedImageType | null {
  const at = (i: number, ...sig: number[]) => sig.every((b, k) => bytes[i + k] === b);
  if (bytes.length >= 3 && at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (bytes.length >= 8 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  // "RIFF" <size> "WEBP"
  if (bytes.length >= 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

export type CheckedImage = { bytes: Uint8Array; type: AcceptedImageType };

/**
 * Parse and check an upload request. Every limit is applied before the files
 * are handed on, and the body is never buffered past `maxRequestBytes`.
 */
export async function parsePropertyImageUpload(
  req: Request,
): Promise<{ ok: true; files: CheckedImage[] } | { ok: false; error: PropertyImageRequestError }> {
  const contentType = req.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data;\s*boundary=/i.test(contentType)) return { ok: false, error: "NOT_MULTIPART" };
  if (declaredUploadTooLarge(req.headers.get("content-length"))) return { ok: false, error: "BODY_TOO_LARGE" };

  const body = await readBodyWithinLimit(req, PROPERTY_IMAGE_UPLOAD_LIMITS.maxRequestBytes);
  if (!body) return { ok: false, error: "BODY_TOO_LARGE" };

  let form: FormData;
  try {
    form = await new Response(body, { headers: { "content-type": contentType } }).formData();
  } catch {
    return { ok: false, error: "INVALID_BODY" };
  }

  const entries = form.getAll("files");
  const files = entries.filter((entry): entry is File => typeof entry !== "string");
  if (files.length !== entries.length) return { ok: false, error: "INVALID_BODY" };

  const declared = propertyImageUploadError(files);
  if (declared) return { ok: false, error: declared };

  const checked: CheckedImage[] = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const actual = detectImageType(bytes);
    if (!actual) return { ok: false, error: "UNSUPPORTED_TYPE" };
    if (actual !== file.type.toLowerCase()) return { ok: false, error: "SIGNATURE_MISMATCH" };
    checked.push({ bytes, type: actual });
  }
  return { ok: true, files: checked };
}

/** What the visitor is told for each refusal: status and a message that names no internals. */
export const PROPERTY_IMAGE_REQUEST_ERRORS: Readonly<Record<PropertyImageRequestError, { status: number; message: string }>> = {
  NOT_MULTIPART: { status: 400, message: "Invalid file upload" },
  INVALID_BODY: { status: 400, message: "Invalid file upload" },
  NO_FILES: { status: 400, message: "No files provided" },
  TOO_MANY_FILES: { status: 400, message: `Maximum ${PROPERTY_IMAGE_UPLOAD_LIMITS.maxFiles} images allowed` },
  EMPTY_FILE: { status: 400, message: "Empty images are not allowed" },
  FILE_TOO_LARGE: { status: 413, message: "Each image must be 5 MB or smaller" },
  BODY_TOO_LARGE: { status: 413, message: "Upload request is too large" },
  UNSUPPORTED_TYPE: { status: 415, message: "Only JPEG, PNG and WebP images are allowed" },
  SIGNATURE_MISMATCH: { status: 415, message: "Only JPEG, PNG and WebP images are allowed" },
};

/**
 * Per-account upload budget. Keyed by the authenticated user id, not by IP:
 * the first X-Forwarded-For entry is client-supplied behind CloudFront, so an
 * IP key could be reset at will. The store is in-memory, so each running server
 * instance (ECS task) keeps its own budget; with N tasks an account can reach
 * N times this limit. A shared store is needed for a strict global limit.
 */
export const PROPERTY_UPLOAD_RATE = { maxTokens: 10, refillRatePerSecond: 10 / 3600 } as const;
export const propertyUploadRateKey = (userId: string) => `property-upload:user:${userId}`;
