import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import net from "node:net";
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
  throw new Error(`Unsupported platform: ${platform}/${arch}`);
}

async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close();
        reject(new Error("failed to allocate free port"));
        return;
      }
      const { port } = addr;
      server.close(() => resolve(port));
    });
    server.on("error", reject);
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const repoRoot = path.resolve(import.meta.dirname, "..");
const hostTriple = detectTargetTriple();
const envTriple = process.env.TAURI_ENV_TARGET_TRIPLE;

function sidecarPathFor(triple: string): string {
  const ext = triple.includes("windows") ? ".exe" : "";
  return path.join(
    repoRoot,
    "src-tauri",
    "binaries",
    `convex-local-backend-${triple}${ext}`,
  );
}

const hostSidecar = sidecarPathFor(hostTriple);
const sidecar =
  existsSync(hostSidecar) || !envTriple
    ? hostSidecar
    : sidecarPathFor(envTriple);

if (!existsSync(sidecar)) {
  console.error(
    `Missing sidecar at ${sidecar}. Run \`bun run stage:sidecar\` first.`,
  );
  process.exit(1);
}

const resourcesDir = path.join(repoRoot, "src-tauri", "resources");
mkdirSync(resourcesDir, { recursive: true });
const outBase = path.join(resourcesDir, "convex-push");
const outPath = `${outBase}.json`;

const tmpDir = path.join(repoRoot, ".convex", "bundle-tmp");
rmSync(tmpDir, { recursive: true, force: true });
mkdirSync(tmpDir, { recursive: true });

const secret = randomBytes(32).toString("hex");
const instanceName = "fleetdeck";

const keygen = spawnSync(
  sidecar,
  [
    "keygen",
    "admin-key",
    "--instance-name",
    instanceName,
    "--instance-secret",
    secret,
  ],
  { encoding: "utf8" },
);
if (keygen.status !== 0) {
  console.error(keygen.stderr);
  process.exit(1);
}
const adminKey = keygen.stdout.trim();

const port = await freePort();
const sitePort = await freePort();
const url = `http://127.0.0.1:${port}`;
const siteUrl = `http://127.0.0.1:${sitePort}`;

const backend = spawn(
  sidecar,
  [
    "-i",
    "127.0.0.1",
    "-p",
    String(port),
    "--site-proxy-port",
    String(sitePort),
    "--convex-origin",
    url,
    "--convex-site",
    siteUrl,
    "--local-storage",
    path.join(tmpDir, "storage"),
    "--instance-name",
    instanceName,
    "--instance-secret",
    secret,
    "--disable-beacon",
    path.join(tmpDir, "bundle.sqlite3"),
  ],
  { stdio: "ignore" },
);

try {
  let healthy = false;
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`${url}/version`);
      if (res.ok) {
        healthy = true;
        break;
      }
    } catch {
      // poll until ready
    }
    await sleep(150);
  }
  if (!healthy) {
    throw new Error("Local Convex backend did not become healthy in time.");
  }

  const convexTmp = path.join(tmpDir, "convex-tmp");
  mkdirSync(convexTmp, { recursive: true });

  const env = {
    ...process.env,
    CONVEX_SELF_HOSTED_URL: url,
    CONVEX_SELF_HOSTED_ADMIN_KEY: adminKey,
    CONVEX_TMPDIR: convexTmp,
  };

  const exitCode = await new Promise<number>((resolve, reject) => {
    const proc = spawn(
      process.execPath,
      [
        "x",
        "convex",
        "deploy",
        "--yes",
        "--typecheck=disable",
        "--push-all-modules",
        "--write-push-request",
        outBase,
      ],
      { cwd: repoRoot, env, stdio: "inherit" },
    );
    proc.on("error", reject);
    proc.on("close", (code) => resolve(code ?? 1));
  });

  if (exitCode !== 0) {
    process.exit(exitCode);
  }

  // Strip the ephemeral adminKey before bundling into Tauri app resources.
  const raw = JSON.parse(readFileSync(outPath, "utf8")) as Record<
    string,
    unknown
  >;
  raw.adminKey = "";
  raw.dryRun = false;
  writeFileSync(outPath, JSON.stringify(raw));
  const kb = (Buffer.byteLength(JSON.stringify(raw)) / 1024).toFixed(1);
  console.log(`Wrote bundled Convex deployment -> ${outPath} (${kb} KiB)`);
} finally {
  backend.kill();
  await sleep(100);
  rmSync(tmpDir, { recursive: true, force: true });
}
