import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface Config {
  /** Base URL of the La Suite Docs instance, e.g. https://docs.example.org */
  docsBaseUrl: string;
  /** API base, e.g. https://docs.example.org/api/v1.0/ */
  apiBaseUrl: string;
}

export const CONFIG_DIR = join(homedir(), ".config", "mcp-lasuite-docs");
const CONFIG_FILE = join(CONFIG_DIR, "config.json");

interface RawConfigFile {
  docsBaseUrl?: string;
}

function readConfigFile(): RawConfigFile {
  if (!existsSync(CONFIG_FILE)) return {};
  try {
    return JSON.parse(readFileSync(CONFIG_FILE, "utf-8"));
  } catch {
    return {};
  }
}

export function loadConfig(): Config {
  mkdirSync(CONFIG_DIR, { recursive: true });
  const file = readConfigFile();

  const docsBaseUrl = (process.env.DOCS_BASE_URL ?? file.docsBaseUrl ?? "").replace(/\/+$/, "");

  if (!docsBaseUrl) {
    throw new Error(
      `Missing required configuration: DOCS_BASE_URL.\n` +
        `Set it as an environment variable, or create ${CONFIG_FILE} with:\n` +
        `{\n  "docsBaseUrl": "https://docs.example.org"\n}`,
    );
  }

  return {
    docsBaseUrl,
    apiBaseUrl: `${docsBaseUrl}/api/v1.0/`,
  };
}
