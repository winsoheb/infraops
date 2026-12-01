import net from "node:net";
import tls from "node:tls";

export interface SmtpSendOptions {
  host: string;
  port: number;
  secure: boolean;
  username?: string;
  password?: string;
  from: string;
  to: string[];
  subject: string;
  body: string;
  timeoutMs?: number;
}

export interface SmtpSendResult {
  ok: boolean;
  code: number | null;
  message: string;
}

type SocketLike = net.Socket | tls.TLSSocket;

function createLineReader(socket: SocketLike, timeoutMs: number) {
  let buffer = "";
  const waiters: Array<(line: string) => void> = [];
  let closedErr: Error | null = null;

  socket.setTimeout(timeoutMs);

  socket.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    while (waiters.length > 0) {
      const idx = buffer.indexOf("\r\n");
      if (idx === -1) break;
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const next = waiters.shift();
      if (next) next(line);
    }
  });

  socket.on("timeout", () => {
    closedErr = new Error("SMTP connection timed out");
    socket.destroy();
  });

  socket.on("error", (err) => {
    closedErr = err;
  });

  async function readResponse(): Promise<{ code: number; lines: string[] }> {
    const lines: string[] = [];
    while (true) {
      if (closedErr) throw closedErr;
      const line = await new Promise<string>((resolve, reject) => {
        const idx = buffer.indexOf("\r\n");
        if (idx !== -1) {
          const out = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          resolve(out);
          return;
        }
        if (closedErr) {
          reject(closedErr);
          return;
        }
        waiters.push(resolve);
        socket.once("error", reject);
        socket.once("close", () => {
          if (closedErr) reject(closedErr);
        });
      });

      lines.push(line);
      if (line.length >= 4 && line[3] === " ") {
        return { code: Number.parseInt(line.slice(0, 3), 10), lines };
      }
      if (line.length === 3) {
        return { code: Number.parseInt(line, 10), lines };
      }
    }
  }

  return { readResponse };
}

function sendLine(socket: SocketLike, cmd: string): void {
  socket.write(`${cmd}\r\n`);
}

function sanitizeHeader(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

export async function sendSmtpMail(options: SmtpSendOptions): Promise<SmtpSendResult> {
  const timeoutMs = options.timeoutMs ?? 10000;
  let socket: SocketLike;

  try {
    socket = await new Promise<SocketLike>((resolve, reject) => {
      const onErr = (err: Error) => reject(err);
      if (options.secure) {
        const tlsSock = tls.connect(
          { host: options.host, port: options.port, servername: options.host },
          () => {
            tlsSock.removeListener("error", onErr);
            resolve(tlsSock);
          }
        );
        tlsSock.once("error", onErr);
      } else {
        const tcpSock = net.connect({ host: options.host, port: options.port }, () => {
          tcpSock.removeListener("error", onErr);
          resolve(tcpSock);
        });
        tcpSock.once("error", onErr);
      }
    });

    const reader = createLineReader(socket, timeoutMs);
    const greeting = await reader.readResponse();
    if (greeting.code < 200 || greeting.code >= 400) {
      socket.destroy();
      return { ok: false, code: greeting.code, message: greeting.lines.join(" | ") };
    }

    sendLine(socket, "EHLO infraops.local");
    const ehlo = await reader.readResponse();
    if (ehlo.code >= 400) {
      socket.destroy();
      return { ok: false, code: ehlo.code, message: ehlo.lines.join(" | ") };
    }

    if (options.username && options.password) {
      const token = Buffer.from(`\0${options.username}\0${options.password}`).toString("base64");
      sendLine(socket, `AUTH PLAIN ${token}`);
      const authRes = await reader.readResponse();
      if (authRes.code < 200 || authRes.code >= 400) {
        socket.destroy();
        return { ok: false, code: authRes.code, message: authRes.lines.join(" | ") };
      }
    }

    sendLine(socket, `MAIL FROM:<${sanitizeHeader(options.from)}>`);
    const mailFrom = await reader.readResponse();
    if (mailFrom.code >= 400) {
      socket.destroy();
      return { ok: false, code: mailFrom.code, message: mailFrom.lines.join(" | ") };
    }

    for (const recipient of options.to) {
      sendLine(socket, `RCPT TO:<${sanitizeHeader(recipient)}>`);
      const rcpt = await reader.readResponse();
      if (rcpt.code >= 400) {
        socket.destroy();
        return { ok: false, code: rcpt.code, message: rcpt.lines.join(" | ") };
      }
    }

    sendLine(socket, "DATA");
    const dataPrompt = await reader.readResponse();
    if (dataPrompt.code !== 354) {
      socket.destroy();
      return { ok: false, code: dataPrompt.code, message: dataPrompt.lines.join(" | ") };
    }

    const safeBody = options.body.replace(/\r?\n\./g, "\r\n..").replace(/\r?\n/g, "\r\n");
    const payload = [
      `From: ${sanitizeHeader(options.from)}`,
      `To: ${options.to.map(sanitizeHeader).join(", ")}`,
      `Subject: ${sanitizeHeader(options.subject)}`,
      `Date: ${new Date().toUTCString()}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=utf-8",
      "",
      safeBody,
      ".",
    ].join("\r\n");

    socket.write(`${payload}\r\n`);
    const dataDone = await reader.readResponse();

    sendLine(socket, "QUIT");
    socket.end();

    return {
      ok: dataDone.code >= 200 && dataDone.code < 400,
      code: dataDone.code,
      message: dataDone.lines.join(" | "),
    };
  } catch (err) {
    return {
      ok: false,
      code: null,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}
