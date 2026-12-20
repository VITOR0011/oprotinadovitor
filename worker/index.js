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


// ---------- notificações push (inclusive com o Rotinas fechado) ----------
const b64url = (bytes) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (s) => {
  const raw = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(raw + '='.repeat((4 - raw.length % 4) % 4)), (c) => c.charCodeAt(0));
};
const joinBytes = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) { out.set(p, offset); offset += p.length; }
  return out;
};
async function hmac256(keyBytes, data) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, data));
}
async function hkdfExtract(salt, ikm) {
  return hmac256(salt, ikm);
}
async function hkdfExpand(prk, info, length) {
  let previous = new Uint8Array(0), output = new Uint8Array(0), counter = 1;
  while (output.length < length) {
    previous = await hmac256(prk, joinBytes(previous, info, Uint8Array.of(counter++)));
    output = joinBytes(output, previous);
  }
  return output.slice(0, length);
}
async function vapidKeys(env) {
  if (!env.VAPID_PRIVATE_JWK) throw new Error('Chave VAPID não configurada.');
  const jwk = JSON.parse(env.VAPID_PRIVATE_JWK);
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.d || !jwk.x || !jwk.y) throw new Error('Chave VAPID inválida.');
  const privateKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const publicBytes = joinBytes(Uint8Array.of(4), unb64url(jwk.x), unb64url(jwk.y));
  return { privateKey, publicBytes, publicKey: b64url(publicBytes) };
}
async function vapidToken(env, audience, keys) {
  const head = b64url(ENC.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64url(ENC.encode(JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://rotinas.site' })));
  const input = head + '.' + body;
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, ENC.encode(input)));
  return input + '.' + b64url(signature);
}
async function encryptPush(subscription, payload) {
  const clientPublic = unb64url(subscription.p256dh);
  const authSecret = unb64url(subscription.auth);
  if (clientPublic.length !== 65 || authSecret.length !== 16) throw new Error('Chaves da inscrição inválidas.');
  const clientKey = await crypto.subtle.importKey('raw', clientPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const serverPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey('raw', serverPair.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: clientKey }, serverPair.privateKey, 256));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyPrk = await hkdfExtract(authSecret, shared);
  const info = joinBytes(ENC.encode('WebPush: info\0'), clientPublic, serverPublic);
  const ikm = await hkdfExpand(keyPrk, info, 32);
  const prk = await hkdfExtract(salt, ikm);
  const cek = await hkdfExpand(prk, ENC.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdfExpand(prk, ENC.encode('Content-Encoding: nonce\0'), 12);
  const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const plaintext = joinBytes(ENC.encode(JSON.stringify(payload)), Uint8Array.of(2));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, aesKey, plaintext));
  return joinBytes(salt, Uint8Array.of(0, 0, 16, 0), Uint8Array.of(serverPublic.length), serverPublic, ciphertext);
}
async function sendWebPush(env, subscription, payload, keys) {
  const endpoint = new URL(subscription.endpoint);
  if (endpoint.protocol !== 'https:') throw new Error('Endpoint de notificação inválido.');
  const token = await vapidToken(env, endpoint.origin, keys);
  const body = await encryptPush(subscription, payload);
  return fetch(endpoint.href, {
    method: 'POST',
    headers: {
      Authorization: 'vapid t=' + token + ', k=' + keys.publicKey,
      TTL: '86400',
      Urgency: 'normal',
      'Content-Type': 'application/octet-stream',
      'Content-Encoding': 'aes128gcm',
    },
    body,
  });
}
async function ensurePushTables(env) {
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS push_subscriptions (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS push_sent (reminder_key TEXT PRIMARY KEY, sent_at INTEGER NOT NULL)'),
  ]);
}
function localClock(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bahia', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map((p) => [p.type, p.value]));
  const date = parts.year + '-' + parts.month + '-' + parts.day;
  return { date, time: parts.hour + ':' + parts.minute, minute: Number(parts.hour) * 60 + Number(parts.minute), weekday: (new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7 };
}
function dueNow(time, minute) {
  if (!/^\d{2}:\d{2}$/.test(time || '')) return false;
  const [h, m] = time.split(':').map(Number);
  const elapsed = minute - (h * 60 + m);
  return elapsed >= 0 && elapsed <= 2;
}
async function sendDueReminders(env) {
  await ensurePushTables(env);
  const subscriptions = (await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions').all()).results || [];
  if (!subscriptions.length) return;
  const clock = localClock(new Date());
  const rows = (await env.DB.prepare("SELECT id, type, data FROM records WHERE deleted = 0 AND type IN ('habit','task','evento','bloco','log')").all()).results || [];
  const due = [];
  const completedHabits = new Set();
  for (const row of rows) {
    let d;
    try { d = JSON.parse(row.data); } catch { continue; }
    if (row.type === 'log' && d.date === clock.date && d.done && d.habitId) completedHabits.add(d.habitId);
  }
  for (const row of rows) {
    let d;
    try { d = JSON.parse(row.data); } catch { continue; }
    if (row.type === 'habit' && !completedHabits.has(row.id) && d.hora && (d.days ?? [0,1,2,3,4,5,6]).includes(clock.weekday) && dueNow(d.hora, clock.minute)) {
      due.push({ id: row.id, time: d.hora, title: d.nome || 'Hábito', body: 'Está na hora do seu hábito.', url: '/#/hoje' });
    } else if (row.type === 'task' && !d.done && d.prazo === clock.date && d.hora && dueNow(d.hora, clock.minute)) {
      due.push({ id: row.id, time: d.hora, title: d.titulo || 'Tarefa', body: 'Sua tarefa está agendada para agora.', url: '/#/hoje' });
    } else if (row.type === 'evento' && d.data === clock.date && d.hora && dueNow(d.hora, clock.minute)) {
      due.push({ id: row.id, time: d.hora, title: d.titulo || 'Compromisso', body: 'Você tem um compromisso agora.', url: '/#/calendario' });
    } else if (row.type === 'bloco' && d.inicio && (d.days ?? []).includes(clock.weekday) && dueNow(d.inicio, clock.minute)) {
      due.push({ id: row.id, time: d.inicio, title: d.nome || 'Atividade', body: 'Um bloco da sua rotina está começando.', url: '/#/semana' });
    }
  }
  if (!due.length) return;
  const keys = await vapidKeys(env);
  for (const item of due) {
    for (const sub of subscriptions) {
      const reminderKey = item.id + '|' + clock.date + '|' + item.time + '|' + sub.endpoint;
      const claim = await env.DB.prepare('INSERT OR IGNORE INTO push_sent (reminder_key, sent_at) VALUES (?1, ?2)').bind(reminderKey, Date.now()).run();
      if (!(claim.meta?.changes > 0)) continue;
      try {
        const response = await sendWebPush(env, sub, { title: item.title, body: item.body, url: item.url }, keys);
        if (!response.ok) {
          if (response.status === 404 || response.status === 410) {
            await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1').bind(sub.endpoint).run();
          } else {
            await env.DB.prepare('DELETE FROM push_sent WHERE reminder_key = ?1').bind(reminderKey).run();
          }
        }
      } catch (error) {
        await env.DB.prepare('DELETE FROM push_sent WHERE reminder_key = ?1').bind(reminderKey).run();
        console.error('Falha ao enviar notificação push:', error);
      }
    }
  }
}

// ---------- feed de calendário (.ics) ----------
const icsToken = async (env) => [...(await hmac(env.SESSION_SECRET, 'ics'))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
const icsEsc = (t) => String(t ?? '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (c) => '\\' + c);
const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const dt = (date, time) => date.replace(/-/g, '') + 'T' + (time || '00:00').replace(':', '') + '00';
const addMin = (time, n) => { const [h, m] = time.split(':').map(Number); const t = Math.min(h * 60 + m + n, 1439); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };

async function ics(env) {
  const { results } = await env.DB.prepare("SELECT id, type, data FROM records WHERE deleted = 0 AND type IN ('task','bloco','habit','evento')").all();
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Rotinas//PT', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Rotinas', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H'];
  const ev = (id, title, lines, alarm) => {
    out.push('BEGIN:VEVENT', `UID:${id}@rotinas`, `DTSTAMP:${stamp}`, `SUMMARY:${icsEsc(title)}`, ...lines);
    if (alarm) out.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(title)}`, 'TRIGGER:-PT10M', 'END:VALARM');
    out.push('END:VEVENT');
  };
  for (const r of results) {
    let d;
    try { d = JSON.parse(r.data); } catch { continue; }
    if (r.type === 'task' && d.prazo && !d.done) {
      if (d.hora) ev(r.id, d.titulo, [`DTSTART:${dt(d.prazo, d.hora)}`, `DTEND:${dt(d.prazo, d.fim && d.fim > d.hora ? d.fim : addMin(d.hora, 30))}`], true);
      else ev(r.id, d.titulo, [`DTSTART;VALUE=DATE:${d.prazo.replace(/-/g, '')}`]);
    } else if (r.type === 'evento' && d.data) {
      if (d.hora) ev(r.id, d.titulo, [`DTSTART:${dt(d.data, d.hora)}`, `DTEND:${dt(d.data, addMin(d.hora, 60))}`], true);
      else ev(r.id, d.titulo, [`DTSTART;VALUE=DATE:${d.data.replace(/-/g, '')}`]);
    } else if (r.type === 'bloco' && d.inicio && d.fim && Array.isArray(d.days) && d.days.length) {
      // 2026-01-05 é uma segunda-feira; a regra semanal cuida do resto.
      const first = d.days.slice().sort()[0];
      const day = String(5 + first).padStart(2, '0');
      ev(r.id, d.nome, [`DTSTART:${dt('2026-01-' + day, d.inicio)}`, `DTEND:${dt('2026-01-' + day, d.fim)}`, `RRULE:FREQ=WEEKLY;BYDAY=${d.days.map((x) => BYDAY[x]).filter(Boolean).join(',')}`], true);
    } else if (r.type === 'habit' && d.hora) {
      const days = Array.isArray(d.days) && d.days.length && d.days.length < 7 ? `;BYDAY=${d.days.map((x) => BYDAY[x]).join(',')}` : '';
      ev(r.id, d.nome, [`DTSTART:${dt('2026-01-05', d.hora)}`, `DTEND:${dt('2026-01-05', addMin(d.hora, 15))}`, `RRULE:FREQ=DAILY${days}`], true);
    }
  }
  out.push('END:VCALENDAR');
  return new Response(out.join('\r\n') + '\r\n', { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-store' } });
}

// ---------- leitura da foto do caderno ----------
const OCR_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
const OCR_LIMIT = 40;
const CATS = 'espiritual, obmep, olimp, escola, ctc, corpo, pessoal';
const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

async function ocr(request, env) {
  if (!env.AI) return json({ error: 'A leitura por foto ainda não está ativada no servidor.' }, 501);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Pedido inválido.' }, 400); }
  const image = String(body.image || '');
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(image) || image.length > 3_000_000) return json({ error: 'Foto inválida ou grande demais.' }, 400);
  const hoje = /^\d{4}-\d{2}-\d{2}$/.test(body.hoje || '') ? body.hoje : new Date().toISOString().slice(0, 10);

  await env.DB.prepare('CREATE TABLE IF NOT EXISTS ocr_log (ts INTEGER)').run();
  const since = Date.now() - 24 * 3600 * 1000;
  await env.DB.prepare('DELETE FROM ocr_log WHERE ts < ?1').bind(since).run();
  const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM ocr_log').first())?.n ?? 0;
  if (n >= OCR_LIMIT) return json({ error: 'Limite de leituras por dia atingido. Cole o texto no lugar.' }, 429);
  await env.DB.prepare('INSERT INTO ocr_log (ts) VALUES (?1)').bind(Date.now()).run();

  const [y, m, d] = hoje.split('-').map(Number);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const prompt = `Esta é a foto de uma página de caderno escrita à mão, em português, com a rotina de um estudante. A foto pode estar girada.
Data de referência: ${hoje} (${wd}). Use-a quando a página não trouxer data completa, ou para converter nomes de dias da semana na próxima data correspondente.
Extraia cada atividade. Responda SOMENTE com JSON, sem texto fora dele, neste formato:
{"items":[{"data":"AAAA-MM-DD","inicio":"HH:MM","fim":"HH:MM","nome":"texto curto","cat":"..."}]}
Regras:
- "data": a data do cabeçalho da seção. Atividades planejadas para outros dias (ex.: "na terça: ...") entram com a data daquele dia.
- "inicio"/"fim": 24 horas ("8h30-9h" vira "08:30" e "09:00"). Se não houver horário, use "". Se houver só o início, deixe "fim" vazio.
- Seções como "Manhã (06h)" são só títulos: não crie itens para elas.
- "cat" deve ser uma de: ${CATS}.
- Copie o nome da atividade como está escrito, sem inventar nada. Ignore o que não conseguir ler.`;

  let res;
  try {
    res = await env.AI.run(OCR_MODEL, {
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: image } }] }],
    max_tokens: 2500,
    temperature: 0.1,
    });
  } catch (err) {
    console.error(err);
    return json({ error: 'A leitura por IA falhou. Tente de novo ou cole o texto.' }, 502);
  }
  let text = typeof res === 'string' ? res : res?.response ?? res?.result?.response ?? '';
  if (typeof text !== 'string') text = JSON.stringify(text);
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  let parsed;
  try { parsed = JSON.parse(text.slice(a, b + 1)); } catch { return json({ error: 'Não consegui entender a leitura. Tente uma foto mais nítida ou cole o texto.' }, 502); }
  const okTime = (t) => (/^\d{1,2}:\d{2}$/.test(t || '') ? t.padStart(5, '0') : '');
  const items = (Array.isArray(parsed.items) ? parsed.items : [])
    .slice(0, 80)
    .map((i) => ({
      prazo: /^\d{4}-\d{2}-\d{2}$/.test(i.data || '') ? i.data : hoje,
      hora: okTime(i.inicio),
      fim: okTime(i.fim),
      titulo: String(i.nome || '').slice(0, 120).trim(),
      cat: CATS.split(', ').includes(i.cat) ? i.cat : 'pessoal',
    }))
    .filter((i) => i.titulo);
  return json({ items });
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

  if (path === '/api/ics' && request.method === 'GET') {
    const t = url.searchParams.get('token') || '';
    const want = await icsToken(env);
    return safeEqual(ENC.encode(t), ENC.encode(want)) ? ics(env) : json({ error: 'Não autorizado.' }, 401);
  }

  if (!(await validToken(env, getCookie(request, COOKIE)))) return json({ error: 'Não autenticado.' }, 401);

  if (path === '/api/push/key' && request.method === 'GET') {
    try { return json({ key: (await vapidKeys(env)).publicKey }); }
    catch { return json({ error: 'Notificações em segundo plano ainda não estão configuradas.' }, 501); }
  }
  if (path === '/api/push/subscribe' && isPost) {
    let sub;
    try { sub = await request.json(); } catch { return json({ error: 'Inscrição inválida.' }, 400); }
    const endpoint = String(sub?.endpoint || '');
    const p256dh = String(sub?.keys?.p256dh || '');
    const auth = String(sub?.keys?.auth || '');
    if (!endpoint.startsWith('https://') || endpoint.length > 2000 || !p256dh || !auth) return json({ error: 'Dados da inscrição incompletos.' }, 400);
    await ensurePushTables(env);
    const now = Date.now();
    await env.DB.prepare('INSERT INTO push_subscriptions (endpoint, p256dh, auth, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT(endpoint) DO UPDATE SET p256dh = ?2, auth = ?3, updated_at = ?4').bind(endpoint, p256dh, auth, now).run();
    return json({ ok: true });
  }
  if (path === '/api/push/test' && isPost) {
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Pedido inválido.' }, 400); }
    const endpoint = String(body?.endpoint || '');
    if (!endpoint) return json({ error: 'Aparelho não identificado.' }, 400);
    await ensurePushTables(env);
    const sub = await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE endpoint = ?1').bind(endpoint).first();
    if (!sub) return json({ error: 'Este aparelho ainda não está inscrito.' }, 404);
    const keys = await vapidKeys(env);
    const response = await sendWebPush(env, sub, { title: 'Rotinas', body: 'As notificações estão funcionando neste aparelho.', url: '/#/ajustes' }, keys);
    if (!response.ok) {
      if (response.status === 404 || response.status === 410) await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1').bind(endpoint).run();
      return json({ error: 'O serviço de notificações recusou o envio.', status: response.status }, 502);
    }
    return json({ ok: true });
  }
  if (path === '/api/push/unsubscribe' && isPost) {
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Pedido inválido.' }, 400); }
    const endpoint = String(body?.endpoint || '');
    if (endpoint) {
      await ensurePushTables(env);
      await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1').bind(endpoint).run();
    }
    return json({ ok: true });
  }
  if (path === '/api/session' && request.method === 'GET') return json({ ok: true });
  if (path === '/api/sync' && isPost) return sync(request, env);
  if (path === '/api/ocr' && isPost) return ocr(request, env);
  if (path === '/api/ics-link' && request.method === 'GET') return json({ url: `${url.origin}/api/ics?token=${await icsToken(env)}` });
  return json({ error: 'Não encontrado.' }, 404);
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(sendDueReminders(env).catch((error) => console.error('Erro no agendador de notificações:', error)));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      // A raiz deve entregar o documento HTML explicitamente, nunca um asset binário.
      const assetRequest = url.pathname === '/' && (request.method === 'GET' || request.method === 'HEAD')
        ? new Request(new URL('/index.html', url), request)
        : request;
      const response = await env.ASSETS.fetch(assetRequest);
      const headers = new Headers(response.headers);
      // Alguns fallbacks de assets podem sinalizar download; o painel é sempre conteúdo inline.
      headers.delete('Content-Disposition');
      headers.set('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
      headers.set('Referrer-Policy', 'no-referrer');
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('X-Frame-Options', 'DENY');
      if (url.pathname === '/' || url.pathname === '/index.html') {
        headers.set('Content-Type', 'text/html; charset=utf-8');
        headers.set('Content-Disposition', 'inline; filename="index.html"');
        headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
      }
      else if (url.pathname.startsWith('/js/')) {
        headers.set('Content-Type', 'application/javascript; charset=utf-8');
        headers.set('Cache-Control', 'no-cache');
      }
      else if (url.pathname === '/styles.css') {
        headers.set('Content-Type', 'text/css; charset=utf-8');
        headers.set('Cache-Control', 'no-cache');
      }
      else if (url.pathname === '/manifest.webmanifest') {
        headers.set('Content-Type', 'application/manifest+json; charset=utf-8');
        headers.set('Cache-Control', 'no-cache');
      } else if (url.pathname === '/sw.js') {
        headers.set('Content-Type', 'application/javascript; charset=utf-8');
        headers.set('Cache-Control', 'no-cache');
      } else if (url.pathname === '/icon.svg') headers.set('Content-Type', 'image/svg+xml');
      else if (url.pathname.endsWith('.png')) headers.set('Content-Type', 'image/png');
      else if (url.pathname.startsWith('/fonts/')) headers.set('Content-Type', 'font/woff2');
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }
    try {
      return await handleApi(request, env, url);
    } catch (err) {
      console.error(err);
      return json({ error: 'Erro interno.' }, 500);
    }
  },
};
