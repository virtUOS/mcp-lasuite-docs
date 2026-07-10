import { loadConfig } from "./config.js";
import { login, logout } from "./auth.js";
import { DocsClient, DocsApiError } from "./docsClient.js";

const command = process.argv[2];

async function main(): Promise<void> {
  const config = loadConfig();

  switch (command) {
    case "login": {
      await login(config);
      const me = await new DocsClient(config).me();
      console.log(`Logged in as ${me.email ?? me.id}`);
      break;
    }
    case "logout": {
      logout();
      console.log("Logged out.");
      break;
    }
    case "whoami": {
      const me = await new DocsClient(config).me();
      console.log(JSON.stringify(me, null, 2));
      break;
    }
    default: {
      console.error(`Unknown command: ${command ?? "(none)"}\nUsage: mcp-lasuite-docs <login|logout|whoami>`);
      process.exit(1);
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  if (err instanceof DocsApiError && err.body !== undefined) {
    console.error("Response body:", JSON.stringify(err.body, null, 2));
  }
  process.exit(1);
});
