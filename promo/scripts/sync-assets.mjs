import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const promoRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(promoRoot, "..");
const websitePublic = path.join(repoRoot, "website", "public");
const destDir = path.join(promoRoot, "public", "media");

const ASSETS = [
  {
    src: path.join(websitePublic, "favicon.svg"),
    dest: path.join(destDir, "favicon.svg"),
  },
  {
    src: path.join(websitePublic, "media", "demo-unified-harness.mp4"),
    dest: path.join(destDir, "demo-unified-harness.mp4"),
  },
  {
    src: path.join(websitePublic, "media", "demo-agent-teamwork.mp4"),
    dest: path.join(destDir, "demo-agent-teamwork.mp4"),
  },
  {
    src: path.join(websitePublic, "media", "shot-getting-started-workspace.png"),
    dest: path.join(destDir, "shot-getting-started-workspace.png"),
  },
  {
    src: path.join(websitePublic, "media", "shot-teamwork-drawer-dag.png"),
    dest: path.join(destDir, "shot-teamwork-drawer-dag.png"),
  },
  {
    src: path.join(websitePublic, "media", "shot-mobile-pwa-chat.png"),
    dest: path.join(destDir, "shot-mobile-pwa-chat.png"),
  },
];

mkdirSync(destDir, { recursive: true });

let missing = 0;
for (const asset of ASSETS) {
  if (!existsSync(asset.src)) {
    console.error(`[sync-assets] MISSING source: ${asset.src}`);
    missing += 1;
    continue;
  }
  copyFileSync(asset.src, asset.dest);
  const bytes = statSync(asset.dest).size;
  console.log(
    `[sync-assets] Copied ${path.basename(asset.dest)} (${(bytes / 1024).toFixed(1)} KB)`,
  );
}

if (missing > 0) {
  console.error(`[sync-assets] Failed: ${missing} asset(s) missing.`);
  process.exit(1);
}

console.log(`[sync-assets] Synced ${ASSETS.length} assets into ${destDir}`);
