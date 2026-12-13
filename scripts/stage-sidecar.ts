import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

function detectTargetTriple(): string {
  const arch = os.arch();
  const platform = os.platform();
  if (platform === "linux" && arch === "x64") return "x86_64-unknown-linux-gnu";
  if (platform === "linux" && arch === "arm64")
    return "aarch64-unknown-linux-gnu";
  if (platform === "darwin" && arch === "arm64") return "aarch64-apple-darwin";
  if (platform === "darwin" && arch === "x64") return "x86_64-apple-darwin";
  if (platform === "win32" && arch === "x64") return "x86_64-pc-windows-msvc";
  throw new Error(`Unsupported platform/arch: ${platform}/${arch}`);
}

const triple = process.env.TAURI_ENV_TARGET_TRIPLE || detectTargetTriple();
const ext = triple.includes("windows") ? ".exe" : "";
const binDir = path.resolve(import.meta.dirname, "../src-tauri/binaries");
mkdirSync(binDir, { recursive: true });
const dest = path.join(binDir, `convex-local-backend-${triple}${ext}`);

if (existsSync(dest) && !process.argv.includes("--force")) {
  console.log(`Sidecar already staged: ${dest}`);
  process.exit(0);
}

const cacheRoot = path.join(os.homedir(), ".cache", "convex", "binaries");
let source: string | null = null;
if (existsSync(cacheRoot)) {
  const versions = readdirSync(cacheRoot).sort().reverse();
  for (const dir of versions) {
    const candidate = path.join(cacheRoot, dir, `convex-local-backend${ext}`);
    if (existsSync(candidate)) {
      source = candidate;
      break;
    }
  }
}

if (!source) {
  console.error(
    `Could not locate convex-local-backend in ${cacheRoot}.\n` +
      `Run \`bunx convex dev --local\` once or download a release binary from https://github.com/get-convex/convex-backend/releases and place it at:\n  ${dest}`,
  );
  process.exit(1);
}

copyFileSync(source, dest);
if (!ext) {
  chmodSync(dest, 0o755);
}
console.log(`Staged sidecar from ${source} -> ${dest}`);
