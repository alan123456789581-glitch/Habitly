// Web Push 傳送（RFC 8291 加密內容、RFC 8292 VAPID 簽章），只用 WebCrypto，不靠其他套件
// Supabase 雲端函式（Deno）和本機測試（Node）都能直接用

const encoder = new TextEncoder();

export function base64UrlEncode(bytes) {
  let binary = "";
  new Uint8Array(bytes).forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(text) {
  const base64 = String(text).replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function concat(...parts) {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  parts.forEach((part) => {
    result.set(part, offset);
    offset += part.length;
  });
  return result;
}

async function hkdf(salt, inputKey, info, length) {
  const key = await crypto.subtle.importKey("raw", inputKey, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8);
  return new Uint8Array(bits);
}

// 產生一組 VAPID 金鑰：公鑰給瀏覽器訂閱用，私鑰（JWK）只存在伺服器
export async function generateVapidKeys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicKey = base64UrlEncode(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)));
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return { publicKey, privateJwk };
}

export async function importVapidKeys(publicKey, privateJwk) {
  const privateKey = await crypto.subtle.importKey("jwk", privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return { publicKey, privateKey };
}

// VAPID 簽章：讓推播服務知道是哪個伺服器送的
export async function vapidAuthorization(endpoint, vapid, subject, expiresInSeconds = 12 * 60 * 60) {
  const audience = new URL(endpoint).origin;
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = base64UrlEncode(encoder.encode(JSON.stringify({
    aud: audience,
    exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
    sub: subject
  })));
  const unsigned = `${header}.${claims}`;
  // WebCrypto 的 ECDSA 簽章本來就是 r||s 64 bytes，正好是 JWT（ES256）要的格式
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, vapid.privateKey, encoder.encode(unsigned)));
  return `vapid t=${unsigned}.${base64UrlEncode(signature)}, k=${vapid.publicKey}`;
}

// 把要送的內容加密成 aes128gcm 格式（只有那個瀏覽器解得開）
// salt、serverKeys 只在測試時指定，平常每次都隨機產生
export async function encryptPayload(p256dh, authSecret, plaintext, { salt, serverKeys } = {}) {
  const userAgentPublic = base64UrlDecode(p256dh);
  const auth = base64UrlDecode(authSecret);
  const recordSalt = salt || crypto.getRandomValues(new Uint8Array(16));
  const keys = serverKeys || await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const userAgentKey = await crypto.subtle.importKey("raw", userAgentPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: userAgentKey }, keys.privateKey, 256));
  const keyInfo = concat(encoder.encode("WebPush: info\0"), userAgentPublic, serverPublic);
  const inputKey = await hkdf(auth, sharedSecret, keyInfo, 32);
  const contentKey = await hkdf(recordSalt, inputKey, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(recordSalt, inputKey, encoder.encode("Content-Encoding: nonce\0"), 12);
  const aesKey = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["encrypt"]);
  // 0x02：唯一（也是最後）一段內容的結尾標記
  const record = concat(plaintext, new Uint8Array([2]));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, record));
  const header = new Uint8Array(21 + serverPublic.length);
  header.set(recordSalt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = serverPublic.length;
  header.set(serverPublic, 21);
  return concat(header, encrypted);
}

// 送一則推播；回傳推播服務的 HTTP 狀態（404 / 410 代表這個訂閱已經失效）
export async function sendWebPush(subscription, payload, vapid, subject, { ttl = 900, fetchImpl = fetch } = {}) {
  const body = await encryptPayload(subscription.p256dh, subscription.auth, encoder.encode(JSON.stringify(payload)));
  const response = await fetchImpl(subscription.endpoint, {
    method: "POST",
    headers: {
      Authorization: await vapidAuthorization(subscription.endpoint, vapid, subject),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(ttl),
      Urgency: "high"
    },
    body
  });
  const detail = response.ok ? "" : (await response.text().catch(() => "")).slice(0, 300);
  return { status: response.status, detail };
}
