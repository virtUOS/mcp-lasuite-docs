import { ServerBlockNoteEditor } from "@blocknote/server-util";
import * as Y from "yjs";

/**
 * The Y.XmlFragment key La Suite Docs' own y-provider uses (see
 * `convertHandler.ts` in suitenumerique/docs) — not BlockNote's own default
 * ("prosemirror"). Must match for content written here to render correctly
 * in the web editor, and for content read from the API to decode correctly.
 */
const XML_FRAGMENT_NAME = "document-store";

export async function markdownToContent(markdown: string): Promise<string> {
  const editor = ServerBlockNoteEditor.create();
  const blocks = await editor.tryParseMarkdownToBlocks(markdown);
  const ydoc = editor.blocksToYDoc(blocks, XML_FRAGMENT_NAME);
  const update = Y.encodeStateAsUpdate(ydoc);
  return Buffer.from(update).toString("base64");
}

export async function contentToMarkdown(base64Content: string): Promise<string> {
  const editor = ServerBlockNoteEditor.create();
  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, Buffer.from(base64Content, "base64"));
  const blocks = editor.yDocToBlocks(ydoc, XML_FRAGMENT_NAME);
  return editor.blocksToMarkdownLossy(blocks);
}
