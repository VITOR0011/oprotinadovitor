import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { verifyGoogleIdToken } from '../worker/google-auth.js';

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const encoder = new TextEncoder();
const clientId = 'rotinas-test.apps.googleusercontent.com';
const allowedEmail = 'vitor@example.com';
const nonce = 'test-nonce-from-http-only-cookie';
const kid = 'rotinas-test-key';
const pair = await crypto.subtle.generateKey(
  {
    name: 'RSASSA-PKCS1-v1_5',
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: 'SHA-256',
  },
  true,
  ['sign', 'verify'],
);
const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
publicJwk.kid = kid;
publicJwk.alg = 'RS256';
publicJwk.use = 'sig';

function base64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function jsonPart(value) {
  return base64Url(encoder.encode(JSON.stringify(value)));
}

async function issueToken(overrides = {}, headerOverrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT', kid, ...headerOverrides };
  const claims = {
    iss: 'https://accounts.google.com',
    aud: clientId,
    sub: 'google-subject-123',
    email: allowedEmail,
    email_verified: true,
    nonce,
    iat: now,
    exp: now + 3600,
    ...overrides,
  };
  const content = jsonPart(header) + '.' + jsonPart(claims);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, encoder.encode(content));
  return content + '.' + base64Url(new Uint8Array(signature));
}

const fetchKeys = async (url) => {
  assert.equal(url, 'https://www.googleapis.com/oauth2/v3/certs');
  return new Response(JSON.stringify({ keys: [publicJwk] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
};
const options = { clientId, allowedEmail, nonce };

const validToken = await issueToken();
const valid = await verifyGoogleIdToken(validToken, options, fetchKeys);
assert.deepEqual(valid, { email: allowedEmail, subject: 'google-subject-123' });

const wrongAudience = await issueToken({ aud: 'another-client.apps.googleusercontent.com' });
const wrongEmail = await issueToken({ email: 'someone-else@example.com' });
const unverifiedEmail = await issueToken({ email_verified: false });
const wrongNonce = await issueToken({ nonce: 'different-nonce' });
const expiredToken = await issueToken({ exp: Math.floor(Date.now() / 1000) - 1 });
const wrongAlgorithm = await issueToken({}, { alg: 'none' });

await assert.rejects(() => verifyGoogleIdToken(wrongAudience, options, fetchKeys), /not authorized/);
await assert.rejects(() => verifyGoogleIdToken(wrongEmail, options, fetchKeys), /not authorized/);
await assert.rejects(() => verifyGoogleIdToken(unverifiedEmail, options, fetchKeys), /not authorized/);
await assert.rejects(() => verifyGoogleIdToken(wrongNonce, options, fetchKeys), /not authorized/);
await assert.rejects(() => verifyGoogleIdToken(expiredToken, options, fetchKeys), /not authorized/);
await assert.rejects(() => verifyGoogleIdToken(wrongAlgorithm, options, fetchKeys), /Unsupported/);

const [signedHeader, signedPayload, signedSignature] = validToken.split('.');
const changedFirstCharacter = signedSignature[0] === 'A' ? 'B' : 'A';
const tampered = signedHeader + '.' + signedPayload + '.' + changedFirstCharacter + signedSignature.slice(1);
await assert.rejects(() => verifyGoogleIdToken(tampered, options, fetchKeys), /signature is invalid/);
await assert.rejects(() => verifyGoogleIdToken(validToken, { ...options, nonce: '' }, fetchKeys), /not configured/);

console.log('Google ID token validation passed: signature, issuer, audience, expiry, nonce, email and allowlist.');
