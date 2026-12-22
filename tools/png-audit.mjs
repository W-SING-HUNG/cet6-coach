import { crc32, inflateSync } from "node:zlib";

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_PIXELS_BYTES = 64 * 1024 * 1024;
const MAX_TEXT_BYTES = 1024 * 1024;

// Both compressed text formats begin with a null-terminated keyword.
function compressedText(type, payload) {
  if (type !== "zTXt" && type !== "iTXt") return null;
  let pos = payload.indexOf(0) + 1;
  if (!pos || (type === "iTXt" && payload[pos++] !== 1)) return null;
  if (payload[pos++] !== 0) return null;
  if (type === "iTXt") {
    // Language tag and translated keyword.
    pos = payload.indexOf(0, pos) + 1;
    if (!pos) return null;
    pos = payload.indexOf(0, pos) + 1;
    if (!pos) return null;
  }
  return payload.subarray(pos);
}

/**
 * Return the non-pixel content of a verified, non-interlaced RGB(A) PNG.
 * Unknown formats and malformed streams get the ordinary full-object scan.
 * Never trust the filename or discard metadata, unknown chunks or trailing data.
 */
export function pngAuditText(bytes) {
  if (!bytes.subarray(0, 8).equals(SIGNATURE) || bytes.length < 45) return null;
  if (bytes.readUInt32BE(8) !== 13 || bytes.toString("latin1", 12, 16) !== "IHDR") return null;
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const channels = bytes[25] === 2 ? 3 : bytes[25] === 6 ? 4 : 0;
  if (!width || !height || !channels || bytes[24] !== 8 || bytes.readUIntBE(26, 3) !== 0) return null;
  const stride = 1 + width * channels;
  const size = stride * height;
  if (size > MAX_PIXELS_BYTES) return null;

  const pixels = [];
  const fields = [];
  let remaining = MAX_TEXT_BYTES;
  try {
    for (let pos = 8, count = 0; pos + 12 <= bytes.length && count < 16384; count++) {
      const end = pos + 8 + bytes.readUInt32BE(pos);
      if (end + 4 > bytes.length || crc32(bytes.subarray(pos + 4, end)) !== bytes.readUInt32BE(end)) return null;
      const type = bytes.toString("latin1", pos + 4, pos + 8);
      const payload = bytes.subarray(pos + 8, end);
      pos = end + 4;
      if (type === "IDAT") {
        pixels.push(payload);
      } else if (type === "IEND") {
        if (payload.length || !pixels.length) return null;
        const stream = Buffer.concat(pixels);
        const { buffer, engine } = inflateSync(stream, { info: true, maxOutputLength: size });
        if (buffer.length !== size || engine.bytesWritten !== stream.length) return null;
        for (let row = 0; row < size; row += stride) if (buffer[row] > 4) return null;
        fields.push(bytes.toString("utf8", pos));
        return fields.join("\n");
      } else {
        fields.push(type, payload.toString("utf8"));
        const compressed = compressedText(type, payload);
        if (compressed) {
          const text = inflateSync(compressed, { maxOutputLength: remaining });
          remaining -= text.length;
          fields.push(text.toString("utf8"));
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}
