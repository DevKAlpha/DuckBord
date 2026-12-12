/**
 * Team board keys (story 43): who may edit, without a server.
 *
 * The invite link carries the editors' secret (`shareKey`). From it each
 * editor derives the same Ed25519 key pair (seed = SHA-256 of the secret):
 *  - the public half is the board's view key: the room password for
 *    everyone, and the secret of the read-only "watch" link;
 *  - the private half signs every change an editor sends.
 *
 * Every peer checks each change against the view key and drops what is not
 * signed by an editor. An observer can join and read, but nothing it sends
 * is applied by anyone, not even by a modified app. A new secret (regenerating
 * the links) means a new room and new keys: whoever had the old links is out.
 *
 * WebCrypto Ed25519: Chromium 137+ (Electron 45), Firefox 129+, Safari 17+.
 */

const subtle = globalThis.crypto.subtle;
/** PKCS#8 header of an Ed25519 private key, followed by its 32-byte seed (RFC 8410). */
const PKCS8_PREFIX = [
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20,
];
const SIGNATURE_BYTES = 64;
const ED25519 = { name: 'Ed25519' } as const;

const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** The editors' signing key, derived from the secret. */
async function signingKey(shareKey: string): Promise<CryptoKey> {
  const seed = await subtle.digest('SHA-256', new TextEncoder().encode(`devbord-team:${shareKey}`));
  const pkcs8 = new Uint8Array([...PKCS8_PREFIX, ...new Uint8Array(seed)]);
  // Extractable so its public half (the view key) can be read from the JWK.
  return subtle.importKey('pkcs8', pkcs8, ED25519, true, ['sign']);
}

/** The view key of a board: the public half of the editors' key (base64url). */
export async function viewKeyOf(shareKey: string): Promise<string> {
  const jwk = await subtle.exportKey('jwk', await signingKey(shareKey));
  return jwk.x!;
}

export interface TeamKeys {
  /** Room password for everyone; the secret of the watch link. */
  viewKey: string;
  /** Editors only: the change with its signature in front, ready to send. */
  seal?: (update: Uint8Array) => Promise<Uint8Array>;
  /** The change inside a message, or null when no editor signed it. */
  open: (message: Uint8Array) => Promise<Uint8Array | null>;
}

/** Keys for an editor (with the secret) or an observer (with the view key only). */
export async function teamKeys(
  access: { shareKey: string } | { viewKey: string },
): Promise<TeamKeys> {
  const signer = 'shareKey' in access ? await signingKey(access.shareKey) : null;
  const viewKey = signer
    ? (await subtle.exportKey('jwk', signer)).x!
    : (access as { viewKey: string }).viewKey;
  const verifier = await subtle.importKey('raw', fromBase64Url(viewKey), ED25519, false, [
    'verify',
  ]);

  return {
    viewKey,
    seal: signer
      ? async (update) => {
          // slice: WebCrypto wants bytes on a plain ArrayBuffer.
          const signature = new Uint8Array(await subtle.sign(ED25519, signer, update.slice()));
          const message = new Uint8Array(SIGNATURE_BYTES + update.length);
          message.set(signature);
          message.set(update, SIGNATURE_BYTES);
          return message;
        }
      : undefined,
    open: async (message) => {
      if (message.length <= SIGNATURE_BYTES) return null;
      const update = message.slice(SIGNATURE_BYTES);
      const ok = await subtle
        .verify(ED25519, verifier, message.slice(0, SIGNATURE_BYTES), update)
        .catch(() => false);
      return ok ? update : null;
    },
  };
}
