const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const encoder = new TextEncoder();

function decodeBase64Url(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error('Invalid token encoding.');
  }
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function decodeJsonPart(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

/**
 * Validates a Google Identity Services ID token without trusting browser-supplied claims.
 * The allowed email and nonce are checked only after the RS256 signature is verified.
 */
export async function verifyGoogleIdToken(token, options, fetchImpl = fetch) {
  const clientId = String(options?.clientId || '');
  const allowedEmail = String(options?.allowedEmail || '').trim().toLowerCase();
  const expectedNonce = String(options?.nonce || '');

  if (!clientId || !allowedEmail || !expectedNonce) throw new Error('Google sign-in is not configured.');
  if (typeof token !== 'string' || token.length > 16000) throw new Error('Invalid Google credential.');

  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Invalid Google credential.');

  const header = decodeJsonPart(parts[0]);
  const claims = decodeJsonPart(parts[1]);
  if (header?.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported Google signing key.');
  }

  const response = await fetchImpl(GOOGLE_JWKS_URL, {
    headers: { accept: 'application/json' },
  });
  if (!response.ok) throw new Error('Could not retrieve Google signing keys.');
  const keySet = await response.json();
  const jwk = Array.isArray(keySet?.keys)
    ? keySet.keys.find((key) => key.kid === header.kid && key.kty === 'RSA'
      && (!key.alg || key.alg === 'RS256') && (!key.use || key.use === 'sig'))
    : null;
  if (!jwk) throw new Error('Google signing key was not found.');

  const publicKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const signature = decodeBase64Url(parts[2]);
  const signedContent = encoder.encode(parts[0] + '.' + parts[1]);
  const signatureValid = await crypto.subtle.verify(
    { name: 'RSASSA-PKCS1-v1_5' },
    publicKey,
    signature,
    signedContent,
  );
  if (!signatureValid) throw new Error('Google credential signature is invalid.');

  const now = Math.floor(Date.now() / 1000);
  const audienceMatches = claims.aud === clientId
    || (Array.isArray(claims.aud) && claims.aud.includes(clientId));
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss)
    || !audienceMatches
    || (claims.azp && claims.azp !== clientId)
    || !Number.isFinite(claims.exp)
    || claims.exp <= now
    || !Number.isFinite(claims.iat)
    || claims.iat > now + 300
    || claims.nonce !== expectedNonce
    || claims.email_verified !== true
    || typeof claims.email !== 'string'
    || claims.email.trim().toLowerCase() !== allowedEmail
    || typeof claims.sub !== 'string'
    || !claims.sub
    || claims.sub.length > 255) {
    throw new Error('Google account claims are not authorized.');
  }

  return { email: claims.email.trim().toLowerCase(), subject: claims.sub };
}
