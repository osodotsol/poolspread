'use strict';
// Drop-in replacement for bigint-buffer@1.1.5, wired in through package.json "overrides".
// The upstream package has an unpatched native-code overflow in toBigIntLE (GHSA-3gc7-fjrx-p6mg).
// This version has no native addon: every conversion is plain JS with explicit input checks.

function asBytes(buf) {
  if (!(buf instanceof Uint8Array)) throw new TypeError('Expected a Buffer or Uint8Array');
  return buf;
}
function toHex(bytes, reverse) {
  let s = '';
  if (reverse) for (let i = bytes.length - 1; i >= 0; i--) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
  else for (let i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
  return s;
}
function toBigIntLE(buf) {
  const hex = toHex(asBytes(buf), true);
  return hex.length === 0 ? BigInt(0) : BigInt('0x' + hex);
}
function toBigIntBE(buf) {
  const hex = toHex(asBytes(buf), false);
  return hex.length === 0 ? BigInt(0) : BigInt('0x' + hex);
}
function checked(num, width) {
  if (typeof num !== 'bigint') throw new TypeError('Expected a BigInt');
  if (!Number.isSafeInteger(width) || width < 0) throw new RangeError('Invalid width');
  if (num < BigInt(0)) throw new RangeError('Negative BigInt is not supported');
}
// Keeps the low `width` bytes (same as the native implementation) and never writes outside the new buffer.
function toBufferBE(num, width) {
  checked(num, width);
  const out = Buffer.alloc(width);
  let v = num;
  const mask = BigInt(255), eight = BigInt(8);
  for (let i = width - 1; i >= 0 && v > BigInt(0); i--) { out[i] = Number(v & mask); v >>= eight; }
  return out;
}
function toBufferLE(num, width) {
  return toBufferBE(num, width).reverse();
}
module.exports = { toBigIntLE, toBigIntBE, toBufferLE, toBufferBE };
