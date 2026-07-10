import { FastMCP } from "fastmcp";
import { loadConfig } from "./config.js";
import { DocsClient } from "./docsClient.js";
import { registerUserTools } from "./tools/users.js";
import { registerDocumentTools } from "./tools/documents.js";
import { registerSharingTools } from "./tools/sharing.js";
import { registerVersionTools } from "./tools/versions.js";

const config = loadConfig();
const client = new DocsClient(config);

const server = new FastMCP({
  name: "La Suite Docs",
  version: "0.1.0",
});

registerUserTools(server, client);
registerDocumentTools(server, client);
registerSharingTools(server, client);
registerVersionTools(server, client);

server.start({ transportType: "stdio" });
