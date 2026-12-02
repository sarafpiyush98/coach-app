import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const outDir = path.join(rootDir, "out");
const otaDir = path.join(outDir, "ota");
const bundleZipPath = path.join(otaDir, "bundle.zip");
const versionJsonPath = path.join(otaDir, "version.json");

const OTA_EXCLUDED_FILES = new Set([
  "og-image.png",
  "icon-512.png",
  "icon-maskable-512.png",
  "icon-maskable-192.png",
  "apple-touch-icon.png",
]);

function readPkgVersion() {
  const pkgPath = path.join(rootDir, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  return typeof pkg.version === "string" && pkg.version.trim()
    ? pkg.version.trim()
    : "3.5.0";
}

function computeVersionCode(pkgVersion) {
  const parts = pkgVersion.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length >= 3 && parts.every((n) => Number.isFinite(n) && n >= 0)) {
    return parts[0] * 10000 + parts[1] * 100 + parts[2];
  }
  return 30500;
}

function getShortGitSha() {
  try {
    const sha = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: rootDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return sha || "dev";
  } catch {
    return "dev";
  }
}

function createBundleZipWithPython(srcDir, destZip) {
  const pyScript = `
import json, os, sys, zipfile
src_dir = os.path.abspath(sys.argv[1])
dest_zip = os.path.abspath(sys.argv[2])
excluded = set(json.loads(sys.argv[3]))
with zipfile.ZipFile(dest_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for root, dirs, files in os.walk(src_dir):
        rel_root = os.path.relpath(root, src_dir)
        if rel_root == ".":
            dirs[:] = sorted(d for d in dirs if d != "ota")
        else:
            dirs[:] = sorted(dirs)
        for fname in sorted(files):
            full_path = os.path.join(root, fname)
            rel_path = os.path.relpath(full_path, src_dir).replace(os.sep, "/")
            if rel_path == "ota" or rel_path.startswith("ota/") or rel_path in excluded:
                continue
            zf.write(full_path, rel_path)
`;
  execFileSync("python3", ["-c", pyScript, srcDir, destZip, JSON.stringify(Array.from(OTA_EXCLUDED_FILES))], {
    cwd: rootDir,
    stdio: "inherit",
  });
}

function createBundleZipWithCli(srcDir, destZip) {
  const relDest = path.relative(srcDir, destZip);
  execFileSync(
    "zip",
    ["-r", "-q", relDest, ".", "-x", "ota/*", "ota", ...Array.from(OTA_EXCLUDED_FILES)],
    {
      cwd: srcDir,
      stdio: "inherit",
    }
  );
}

function buildOtaBundle() {
  if (!fs.existsSync(outDir)) {
    throw new Error(`Static export directory missing: ${outDir}. Run next build first.`);
  }

  const pkgVersion = readPkgVersion();
  const shortSha = getShortGitSha();
  const versionCode = computeVersionCode(pkgVersion);
  const fullVersion = `${pkgVersion}-${shortSha}`;

  fs.mkdirSync(otaDir, { recursive: true });
  fs.rmSync(bundleZipPath, { force: true });

  let zipMethod = "python3";
  try {
    createBundleZipWithPython(outDir, bundleZipPath);
  } catch {
    zipMethod = "zip";
    createBundleZipWithCli(outDir, bundleZipPath);
  }

  const versionMeta = {
    version: fullVersion,
    pkgVersion,
    versionCode,
    url: "https://coach-app-bice.vercel.app/ota/bundle.zip",
    builtAt: new Date().toISOString(),
  };

  fs.writeFileSync(versionJsonPath, `${JSON.stringify(versionMeta, null, 2)}\n`, "utf8");

  const androidMainDir = path.join(rootDir, "android", "app", "src", "main");
  if (fs.existsSync(androidMainDir)) {
    const androidWwwDir = path.join(androidMainDir, "assets", "www");
    fs.rmSync(androidWwwDir, { recursive: true, force: true });
    fs.mkdirSync(androidWwwDir, { recursive: true });
    fs.cpSync(outDir, androidWwwDir, {
      recursive: true,
      filter: (src) => {
        const resolved = path.resolve(src);
        if (resolved === otaDir || resolved.startsWith(`${otaDir}${path.sep}`)) {
          return false;
        }
        const rel = path.relative(outDir, resolved).replace(/\\/g, "/");
        return !OTA_EXCLUDED_FILES.has(rel);
      },
    });
    console.log(`[ota-build] Mirrored static bundle -> ${androidWwwDir}`);
  }

  const zipBytes = fs.statSync(bundleZipPath).size;
  console.log(
    `[ota-build] Built ${fullVersion} (code ${versionCode}, ${(zipBytes / 1024).toFixed(1)} KB via ${zipMethod})`
  );
}

buildOtaBundle();
