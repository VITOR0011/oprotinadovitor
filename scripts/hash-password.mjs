// Gera o hash da senha do site e um segredo de sessão.
// Uso: npm run senha          (pede a senha sem mostrar na tela)
//      npm run senha -- "frase longa"
import { webcrypto as crypto, randomBytes } from 'node:crypto';

const ITER = 100000; // limite do Cloudflare Workers

async function ask() {
  if (process.argv[2]) return process.argv[2];
  process.stdout.write('Nova senha (não aparece enquanto você digita): ');
  return new Promise((resolve) => {
    let value = '';
    process.stdin.setRawMode?.(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', function onData(ch) {
      for (const c of ch) {
        if (c === '\r' || c === '\n' || c === '\u0004') {
          process.stdin.setRawMode?.(false);
          process.stdin.pause();
          process.stdin.off('data', onData);
          process.stdout.write('\n');
          return resolve(value);
        }
        if (c === '\u0003') process.exit(1);
        if (c === '\u007f') value = value.slice(0, -1);
        else value += c;
      }
    });
  });
}

const password = await ask();
if (password.length < 12) {
  console.error('Use pelo menos 12 caracteres. Uma frase longa é melhor que uma senha curta e complicada.');
  process.exit(1);
}
const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, key, 256));
const b64 = (u8) => Buffer.from(u8).toString('base64');
const hash = `pbkdf2$${ITER}$${b64(salt)}$${b64(bits)}`;
const secret = randomBytes(32).toString('hex');

console.log('\nPara usar no Cloudflare (cole cada valor quando o comando pedir):\n');
console.log('  npx wrangler secret put SITE_PASSWORD_HASH');
console.log('  ' + hash + '\n');
console.log('  npx wrangler secret put SESSION_SECRET');
console.log('  ' + secret + '\n');
console.log('Para testar no seu computador, crie o arquivo .dev.vars (ele não vai para o GitHub) com:\n');
console.log(`SITE_PASSWORD_HASH="${hash}"`);
console.log(`SESSION_SECRET="${secret}"`);
