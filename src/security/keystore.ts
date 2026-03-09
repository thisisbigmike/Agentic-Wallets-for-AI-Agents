import { constants as fsConstants } from "node:fs";
import { access, chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { join } from "node:path";

import { Keypair } from "@solana/web3.js";

interface PlainKeyPayload {
  encrypted: false;
  secretKey: string;
}

interface EncryptedKeyPayload {
  encrypted: true;
  algorithm: "aes-256-gcm";
  cipherText: string;
  iv: string;
  tag: string;
  salt: string;
}

type KeyPayload = PlainKeyPayload | EncryptedKeyPayload;

interface PersistedKeypair {
  version: 1;
  publicKey: string;
  payload: KeyPayload;
}

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function keyPathForAgent(keystoreDir: string, agentId: string): string {
  return join(keystoreDir, `${sanitizeId(agentId)}.json`);
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

function encryptSecretKey(secretKeyB64: string, passphrase: string): EncryptedKeyPayload {
  const iv = randomBytes(12);
  const salt = randomBytes(16);
  const key = scryptSync(passphrase, salt, 32);

  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const cipherText = Buffer.concat([cipher.update(secretKeyB64, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    encrypted: true,
    algorithm: "aes-256-gcm",
    cipherText: cipherText.toString("base64"),
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    salt: salt.toString("base64")
  };
}

function decryptSecretKey(payload: EncryptedKeyPayload, passphrase: string): string {
  const iv = Buffer.from(payload.iv, "base64");
  const salt = Buffer.from(payload.salt, "base64");
  const tag = Buffer.from(payload.tag, "base64");
  const cipherText = Buffer.from(payload.cipherText, "base64");
  const key = scryptSync(passphrase, salt, 32);

  const decipher = createDecipheriv(payload.algorithm, key, iv);
  decipher.setAuthTag(tag);

  const secret = Buffer.concat([decipher.update(cipherText), decipher.final()]);
  return secret.toString("utf8");
}

export async function loadOrCreateKeypair(
  agentId: string,
  keystoreDir: string,
  passphrase?: string
): Promise<Keypair> {
  await mkdir(keystoreDir, { recursive: true });

  const path = keyPathForAgent(keystoreDir, agentId);
  const exists = await pathExists(path);
  if (exists) {
    return loadKeypair(path, passphrase);
  }

  const keypair = Keypair.generate();
  await saveKeypair(path, keypair, passphrase);
  return keypair;
}

export async function saveKeypair(path: string, keypair: Keypair, passphrase?: string): Promise<void> {
  const secretKeyB64 = Buffer.from(keypair.secretKey).toString("base64");

  const payload: KeyPayload = passphrase
    ? encryptSecretKey(secretKeyB64, passphrase)
    : {
        encrypted: false,
        secretKey: secretKeyB64
      };

  const content: PersistedKeypair = {
    version: 1,
    publicKey: keypair.publicKey.toBase58(),
    payload
  };

  await writeFile(path, JSON.stringify(content, null, 2), { mode: 0o600 });
  await chmod(path, 0o600);
}

export async function loadKeypair(path: string, passphrase?: string): Promise<Keypair> {
  const raw = await readFile(path, "utf8");
  const persisted = JSON.parse(raw) as PersistedKeypair;

  let secretKeyB64: string;
  if (persisted.payload.encrypted) {
    if (!passphrase) {
      throw new Error(
        `Key file ${path} is encrypted. Set AGENT_KEYSTORE_PASSPHRASE in your environment before running.`
      );
    }
    secretKeyB64 = decryptSecretKey(persisted.payload, passphrase);
  } else {
    secretKeyB64 = persisted.payload.secretKey;
  }

  const secretKey = Buffer.from(secretKeyB64, "base64");
  return Keypair.fromSecretKey(Uint8Array.from(secretKey));
}
