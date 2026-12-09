import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

const SESSION_LIFETIME_SECONDS = 8 * 60 * 60;
const FUTURE_ISSUED_AT_TOLERANCE_SECONDS = 60;

interface DashboardSessionPayload {
  version: 1;
  issuedAt: number;
  expiresAt: number;
  nonce: string;
}

export function passwordMatches(
  candidate: string,
  expected: string,
): boolean {
  const candidateHash = createHash("sha256").update(candidate, "utf8").digest();
  const expectedHash = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(candidateHash, expectedHash);
}

export function createDashboardSessionToken(
  secret: string,
  nowMilliseconds = Date.now(),
): string {
  const issuedAt = Math.floor(nowMilliseconds / 1000);
  const payload: DashboardSessionPayload = {
    version: 1,
    issuedAt,
    expiresAt: issuedAt + SESSION_LIFETIME_SECONDS,
    nonce: randomBytes(16).toString("base64url"),
  };
  const encodedPayload = Buffer
    .from(JSON.stringify(payload), "utf8")
    .toString("base64url");
  const signature = createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");

  return `${encodedPayload}.${signature}`;
}

export function verifyDashboardSessionToken(
  token: string | undefined,
  secret: string,
  nowMilliseconds = Date.now(),
): boolean {
  if (!token) {
    return false;
  }

  const parts = token.split(".");
  if (
    parts.length !== 2 ||
    !/^[A-Za-z0-9_-]+$/.test(parts[0]) ||
    !/^[A-Za-z0-9_-]+$/.test(parts[1])
  ) {
    return false;
  }

  const [encodedPayload, providedSignature] = parts;
  const expectedSignature = createHmac("sha256", secret)
    .update(encodedPayload)
    .digest();
  const suppliedSignature = Buffer.from(providedSignature, "base64url");
  if (
    suppliedSignature.length !== expectedSignature.length ||
    !timingSafeEqual(suppliedSignature, expectedSignature)
  ) {
    return false;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8"),
    );
  } catch {
    return false;
  }

  if (
    typeof payload !== "object" ||
    payload === null ||
    !("version" in payload) ||
    !("issuedAt" in payload) ||
    !("expiresAt" in payload) ||
    !("nonce" in payload)
  ) {
    return false;
  }

  const session = payload as DashboardSessionPayload;
  const nowSeconds = Math.floor(nowMilliseconds / 1000);
  return (
    session.version === 1 &&
    Number.isInteger(session.issuedAt) &&
    Number.isInteger(session.expiresAt) &&
    session.expiresAt > nowSeconds &&
    session.issuedAt <= nowSeconds + FUTURE_ISSUED_AT_TOLERANCE_SECONDS &&
    session.expiresAt <= session.issuedAt + SESSION_LIFETIME_SECONDS &&
    typeof session.nonce === "string" &&
    /^[A-Za-z0-9_-]{22}$/.test(session.nonce)
  );
}

export function isExpectedRequestOrigin(
  request: Request,
  expectedOrigin: string,
): boolean {
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") {
    return false;
  }

  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.origin === origin && parsedOrigin.origin === expectedOrigin;
  } catch {
    return false;
  }
}

export const dashboardSessionLifetimeSeconds = SESSION_LIFETIME_SECONDS;

export function dashboardSessionCookieOptions(
  isProduction: boolean,
  maxAge = SESSION_LIFETIME_SECONDS,
) {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}
