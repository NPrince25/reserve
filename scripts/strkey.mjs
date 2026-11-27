// Just enough of Stellar's StrKey encoding to make valid G addresses for test
// inputs. It is test tooling only; the library itself treats keys as opaque.

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const VERSION_ED25519_PUBLIC_KEY = 6 << 3; // 48, which makes the address start with G

function crc16xmodem(bytes) {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function base32(bytes) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function unbase32(text) {
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of text) {
    const index = ALPHABET.indexOf(ch);
    if (index < 0) throw new Error(`not base32: ${ch}`);
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Uint8Array.from(out);
}

/** Encodes 32 raw bytes as a G address. */
export function encodeAddress(key32) {
  if (key32.length !== 32) throw new Error("an ed25519 public key is 32 bytes");
  const payload = Uint8Array.from([VERSION_ED25519_PUBLIC_KEY, ...key32]);
  const crc = crc16xmodem(payload);
  return base32(Uint8Array.from([...payload, crc & 255, crc >>> 8]));
}

/** Returns the 32 raw bytes of a G address, or throws if the checksum is wrong. */
export function decodeAddress(address) {
  const raw = unbase32(address);
  if (raw.length !== 35 || raw[0] !== VERSION_ED25519_PUBLIC_KEY) throw new Error("not a G address");
  const payload = raw.slice(0, 33);
  const crc = crc16xmodem(payload);
  if ((crc & 255) !== raw[33] || crc >>> 8 !== raw[34]) throw new Error("bad checksum");
  return payload.slice(1);
}
