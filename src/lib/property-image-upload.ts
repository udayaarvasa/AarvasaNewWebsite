export const PROPERTY_IMAGE_UPLOAD_LIMITS = {
  maxFiles: 6,
  maxFileBytes: 5 * 1024 * 1024,
  // Leaves room for multipart boundaries and headers around six maximum-size files.
  maxRequestBytes: 32 * 1024 * 1024,
  acceptedTypes: ["image/jpeg", "image/png", "image/webp"],
} as const;

export type PropertyImageUploadError =
  | "NO_FILES"
  | "TOO_MANY_FILES"
  | "EMPTY_FILE"
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_TYPE";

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
