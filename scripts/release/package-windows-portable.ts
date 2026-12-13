// Packages the portable (no-installer) Windows build and uploads it to the
// GitHub release for the given tag.
//
// Usage: bun scripts/release/package-windows-portable.ts <tag> [--no-upload]
//
// Run after `tauri build` on the Windows runner. The zip holds the layout the
// app resolves at runtime (see src-tauri/src/convex_sidecar.rs):
//   FleetDeck/fleetdeck.exe
//   FleetDeck/convex-local-backend.exe        (next to the app exe)
//   FleetDeck/resources/convex-push.json      (under the resource dir = exe dir)
// It relies on the WebView2 runtime that ships with Windows 10 and 11.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const tag = args.find((a) => !a.startsWith("--"));
const upload = !args.includes("--no-upload");
if (!tag) {
  console.error("usage: package-windows-portable.ts <tag> [--no-upload]");
  process.exit(1);
}

const version = tag.replace(/^v/, "");
const triple = "x86_64-pc-windows-msvc";
const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const tauriDir = path.join(repoRoot, "src-tauri");

const sources: Array<[from: string, to: string]> = [
  [path.join(tauriDir, "target", "release", "fleetdeck.exe"), "fleetdeck.exe"],
  [
    path.join(tauriDir, "binaries", `convex-local-backend-${triple}.exe`),
    "convex-local-backend.exe",
  ],
  [
    path.join(tauriDir, "resources", "convex-push.json"),
    path.join("resources", "convex-push.json"),
  ],
];

const missing = sources.filter(([from]) => !existsSync(from));
if (missing.length > 0) {
  console.error(
    `Missing build outputs:\n${missing.map(([from]) => `  ${from}`).join("\n")}`,
  );
  process.exit(1);
}

const outDir = path.join(repoRoot, "dist-portable");
const stageDir = path.join(outDir, "FleetDeck");
rmSync(outDir, { recursive: true, force: true });
for (const [from, to] of sources) {
  const dest = path.join(stageDir, to);
  mkdirSync(path.dirname(dest), { recursive: true });
  copyFileSync(from, dest);
}

const zipName = `fleetdeck_${version}_windows_x64_standalone.zip`;
const zipPath = path.join(outDir, zipName);

function run(cmd: string, cmdArgs: string[], cwd = repoRoot): void {
  const res = spawnSync(cmd, cmdArgs, { cwd, stdio: "inherit" });
  if (res.status !== 0) {
    console.error(`${cmd} exited with ${res.status ?? res.error}`);
    process.exit(res.status ?? 1);
  }
}

if (process.platform === "win32") {
  run("powershell.exe", [
    "-NoProfile",
    "-Command",
    `Compress-Archive -Force -Path '${stageDir}' -DestinationPath '${zipPath}'`,
  ]);
} else {
  // Local dry runs only; CI always takes the Windows branch above.
  run("python3", ["-m", "zipfile", "-c", zipPath, "FleetDeck"], outDir);
}
console.log(`Wrote ${zipPath}`);

if (upload) {
  run("gh", ["release", "upload", tag, zipPath, "--clobber"]);
  console.log(`Uploaded ${zipName} to release ${tag}`);
}
