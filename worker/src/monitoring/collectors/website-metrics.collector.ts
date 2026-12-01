import tls from "node:tls";
import type {
  SslCertCheckResult,
  SslWarningLevel,
  WebsiteHttpCheckResult,
} from "../monitoring.types.js";

export function classifySslWarningLevel(
  daysRemaining: number | null,
  authorized: boolean
): SslWarningLevel {
  if (!authorized || daysRemaining === null || daysRemaining <= 0) {
    return "EXPIRED";
  }
  if (daysRemaining <= 7) return "CRITICAL_7D";
  if (daysRemaining <= 15) return "WARNING_15D";
  if (daysRemaining <= 30) return "WARNING_30D";
  return "OK";
}

export function calculateDaysRemaining(expiresAt: Date, now = new Date()): number {
  return Math.floor((expiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

function classifyHttpError(err: unknown): {
  errorCategory: WebsiteHttpCheckResult["errorCategory"];
  errorMessage: string;
} {
  const message = err instanceof Error ? err.message : String(err);
  const causeCode =
    err instanceof Error && typeof (err as { cause?: { code?: string } }).cause?.code === "string"
      ? (err as { cause: { code: string } }).cause.code
      : "";
  const lower = `${message} ${causeCode}`.toLowerCase();

  if (lower.includes("abort") || lower.includes("timeout") || lower.includes("etimedout")) {
    return { errorCategory: "TIMEOUT", errorMessage: message };
  }
  if (lower.includes("enotfound") || lower.includes("eai_again") || lower.includes("dns")) {
    return { errorCategory: "DNS_ERROR", errorMessage: message };
  }
  if (
    lower.includes("cert") ||
    lower.includes("tls") ||
    lower.includes("ssl") ||
    lower.includes("unable_to_verify") ||
    lower.includes("self_signed")
  ) {
    return { errorCategory: "TLS_ERROR", errorMessage: message };
  }
  return { errorCategory: "CONNECTION_ERROR", errorMessage: message };
}

export async function checkWebsiteHttp(
  url: string,
  timeoutMs = 10000
): Promise<WebsiteHttpCheckResult> {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
    });

    const responseTimeMs = Date.now() - startedAt;
    const isRedirect = res.status >= 300 && res.status < 400;
    const redirectUrl = isRedirect ? res.headers.get("location") : null;
    const isAvailable = res.status >= 200 && res.status < 400;

    return {
      statusCode: res.status,
      responseTimeMs,
      isAvailable,
      isRedirect,
      redirectUrl,
      errorCategory: isAvailable ? null : "HTTP_ERROR",
      errorMessage: isAvailable ? null : `HTTP status ${res.status}`,
    };
  } catch (err) {
    const classified = classifyHttpError(err);
    return {
      statusCode: null,
      responseTimeMs: Date.now() - startedAt,
      isAvailable: false,
      isRedirect: false,
      redirectUrl: null,
      errorCategory: classified.errorCategory,
      errorMessage: classified.errorMessage,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkSslCertificate(
  host: string,
  port = 443,
  servername?: string,
  timeoutMs = 10000
): Promise<SslCertCheckResult> {
  return new Promise<SslCertCheckResult>((resolve) => {
    let settled = false;

    const socket = tls.connect(
      {
        host,
        port,
        servername: servername ?? host,
        rejectUnauthorized: false,
        timeout: timeoutMs,
      },
      () => {
        if (settled) return;
        settled = true;

        try {
          const cert = socket.getPeerCertificate();
          if (!cert || Object.keys(cert).length === 0) {
            resolve({
              sslIssuer: null,
              sslSubject: null,
              sslExpiresAt: null,
              sslDaysRemaining: null,
              sslValid: false,
              sslWarningLevel: "EXPIRED",
              errorMessage: "No peer TLS certificate presented",
            });
            socket.end();
            return;
          }

          const expiresAt = cert.valid_to ? new Date(cert.valid_to) : null;
          const validExpires = expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null;
          const daysRemaining = validExpires ? calculateDaysRemaining(validExpires) : null;
          const authorized = socket.authorized || (daysRemaining !== null && daysRemaining > 0);
          const warningLevel = classifySslWarningLevel(daysRemaining, authorized);

          const issuerStr = cert.issuer
            ? cert.issuer.O || cert.issuer.CN || JSON.stringify(cert.issuer)
            : null;
          const subjectStr = cert.subject
            ? cert.subject.CN || JSON.stringify(cert.subject)
            : null;

          resolve({
            sslIssuer: issuerStr ? String(issuerStr).slice(0, 255) : null,
            sslSubject: subjectStr ? String(subjectStr).slice(0, 255) : null,
            sslExpiresAt: validExpires,
            sslDaysRemaining: daysRemaining,
            sslValid: socket.authorized && (daysRemaining === null || daysRemaining > 0),
            sslWarningLevel: warningLevel,
            errorMessage: socket.authorizationError ? String(socket.authorizationError) : null,
          });
        } finally {
          socket.end();
        }
      }
    );

    socket.on("timeout", () => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({
        sslIssuer: null,
        sslSubject: null,
        sslExpiresAt: null,
        sslDaysRemaining: null,
        sslValid: false,
        sslWarningLevel: "EXPIRED",
        errorMessage: `TLS connection timed out after ${timeoutMs}ms`,
      });
    });

    socket.on("error", (err: Error) => {
      if (settled) return;
      settled = true;
      resolve({
        sslIssuer: null,
        sslSubject: null,
        sslExpiresAt: null,
        sslDaysRemaining: null,
        sslValid: false,
        sslWarningLevel: "EXPIRED",
        errorMessage: err.message,
      });
    });
  });
}
