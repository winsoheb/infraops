import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import ssh2 from "ssh2";
import {
  validateHostAndPort,
  verifySshHostFingerprint,
  withSshConnection,
} from "../../connectors/ssh.connector.js";

const { Server: SshServer, utils: sshUtils } = ssh2;

function sshStr(data: Buffer | string): Buffer {
  const buf = typeof data === "string" ? Buffer.from(data, "utf8") : data;
  const len = Buffer.alloc(4);
  len.writeUInt32BE(buf.length, 0);
  return Buffer.concat([len, buf]);
}

function sshU32(val: number): Buffer {
  const buf = Buffer.alloc(4);
  buf.writeUInt32BE(val, 0);
  return buf;
}

function generateTestEd25519Pem() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const spkiDer = publicKey.export({ type: "spki", format: "der" });
  const pkcs8Der = privateKey.export({ type: "pkcs8", format: "der" });
  const rawPub = spkiDer.subarray(spkiDer.length - 32);
  const rawSeed = pkcs8Der.subarray(pkcs8Der.length - 32);
  const wireBuf = Buffer.concat([sshStr("ssh-ed25519"), sshStr(rawPub)]);

  const checkInt = crypto.randomBytes(4).readUInt32BE(0);
  const privNoPad = Buffer.concat([
    sshU32(checkInt),
    sshU32(checkInt),
    sshStr("ssh-ed25519"),
    sshStr(rawPub),
    sshStr(Buffer.concat([rawSeed, rawPub])),
    sshStr("test"),
  ]);
  const padLen = (8 - (privNoPad.length % 8)) % 8;
  const pad = Buffer.alloc(padLen);
  for (let i = 0; i < padLen; i++) pad[i] = i + 1;
  const bin = Buffer.concat([
    Buffer.from("openssh-key-v1\0", "ascii"),
    sshStr("none"),
    sshStr("none"),
    sshStr(Buffer.alloc(0)),
    sshU32(1),
    sshStr(wireBuf),
    sshStr(Buffer.concat([privNoPad, pad])),
  ]);
  const b64 = bin.toString("base64");
  const wrapped = b64.match(/.{1,70}/g)?.join("\n") ?? b64;

  return {
    privateKeyPem: `-----BEGIN OPENSSH PRIVATE KEY-----\n${wrapped}\n-----END OPENSSH PRIVATE KEY-----\n`,
    rawPub,
    fingerprint: `SHA256:${crypto
      .createHash("sha256")
      .update(wireBuf)
      .digest("base64")
      .replace(/=+$/, "")}`,
  };
}

describe("SSH Connector Security, Host Verification & Ed25519 Auth", () => {
  const hostKey = generateTestEd25519Pem();
  const validClientKey = generateTestEd25519Pem();
  const wrongClientKey = generateTestEd25519Pem();
  let sshServer: ssh2.Server;
  let sshPort = 0;

  before(async () => {
    sshServer = new SshServer(
      { hostKeys: [hostKey.privateKeyPem] },
      (client) => {
        client.on("error", () => {
          // Expected when client disconnects on host key mismatch
        });
        client.on("authentication", (ctx) => {
          if (
            ctx.method === "publickey" &&
            ctx.username === "infraops" &&
            ctx.key.algo === "ssh-ed25519"
          ) {
            const parsedClientPub = sshUtils.parseKey(validClientKey.privateKeyPem);
            if (
              !(parsedClientPub instanceof Error) &&
              !Array.isArray(parsedClientPub) &&
              ctx.key.data.equals(parsedClientPub.getPublicSSH())
            ) {
              if (ctx.signature && ctx.blob) {
                const verifier = parsedClientPub.verify(ctx.blob, ctx.signature);
                if (verifier === true) {
                  ctx.accept();
                  return;
                }
              } else {
                ctx.accept();
                return;
              }
            }
          }
          ctx.reject();
        });

        client.on("ready", () => {
          client.on("session", (accept) => {
            const session = accept();
            session.on("exec", (acceptExec) => {
              const stream = acceptExec();
              stream.write("Linux test-host 6.8.0-45-generic x86_64\n");
              stream.exit(0);
              stream.end();
            });
          });
        });
      }
    );

    await new Promise<void>((resolve) => {
      sshServer.listen(0, "127.0.0.1", () => {
        const addr = sshServer.address();
        if (addr && typeof addr === "object") {
          sshPort = addr.port;
        }
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => sshServer.close(() => resolve()));
  });

  it("validates host and port safely", () => {
    assert.doesNotThrow(() => validateHostAndPort("10.0.0.5", 22));
    assert.throws(() => validateHostAndPort("10.0.0.5; rm -rf /", 22));
    assert.throws(() => validateHostAndPort("10.0.0.5", 70000));
  });

  it("verifies matching host fingerprint and rejects missing or mismatched fingerprints", () => {
    const sampleHex = crypto.createHash("sha256").update("host-key").digest("hex");
    const sampleSha256 = `SHA256:${Buffer.from(sampleHex, "hex")
      .toString("base64")
      .replace(/=+$/, "")}`;

    assert.equal(verifySshHostFingerprint(sampleHex, sampleSha256), true);
    assert.equal(verifySshHostFingerprint(sampleHex, sampleHex), true);
    assert.equal(verifySshHostFingerprint(sampleHex, "SHA256:WrongFingerprint"), false);
    assert.equal(verifySshHostFingerprint(sampleHex, undefined), false);
  });

  it("authenticates with valid Ed25519 key and trusted host fingerprint", async () => {
    const res = await withSshConnection(
      {
        host: "127.0.0.1",
        port: sshPort,
        username: "infraops",
        authType: "SSH_KEY",
        privateKey: validClientKey.privateKeyPem,
        expectedHostFingerprint: hostKey.fingerprint,
      },
      (ssh) => ssh.run("UNAME_ALL")
    );

    assert.equal(res.exitCode, 0);
    assert.ok(res.stdout.includes("test-host"));
  });

  it("rejects connection when SSH host key fingerprint mismatches", async () => {
    await assert.rejects(
      () =>
        withSshConnection(
          {
            host: "127.0.0.1",
            port: sshPort,
            username: "infraops",
            authType: "SSH_KEY",
            privateKey: validClientKey.privateKeyPem,
            expectedHostFingerprint: "SHA256:UntrustedMismatchedFingerprint123456",
          },
          (ssh) => ssh.run("UNAME_ALL")
        ),
      /failed/i
    );
  });

  it("rejects connection when client Ed25519 private key is incorrect", async () => {
    await assert.rejects(
      () =>
        withSshConnection(
          {
            host: "127.0.0.1",
            port: sshPort,
            username: "infraops",
            authType: "SSH_KEY",
            privateKey: wrongClientKey.privateKeyPem,
            expectedHostFingerprint: hostKey.fingerprint,
          },
          (ssh) => ssh.run("UNAME_ALL")
        ),
      /authentication|failed/i
    );
  });
});
