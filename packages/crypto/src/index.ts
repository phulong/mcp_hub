import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/** Layout: iv(12) | tag(16) | ciphertext */
export function aesEncrypt(key: Buffer, plain: Buffer): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]);
}

export function aesDecrypt(key: Buffer, blob: Buffer): Buffer {
  const d = createDecipheriv("aes-256-gcm", key, blob.subarray(0, 12));
  d.setAuthTag(blob.subarray(12, 28));
  return Buffer.concat([d.update(blob.subarray(28)), d.final()]);
}

/** Master-key service that wraps/unwraps per-connection data keys (envelope encryption). */
export interface Kms {
  wrap(dek: Buffer): Promise<Buffer>;
  unwrap(wrapped: Buffer): Promise<Buffer>;
}

export class LocalKms implements Kms {
  private key: Buffer;
  constructor(masterKeyBase64: string) {
    this.key = Buffer.from(masterKeyBase64, "base64");
    if (this.key.length !== 32) throw new Error("LOCAL_MASTER_KEY phải là 32 byte (base64)");
  }
  async wrap(dek: Buffer) { return aesEncrypt(this.key, dek); }
  async unwrap(w: Buffer) { return aesDecrypt(this.key, w); }
}

/** AWS KMS (cần cài @aws-sdk/client-kms; chưa được kiểm thử với AWS thật). */
export class AwsKms implements Kms {
  constructor(private keyId: string, private region?: string) {}
  private async client() {
    const mod: any = await import("@aws-sdk/client-kms" as string);
    return { mod, c: new mod.KMSClient({ region: this.region }) };
  }
  async wrap(dek: Buffer) {
    const { mod, c } = await this.client();
    const r = await c.send(new mod.EncryptCommand({ KeyId: this.keyId, Plaintext: dek }));
    return Buffer.from(r.CiphertextBlob);
  }
  async unwrap(w: Buffer) {
    const { mod, c } = await this.client();
    const r = await c.send(new mod.DecryptCommand({ KeyId: this.keyId, CiphertextBlob: w }));
    return Buffer.from(r.Plaintext);
  }
}

export interface SealedSecrets {
  encryptedAccess: Buffer;
  encryptedRefresh: Buffer | null;
  encryptedDek: Buffer;
}

export class Vault {
  constructor(private kms: Kms) {}

  async seal(access: string, refresh?: string | null): Promise<SealedSecrets> {
    const dek = randomBytes(32);
    return {
      encryptedAccess: aesEncrypt(dek, Buffer.from(access)),
      encryptedRefresh: refresh ? aesEncrypt(dek, Buffer.from(refresh)) : null,
      encryptedDek: await this.kms.wrap(dek),
    };
  }

  async open(s: SealedSecrets): Promise<{ access: string; refresh: string | null }> {
    const dek = await this.kms.unwrap(s.encryptedDek);
    return {
      access: aesDecrypt(dek, s.encryptedAccess).toString(),
      refresh: s.encryptedRefresh ? aesDecrypt(dek, s.encryptedRefresh).toString() : null,
    };
  }
}

export function createKms(env: Record<string, string | undefined>): Kms {
  switch (env.KMS_PROVIDER ?? "local") {
    case "aws": return new AwsKms(env.AWS_KMS_KEY_ID ?? "", env.AWS_REGION);
    case "local": return new LocalKms(env.LOCAL_MASTER_KEY ?? "");
    default: throw new Error(`KMS_PROVIDER không hỗ trợ: ${env.KMS_PROVIDER} (gcp chưa được triển khai)`);
  }
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");
