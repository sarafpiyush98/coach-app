import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";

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

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function collectBundleFiles(srcDir) {
  const entries = [];
  function walk(currentDir) {
    const dirents = fs.readdirSync(currentDir, { withFileTypes: true });
    dirents.sort((a, b) => a.name.localeCompare(b.name));
    for (const d of dirents) {
      const fullPath = path.join(currentDir, d.name);
      const relPath = path.relative(srcDir, fullPath).replace(/\\/g, "/");
      if (relPath === "ota" || relPath.startsWith("ota/") || OTA_EXCLUDED_FILES.has(relPath)) {
        continue;
      }
      if (d.isDirectory()) {
        walk(fullPath);
      } else if (d.isFile()) {
        entries.push({ fullPath, relPath });
      }
    }
  }
  walk(srcDir);
  return entries;
}

function createBundleZipWithNode(srcDir, destZip) {
  const files = collectBundleFiles(srcDir);
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const { fullPath, relPath } of files) {
    const raw = fs.readFileSync(fullPath);
    const compressed = deflateRawSync(raw, { level: 9 });
    const useStore = compressed.length >= raw.length;
    const method = useStore ? 0 : 8;
    const payload = useStore ? raw : compressed;
    const checksum = crc32(raw);
    const nameBuf = Buffer.from(relPath, "utf8");

    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0x2100, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuf.copy(localHeader, 30);

    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x2100, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    nameBuf.copy(centralHeader, 46);

    localChunks.push(localHeader, payload);
    centralChunks.push(centralHeader);
    offset += localHeader.length + payload.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.writeFileSync(destZip, Buffer.concat([...localChunks, centralDir, eocd]));
  return files.length;
}

function readPkgVersion() {
  const pkgPath = path.join(rootDir, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  return typeof pkg.version === "string" && pkg.version.trim()
    ? pkg.version.trim()
    : "3.6.0";
}

function computeVersionCode(pkgVersion) {
  const parts = pkgVersion.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length >= 3 && parts.every((n) => Number.isFinite(n) && n >= 0)) {
    return parts[0] * 10000 + parts[1] * 100 + parts[2];
  }
  return 30600;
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
    return process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || "dev";
  }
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

  const fileCount = createBundleZipWithNode(outDir, bundleZipPath);
  const bundleBytes = fs.readFileSync(bundleZipPath);
  const sha256 = createHash("sha256").update(bundleBytes).digest("hex");
  const sizeBytes = bundleBytes.length;

  const versionMeta = {
    version: fullVersion,
    pkgVersion,
    versionCode,
    sha256,
    sizeBytes,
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
    `[ota-build] Built ${fullVersion} (code ${versionCode}, sha256=${sha256.slice(0, 12)}, ${fileCount} files, ${(zipBytes / 1024).toFixed(1)} KB via node-zlib)`
  );
}

buildOtaBundle();
