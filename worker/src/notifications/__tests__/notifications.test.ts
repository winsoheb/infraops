import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import net from "node:net";
import { after, describe, it } from "node:test";
import { env } from "../../config/env.js";
import { closePrismaConnection, prisma } from "../../lib/prisma.js";

function encryptTestSecret(plaintext: string): string {
  const rawKey = env.SSH_CREDENTIALS_ENCRYPTION_KEY ?? env.CREDENTIALS_ENCRYPTION_KEY;
  const key = rawKey
    ? /^[0-9a-fA-F]{64}$/.test(rawKey)
      ? Buffer.from(rawKey, "hex")
      : crypto.createHash("sha256").update(rawKey, "utf8").digest()
    : crypto
        .createHash("sha256")
        .update(
          `${env.JWT_SECRET ?? "super_secret_jwt_dev_key_must_be_changed_in_production_32chars"}:ssh-dev-only`,
          "utf8"
        )
        .digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
}
import { closeRedisConnection } from "../../lib/redis.js";
import {
  dispatchToChannel,
  evaluateAndDispatchNotifications,
  matchesRoutingRule,
} from "../notifications.dispatcher.js";
import {
  closeNotificationsResources,
  notificationsQueue,
  notificationsWorker,
} from "../notifications.queue.js";
import {
  NOTIFICATIONS_SCHEDULER_ID,
  registerNotificationSchedules,
} from "../notifications.scheduler.js";

