import { readFile } from "node:fs/promises";
import { DomUtils, parseDocument } from "htmlparser2";

const themes = JSON.parse(await readFile("themes.json", "utf8"));
const links = new Map();
let errors = 0;

function fail(message) {
  console.error(message);
  errors++;
}

for (const { name } of themes) {
  const html = await readFile(`build/${name}/index.html`, "utf8");
  const page = parseDocument(html);
  const text = DomUtils.textContent(page).replace(/\s+/g, " ");
  if (/\bextras\s+(?:zip|archive|package)\b/i.test(text)) {
    fail(`${name}: use direct demo links instead of promising an extras ZIP`);
  }

  const anchors = DomUtils.findAll((node) => node.name === "a" && node.attribs.href, page.children);
  let hasDownload = false;
  for (const { attribs } of anchors) {
    const url = new URL(attribs.href, "https://www.proteusthemes.com/");
    if (url.hostname !== "artifacts.proteusthemes.com") continue;
    if (url.protocol !== "https:" || url.port || url.username || url.password || url.search) {
      fail(`${name}: expected a public HTTPS download`);
      continue;
    }
    hasDownload = true;
    url.hash = "";
    if (!links.has(url.href)) links.set(url.href, new Set());
    links.get(url.href).add(name);
  }
  if (!hasDownload) fail(`${name}: no public demo downloads found`);
}

function isDemoFile(url, data) {
  if (url.endsWith(".zip")) return data.length >= 4 && data.readUInt32LE(0) === 0x04034b50;
  const text = data.toString("utf8").trim();
  if (url.endsWith(".xml")) return text.includes("<wp:wxr_version>") && text.includes("<item>");
  if (url.endsWith(".dat")) return /^a:\d+:\{/.test(text) && text.endsWith("}");
  if (url.endsWith(".json")) {
    const value = JSON.parse(text);
    return value && typeof value === "object" && Object.keys(value).length > 0;
  }
  return false;
}

async function check([url, sources]) {
  try {
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer());
    if (!isDemoFile(url, data)) throw new Error("Unexpected file contents");
  } catch (error) {
    fail(`${[...sources].join(", ")}: ${url} (${error instanceof SyntaxError ? "Invalid JSON" : error.message})`);
  }
}

const downloads = [...links];
for (let i = 0; i < downloads.length; i += 4) {
  await Promise.all(downloads.slice(i, i + 4).map(check));
}

console.log(`Checked ${themes.length} guides and ${links.size} downloads, ${errors} errors.`);
if (errors) process.exitCode = 1;
