export type JsonObjectResult =
  | { success: true; value: Record<string, unknown> }
  | { success: false; reason: "content-type" | "too-large" | "invalid-json" };

export type BoundedBodyResult =
  | { success: true; text: string }
  | { success: false; reason: "too-large" };

export function hasJsonContentType(request: Request): boolean {
  const contentType = request.headers.get("content-type");
  return contentType?.split(";", 1)[0].trim().toLowerCase() === "application/json";
}

export async function readBoundedBody(
  request: Request,
  maximumBytes: number,
): Promise<BoundedBodyResult> {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength && Number(declaredLength) > maximumBytes) {
    return { success: false, reason: "too-large" };
  }

  if (!request.body) {
    return { success: true, text: "" };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    totalBytes += value.byteLength;
    if (totalBytes > maximumBytes) {
      try {
        await reader.cancel();
      } catch {
        return { success: false, reason: "too-large" };
      }
      return { success: false, reason: "too-large" };
    }
    chunks.push(value);
  }

  return {
    success: true,
    text: Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8"),
  };
}

export async function readJsonObject(
  request: Request,
  maximumBytes = 4096,
): Promise<JsonObjectResult> {
  if (!hasJsonContentType(request)) {
    return { success: false, reason: "content-type" };
  }

  const body = await readBoundedBody(request, maximumBytes);
  if (!body.success) {
    return { success: false, reason: "too-large" };
  }

  try {
    const parsed: unknown = JSON.parse(body.text);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return { success: false, reason: "invalid-json" };
    }

    return {
      success: true,
      value: parsed as Record<string, unknown>,
    };
  } catch {
    return { success: false, reason: "invalid-json" };
  }
}
