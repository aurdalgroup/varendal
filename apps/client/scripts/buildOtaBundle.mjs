import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";

/**
 * Zero-dependency self-hosted Capacitor OTA bundle packager.
 * Runs right after `vite build`, zipping `dist/` into `dist/ota/bundle-<version>.zip`
 * and writing `dist/ota/manifest.json` so Vercel serves instant OTA updates to Android & iOS!
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLIENT_ROOT = resolve(__dirname, "..");
const DIST_DIR = resolve(CLIENT_ROOT, "dist");
const OTA_DIR = resolve(DIST_DIR, "ota");

const pkg = JSON.parse(readFileSync(resolve(CLIENT_ROOT, "package.json"), "utf8"));
const baseVersion = pkg.version || "0.2.0";
const shaShort = (
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.GITHUB_SHA ||
  ""
).slice(0, 7);
const buildTag = shaShort || String(Math.floor(Date.now() / 1000));
const otaVersion = `${baseVersion}+${buildTag}`;

// Standard IEEE 802.3 CRC32 table
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function collectFiles(dir, files = []) {
  for (const name of readdirSync(dir)) {
    if (name === "ota" && dir === DIST_DIR) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectFiles(full, files);
    } else if (st.isFile()) {
      files.push(full);
    }
  }
  return files;
}

function createZipBuffer(rootDir, filePaths) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const fullPath of filePaths) {
    const relName = relative(rootDir, fullPath).split("\\").join("/");
    const nameBuf = Buffer.from(relName, "utf8");
    const rawData = readFileSync(fullPath);
    const compressed = deflateRawSync(rawData, { level: 9 });
    const useDeflate = compressed.length < rawData.length;
    const payload = useDeflate ? compressed : rawData;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(rawData);

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, payload);

    // Central directory header (46 bytes + filename)
    const cdHeader = Buffer.alloc(46);
    cdHeader.writeUInt32LE(0x02014b50, 0);
    cdHeader.writeUInt16LE(20, 4); // version made by
    cdHeader.writeUInt16LE(20, 6); // version needed
    cdHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    cdHeader.writeUInt16LE(method, 10);
    cdHeader.writeUInt16LE(0, 12);
    cdHeader.writeUInt16LE(0, 14);
    cdHeader.writeUInt32LE(crc, 16);
    cdHeader.writeUInt32LE(payload.length, 20);
    cdHeader.writeUInt32LE(rawData.length, 24);
    cdHeader.writeUInt16LE(nameBuf.length, 28);
    cdHeader.writeUInt16LE(0, 30);
    cdHeader.writeUInt16LE(0, 32);
    cdHeader.writeUInt16LE(0, 34);
    cdHeader.writeUInt16LE(0, 36);
    cdHeader.writeUInt32LE(0, 38);
    cdHeader.writeUInt32LE(offset, 42);

    centralParts.push(cdHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralSize = centralParts.reduce((acc, b) => acc + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(filePaths.length, 8);
  eocd.writeUInt16LE(filePaths.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

mkdirSync(OTA_DIR, { recursive: true });
const files = collectFiles(DIST_DIR);
const zipFileName = `bundle-${otaVersion.replace(/[^a-zA-Z0-9._-]/g, "-")}.zip`;
const zipBuf = createZipBuffer(DIST_DIR, files);
writeFileSync(resolve(OTA_DIR, zipFileName), zipBuf);

const manifest = {
  version: otaVersion,
  url: `/ota/${zipFileName}`,
  builtAt: new Date().toISOString(),
  fileCount: files.length,
  sizeBytes: zipBuf.length,
};
writeFileSync(resolve(OTA_DIR, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
console.log(
  `[OTA] Packaged ${files.length} files -> dist/ota/${zipFileName} (${(zipBuf.length / 1024).toFixed(1)} KB)`
);
