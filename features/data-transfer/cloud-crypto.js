// cloud-crypto.js — 同步合言葉加密（自行实现，借鉴 tai-hub 思路：端末加密后才上传）
// PBKDF2-SHA256(210k) 派生 AES-GCM-256 密钥；密文包 {v,salt,iv,data} base64。
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (buf) => { const u = new Uint8Array(buf); let s = '';
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
  return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function deriveKey(passphrase, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 210000, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function encryptPack(plaintext, passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plaintext));
  return JSON.stringify({ v: 1, salt: b64(salt), iv: b64(iv), data: b64(data) });
}
export async function decryptPack(packJson, passphrase) {
  const p = JSON.parse(packJson);
  if (p.v !== 1) throw new Error('unsupported pack version');
  const key = await deriveKey(passphrase, unb64(p.salt));
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64(p.iv) }, key, unb64(p.data));
  return dec.decode(plain);
}
