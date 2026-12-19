// API do painel: login por senha única, sessão em cookie e sincronização de registros no D1.
// Os arquivos do site (pasta public) são servidos pelo próprio Worker.

const ENC = new TextEncoder();
const COOKIE = 'sid';
const SESSION_DAYS = 30;
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

const toB64 = (buf) => {
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s);
};
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toB64Url = (buf) => toB64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', ENC.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

// Formato guardado no segredo: pbkdf2$<iterações>$<sal em base64>$<hash em base64>
async function checkPassword(password, stored) {
  const [kind, iter, salt, hash] = (stored || '').split('$');
  if (kind !== 'pbkdf2' || !iter || !salt || !hash) return false;
  const got = await pbkdf2(password, fromB64(salt), Number(iter));
  return safeEqual(got, fromB64(hash));
}

async function hmac(secret, message) {
  const key = await crypto.subtle.importKey('raw', ENC.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, ENC.encode(message)));
}

async function makeToken(env) {
  const exp = Date.now() + SESSION_DAYS * 24 * 3600 * 1000;
  return `${exp}.${toB64Url(await hmac(env.SESSION_SECRET, String(exp)))}`;
}

async function validToken(env, token) {
  if (!token) return false;
  const [exp, sig] = token.split('.');
  if (!exp || !sig || !(Number(exp) > Date.now())) return false;
  const want = toB64Url(await hmac(env.SESSION_SECRET, exp));
  return safeEqual(ENC.encode(sig), ENC.encode(want));
}

function getCookie(request, name) {
  const m = (request.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]*)'));
  return m ? m[1] : null;
}

function cookieHeader(value, maxAge, secure) {
  return `${COOKIE}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
}

async function login(request, env, url) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const since = Date.now() - WINDOW_MS;
  await env.DB.prepare('DELETE FROM login_attempts WHERE ts < ?1').bind(since).run();
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ?1 AND ts > ?2').bind(ip, since).first();
  if ((row?.n ?? 0) >= MAX_ATTEMPTS) return json({ error: 'Muitas tentativas. Tente de novo em 15 minutos.' }, 429);

  let password = '';
  try {
    password = String((await request.json()).password ?? '');
  } catch {
    return json({ error: 'Pedido inválido.' }, 400);
  }
  if (!password || password.length > 200 || !(await checkPassword(password, env.SITE_PASSWORD_HASH))) {
    await env.DB.prepare('INSERT INTO login_attempts (ip, ts) VALUES (?1, ?2)').bind(ip, Date.now()).run();
    return json({ error: 'Senha incorreta.' }, 401);
  }
  await env.DB.prepare('DELETE FROM login_attempts WHERE ip = ?1').bind(ip).run();
  const token = await makeToken(env);
  return json({ ok: true }, 200, { 'set-cookie': cookieHeader(token, SESSION_DAYS * 86400, url.protocol === 'https:') });
}

async function sync(request, env) {
  const body = await request.json();
  const since = Number(body.since) || 0;
  const incoming = Array.isArray(body.records) ? body.records.slice(0, 500) : [];
  const now = Date.now();

  const statements = [];
  for (const r of incoming) {
    if (typeof r?.id !== 'string' || r.id.length > 160) continue;
    if (typeof r.type !== 'string' || r.type.length > 40) continue;
    if (!Number.isFinite(r.updatedAt)) continue;
    const data = JSON.stringify(r.data ?? {});
    if (data.length > 30000) continue;
    statements.push(
      env.DB.prepare(
        `INSERT INTO records (id, type, data, updated_at, deleted, srv_ts)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(id) DO UPDATE SET type = ?2, data = ?3, updated_at = ?4, deleted = ?5, srv_ts = ?6
         WHERE excluded.updated_at >= records.updated_at`,
      ).bind(r.id, r.type, data, r.updatedAt, r.deleted ? 1 : 0, now),
    );
  }
  if (statements.length) await env.DB.batch(statements);

  const LIMIT = 1000;
  const { results } = await env.DB.prepare(
    'SELECT id, type, data, updated_at, deleted, srv_ts FROM records WHERE srv_ts > ?1 ORDER BY srv_ts LIMIT ?2',
  )
    .bind(since, LIMIT)
    .all();

  const more = results.length === LIMIT;
  const cursor = more ? results[results.length - 1].srv_ts : now;
  return json({
    cursor,
    more,
    records: results.map((r) => ({
      id: r.id,
      type: r.type,
      data: JSON.parse(r.data),
      updatedAt: r.updated_at,
      deleted: !!r.deleted,
    })),
  });
}

async function handleApi(request, env, url) {
  if (!env.SITE_PASSWORD_HASH || !env.SESSION_SECRET) {
    return json({ error: 'Configuração incompleta: defina SITE_PASSWORD_HASH e SESSION_SECRET.' }, 500);
  }
  const path = url.pathname;
  const isPost = request.method === 'POST';

  // Pedidos que alteram algo precisam do cabeçalho do próprio site (proteção extra contra CSRF).
  if (isPost && request.headers.get('x-requested-with') !== 'painel') return json({ error: 'Pedido recusado.' }, 403);

  if (path === '/api/login' && isPost) return login(request, env, url);
  if (path === '/api/logout' && isPost) {
    return json({ ok: true }, 200, { 'set-cookie': cookieHeader('', 0, url.protocol === 'https:') });
  }

  if (!(await validToken(env, getCookie(request, COOKIE)))) return json({ error: 'Não autenticado.' }, 401);

  if (path === '/api/session' && request.method === 'GET') return json({ ok: true });
  if (path === '/api/sync' && isPost) return sync(request, env);
  return json({ error: 'Não encontrado.' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      return await handleApi(request, env, url);
    } catch (err) {
      console.error(err);
      return json({ error: 'Erro interno.' }, 500);
    }
  },
};