describe("Phase 5 Notification Dispatch, Routing & Escalation Tests", () => {
  const createdChannelIds: string[] = [];
  const createdAlertIds: string[] = [];

  after(async () => {
    if (createdAlertIds.length > 0) {
      await prisma.alert.deleteMany({ where: { id: { in: createdAlertIds } } });
    }
    if (createdChannelIds.length > 0) {
      await prisma.notificationChannel.deleteMany({
        where: { id: { in: createdChannelIds } },
      });
    }
    await closeNotificationsResources();
    await closeRedisConnection();
    await closePrismaConnection();
  });

  it("matches routing rules by severity, category, and escalation delay", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    const rule = {
      id: "r1",
      name: "Escalation",
      channelId: "c1",
      isEnabled: true,
      minSeverity: "WARNING" as const,
      categories: ["CPU", "DISK"],
      notifyOnOpen: true,
      notifyOnResolved: true,
      escalationDelaySec: 300,
      cooldownSec: 300,
      createdAt: now,
      updatedAt: now,
    };

    const freshCritical = {
      severity: "CRITICAL" as const,
      category: "CPU",
      status: "OPEN",
      firstDetectedAt: new Date(now.getTime() - 60_000),
    };
    assert.equal(matchesRoutingRule(freshCritical, rule, "OPEN", now), false);
    assert.equal(matchesRoutingRule(freshCritical, rule, "ESCALATION", now), false);

    const agedCritical = {
      ...freshCritical,
      firstDetectedAt: new Date(now.getTime() - 360_000),
    };
    assert.equal(matchesRoutingRule(agedCritical, rule, "ESCALATION", now), true);

    const infoAlert = {
      ...agedCritical,
      severity: "INFO" as const,
    };
    assert.equal(matchesRoutingRule(infoAlert, rule, "ESCALATION", now), false);
  });

  it("dispatches signed Webhook payloads and SMTP emails", async () => {
    // 1. Mock Webhook receiver
    let receivedSig = "";
    let receivedBody = "";
    const webhookServer = http.createServer((req, res) => {
      receivedSig = String(req.headers["x-infraops-signature"] ?? "");
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        receivedBody = Buffer.concat(chunks).toString("utf8");
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end('{"ok":true}');
      });
    });
    await new Promise<void>((resolve) => webhookServer.listen(0, "127.0.0.1", resolve));
    const whAddr = webhookServer.address();
    const whPort = whAddr && typeof whAddr === "object" ? whAddr.port : 0;

    try {
      const secret = "webhook-hmac-secret";
      const res = await dispatchToChannel(
        {
          id: "ch-wh",
          name: "Test Webhook",
          type: "WEBHOOK",
          isEnabled: true,
          configJson: { maskedTarget: "http://127.0.0.1/***" },
          encryptedSecret: encryptTestSecret(
            JSON.stringify({
              webhookUrl: `http://127.0.0.1:${whPort}/hook`,
              signingSecret: secret,
            })
          ),
        },
        {
          eventType: "OPEN",
          title: "Disk Full",
          severity: "CRITICAL",
          status: "OPEN",
          category: "DISK",
          target: "prod-01",
          observedValue: "95%",
          thresholdValue: "GT 90",
          description: "Root volume at 95%",
          timestamp: new Date().toISOString(),
        }
      );

      assert.equal(res.ok, true);
      assert.equal(res.responseCode, 200);
      const expectedSig = `sha256=${crypto
        .createHmac("sha256", secret)
        .update(receivedBody)
        .digest("hex")}`;
      assert.equal(receivedSig, expectedSig);
    } finally {
      await new Promise<void>((resolve) => webhookServer.close(() => resolve()));
    }

    // 2. Mock SMTP server
    let sawSubject = false;
    const smtpServer = net.createServer((socket) => {
      socket.write("220 mock.smtp.local ESMTP\r\n");
      let inData = false;
      let buf = "";
      socket.on("data", (chunk) => {
        buf += chunk.toString("utf8");
        while (true) {
          const idx = buf.indexOf("\r\n");
          if (idx === -1) break;
          const line = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          if (inData) {
            if (line.includes("Subject:")) sawSubject = true;
            if (line === ".") {
              inData = false;
              socket.write("250 2.0.0 OK queued\r\n");
            }
          } else if (line.startsWith("EHLO")) {
            socket.write("250-mock.smtp.local\r\n250 OK\r\n");
          } else if (line.startsWith("MAIL FROM:") || line.startsWith("RCPT TO:")) {
            socket.write("250 OK\r\n");
          } else if (line === "DATA") {
            inData = true;
            socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
          } else if (line === "QUIT") {
            socket.write("221 Bye\r\n");
            socket.end();
          }
        }
      });
    });
    await new Promise<void>((resolve) => smtpServer.listen(0, "127.0.0.1", resolve));
    const smtpAddr = smtpServer.address();
    const smtpPort = smtpAddr && typeof smtpAddr === "object" ? smtpAddr.port : 0;

    try {
      const smtpRes = await dispatchToChannel(
        {
          id: "ch-smtp",
          name: "Test SMTP",
          type: "EMAIL_SMTP",
          isEnabled: true,
          configJson: {
            host: "127.0.0.1",
            port: smtpPort,
            secure: false,
            from: "alerts@infraops.local",
            to: ["oncall@infraops.local"],
          },
          encryptedSecret: null,
        },
        {
          eventType: "OPEN",
          title: "CPU Spike",
          severity: "CRITICAL",
          status: "OPEN",
          category: "CPU",
          target: "prod-02",
          description: "CPU at 98%",
          timestamp: new Date().toISOString(),
        }
      );
      assert.equal(smtpRes.ok, true);
      assert.equal(smtpRes.responseCode, 250);
      assert.equal(sawSubject, true);
    } finally {
      await new Promise<void>((resolve) => smtpServer.close(() => resolve()));
    }
  });

  it("persists deliveries idempotently and deduplicates BullMQ notification scheduler", async () => {
    await notificationsWorker.pause();
    await registerNotificationSchedules();
    await registerNotificationSchedules();

    const schedulers = await notificationsQueue.getJobSchedulers();
    const matches = schedulers.filter(
      (s) => ((s as { key?: string; id?: string }).key ?? s.id) === NOTIFICATIONS_SCHEDULER_ID
    );
    assert.equal(matches.length, 1);

    let hitCount = 0;
    const server = http.createServer((_req, res) => {
      hitCount++;
      res.writeHead(204);
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = addr && typeof addr === "object" ? addr.port : 0;

    try {
      const channel = await prisma.notificationChannel.create({
        data: {
          name: `Test Channel ${crypto.randomUUID().slice(0, 6)}`,
          type: "WEBHOOK",
          isEnabled: true,
          configJson: { maskedTarget: "http://127.0.0.1/***" },
          encryptedSecret: encryptTestSecret(
            JSON.stringify({ webhookUrl: `http://127.0.0.1:${port}/notify` })
          ),
          routingRules: {
            create: {
              name: "Immediate Critical",
              isEnabled: true,
              minSeverity: "CRITICAL",
              categories: ["CPU"],
              notifyOnOpen: true,
              notifyOnResolved: true,
              escalationDelaySec: 0,
            },
          },
        },
      });
      createdChannelIds.push(channel.id);

      const fp = `notif-e2e:${crypto.randomUUID()}`;
      const alert = await prisma.alert.create({
        data: {
          fingerprint: fp,
          activeFingerprint: fp,
          category: "CPU",
          resourceKey: "notif-host",
          title: "Notification E2E CPU Alert",
          description: "CPU at 99%",
          severity: "CRITICAL",
          status: "OPEN",
        },
      });
      createdAlertIds.push(alert.id);

      const first = await evaluateAndDispatchNotifications({ alertId: alert.id });
      assert.ok(first.sentCount >= 1);
      assert.equal(hitCount, 1);

      // Second run must be idempotent and skip duplicate delivery
      const second = await evaluateAndDispatchNotifications({ alertId: alert.id });
      assert.equal(second.sentCount, 0);
      assert.ok(second.skippedCount >= 1);
      assert.equal(hitCount, 1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
