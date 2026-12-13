import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
const adb = (...args) =>
  execFileSync(
    "adb",
    ["-s", process.env.ANDROID_SERIAL || "emulator-5554", ...args],
    { maxBuffer: 12 * 1024 * 1024 },
  );
const args = process.argv.slice(2);
function nodes() {
  let dumped = false;
  for (let attempt = 0; attempt < 4; attempt++) {
    const output = adb(
      "shell",
      "uiautomator",
      "dump",
      "/sdcard/pdf-reader-ui.xml",
    ).toString("utf8");
    if (output.includes("dumped to")) {
      dumped = true;
      break;
    }
  }
  if (!dumped)
    throw new Error(
      "Android UI is still transitioning; no fresh hierarchy available.",
    );
  const xml = adb("shell", "cat", "/sdcard/pdf-reader-ui.xml").toString("utf8");
  return {
    xml,
    items: [...xml.matchAll(/<node\s+[^>]+>/g)].map(([tag]) =>
      Object.fromEntries(
        [...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [
          key,
          value.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'),
        ]),
      ),
    ),
  };
}
if (args[0] === "tap") {
  const { items } = nodes();
  const item = items.find(
    (node) => node["content-desc"] === args[1] || node.text === args[1],
  );
  if (!item) throw new Error(`UI element not found: ${args[1]}`);
  const [left, top, right, bottom] = item.bounds.match(/\d+/g).map(Number);
  adb(
    "shell",
    "input",
    "tap",
    String(Math.round((left + right) / 2)),
    String(Math.round((top + bottom) / 2)),
  );
  console.log(`Tapped ${args[1]}`);
} else if (args[0] === "snapshot") {
  mkdirSync("test-results", { recursive: true });
  const name = args[1] || "snapshot";
  if (!/^[a-z0-9-]+$/.test(name))
    throw new Error("Use a simple snapshot name.");
  const { xml, items } = nodes();
  writeFileSync(`test-results/${name}.xml`, xml);
  writeFileSync(`test-results/${name}.png`, adb("exec-out", "screencap", "-p"));
  console.log(
    items
      .filter((node) => node.text || node["content-desc"])
      .map((node) => ({
        text: node.text,
        label: node["content-desc"],
        bounds: node.bounds,
        enabled: node.enabled,
      })),
  );
} else {
  throw new Error(
    'Usage: node scripts/android-ui.mjs snapshot [name] | tap "UI label"',
  );
}
