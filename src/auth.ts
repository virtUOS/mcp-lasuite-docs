import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, unlinkSync, rmSync } from "node:fs";
import { join } from "node:path";
import { firefox } from "playwright";
import { CONFIG_DIR, type Config } from "./config.js";

const KEY_FILE = join(CONFIG_DIR, "key");
const SESSION_FILE = join(CONFIG_DIR, "session.enc");
const BROWSER_PROFILE_DIR = join(CONFIG_DIR, "browser-profile");

export class AuthRequiredError extends Error {
  constructor(message = "Not logged in. Run `mcp-lasuite-docs login` first.") {
    super(message);
    this.name = "AuthRequiredError";
  }
}

interface StoredCookie {
  name: string;
  value: string;
  /** epoch seconds; -1/undefined means "session cookie", treated as non-expiring for our purposes */
  expires?: number;
}

interface StoredSession {
  cookies: StoredCookie[];
}

const SESSION_COOKIE_NAME = "docs_sessionid";
const CSRF_COOKIE_NAME = "csrftoken";
const EXPIRY_SKEW_MS = 30_000;

function getOrCreateKey(): Buffer {
  if (existsSync(KEY_FILE)) {
    return Buffer.from(readFileSync(KEY_FILE, "utf-8"), "hex");
  }
  const key = randomBytes(32);
  writeFileSync(KEY_FILE, key.toString("hex"), { mode: 0o600 });
  return key;
}

function saveSession(session: StoredSession): void {
  const key = getOrCreateKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(session), "utf-8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const payload = Buffer.concat([iv, authTag, ciphertext]).toString("base64");
  writeFileSync(SESSION_FILE, payload, { mode: 0o600 });
}

function loadSession(): StoredSession | undefined {
  if (!existsSync(SESSION_FILE) || !existsSync(KEY_FILE)) return undefined;
  const key = getOrCreateKey();
  const raw = Buffer.from(readFileSync(SESSION_FILE, "utf-8"), "base64");
  const iv = raw.subarray(0, 12);
  const authTag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString("utf-8"));
}

export function logout(): void {
  for (const f of [SESSION_FILE, KEY_FILE]) {
    if (existsSync(f)) unlinkSync(f);
  }
  if (existsSync(BROWSER_PROFILE_DIR)) {
    rmSync(BROWSER_PROFILE_DIR, { recursive: true, force: true });
  }
}

/**
 * Polls the Docs API with whatever cookies the browser context currently
 * holds until `users/me/` succeeds, confirming a real (not just anonymous)
 * session was established.
 */
async function waitForAuthenticatedSession(
  cookieJar: () => Promise<{ name: string; value: string }[]>,
  apiBaseUrl: string,
  timeoutMs: number,
): Promise<{ name: string; value: string }[]> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const cookies = await cookieJar();
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
    if (cookieHeader) {
      try {
        const res = await fetch(new URL("users/me/", apiBaseUrl), { headers: { Cookie: cookieHeader } });
        if (res.ok) return cookies;
      } catch {
        // transient network hiccup while polling; keep trying
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("Timed out waiting for login to complete in the browser (5 minutes).");
}

export async function login(config: Config): Promise<void> {
  const context = await firefox.launchPersistentContext(BROWSER_PROFILE_DIR, { headless: false });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(new URL("authenticate/", config.apiBaseUrl).toString());

    console.log("Complete the login in the opened browser window (including any SSO/MFA prompts)...");

    const cookies = await waitForAuthenticatedSession(
      async () => (await context.cookies()).map((c) => ({ name: c.name, value: c.value, expires: c.expires })),
      config.apiBaseUrl,
      5 * 60 * 1000,
    );

    saveSession({
      cookies: cookies.map((c) => ({ name: c.name, value: c.value, expires: (c as { expires?: number }).expires })),
    });
  } finally {
    await context.close();
  }
}

function requireSession(): StoredSession {
  const session = loadSession();
  if (!session || session.cookies.length === 0) {
    throw new AuthRequiredError();
  }
  const sessionCookie = session.cookies.find((c) => c.name === SESSION_COOKIE_NAME);
  if (sessionCookie?.expires && sessionCookie.expires > 0 && Date.now() >= sessionCookie.expires * 1000 - EXPIRY_SKEW_MS) {
    throw new AuthRequiredError("Session expired. Run `mcp-lasuite-docs login` again.");
  }
  return session;
}

export function getCookieHeader(_config: Config): string {
  const session = requireSession();
  return session.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
}

export function getCsrfToken(_config: Config): string | undefined {
  const session = requireSession();
  return session.cookies.find((c) => c.name === CSRF_COOKIE_NAME)?.value;
}
