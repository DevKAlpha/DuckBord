/**
 * How DuckBord and its MCP server prove to each other that they share a key,
 * without ever sending it: each side signs the other's random number
 * (HMAC-SHA-256). Someone who listens learns nothing they can use again, and
 * a program that takes the server's place cannot answer. The labels keep one
 * side's proof from being sent back as the other's.
 *
 * The same words are in apps/desktop/src/agentDoor.ts and in DuckBord_MCP
 * (src/handshake.rs): the three must agree.
 */
const encoder = new TextEncoder();

export const randomHex = (bytes = 32) =>
  [...crypto.getRandomValues(new Uint8Array(bytes))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

const fromHex = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

/** A key or a nonce as it travels: 32 bytes in hexadecimal. */
export const isHex32 = (s: unknown): s is string =>
  typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);

export async function sign(key: string, text: string): Promise<string> {
  const secret = await crypto.subtle.importKey(
    'raw',
    fromHex(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', secret, encoder.encode(text));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Compares without stopping at the first difference: the time it takes says nothing. */
export function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return diff === 0;
}

/** What the page signs for the server, and the server for the page. */
export const proofs = (serverNonce: string, pageNonce: string) => ({
  page: `duckbord-client|${serverNonce}|${pageNonce}`,
  server: `duckbord-server|${serverNonce}|${pageNonce}`,
  /** The lasting key, made from the one in the pairing link, which is used once. */
  key: `duckbord-key|${serverNonce}|${pageNonce}`,
});
