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


function decodeXml(value) {
  return String(value || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)))
    .trim();
}

function xmlTag(source, tag) {
  const match = String(source || '').match(new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>', 'i'));
  return match ? decodeXml(match[1].replace(/<[^>]+>/g, '')) : '';
}

function channelIdFromPage(html) {
  const patterns = [
    /"externalId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,30})"/,
    /"channelId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,30})"/,
    /itemprop=["']channelId["']\s+content=["'](UC[a-zA-Z0-9_-]{20,30})["']/i,
    /feeds\/videos\.xml\?channel_id=(UC[a-zA-Z0-9_-]{20,30})/i,
  ];
  for (const pattern of patterns) {
    const match = String(html || '').match(pattern);
    if (match) return match[1];
  }
  return '';
}

async function youtubeChannelFeed(channel) {
  const rawUrl = String(channel?.url || '').trim();
  let parsed;
  try { parsed = new URL(rawUrl); } catch { throw new Error('Link inválido.'); }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  if (host !== 'youtube.com' || parsed.protocol !== 'https:') throw new Error('Use um link https://www.youtube.com/... .');
  const path = parsed.pathname.replace(/\/+$/, '');
  if (!(/^\/@[a-zA-Z0-9._-]{2,50}$/.test(path)
    || /^\/channel\/UC[a-zA-Z0-9_-]{20,30}$/.test(path)
    || /^\/(?:c|user)\/[a-zA-Z0-9._-]{2,100}$/.test(path))) {
    throw new Error('Esse endereço não parece ser a página de um canal do YouTube.');
  }

  let channelId = path.match(/^\/channel\/(UC[a-zA-Z0-9_-]{20,30})$/)?.[1] || '';
  if (!channelId) {
    const page = await fetch('https://www.youtube.com' + path, {
      headers: {
        accept: 'text/html,application/xhtml+xml',
        'user-agent': 'Mozilla/5.0 (compatible; Rotinas/1.0)',
      },
      redirect: 'follow',
    });
    if (!page.ok) throw new Error('O YouTube não permitiu consultar a página deste canal (HTTP ' + page.status + ').');
    channelId = channelIdFromPage(await page.text());
  }
  if (!channelId) throw new Error('Não consegui identificar o canal. Experimente copiar o link de compartilhamento do próprio canal.');

  const feedUrl = 'https://www.youtube.com/feeds/videos.xml?channel_id=' + encodeURIComponent(channelId);
  const response = await fetch(feedUrl, {
    headers: { accept: 'application/atom+xml,application/xml,text/xml', 'user-agent': 'Mozilla/5.0 (compatible; Rotinas/1.0)' },
  });
  if (!response.ok) throw new Error('O feed do YouTube respondeu com HTTP ' + response.status + '.');
  const xml = await response.text();
  const entries = [...xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi)].map((match) => match[1]);
  const feedName = xml.match(/<author(?:\s[^>]*)?>[\s\S]*?<name(?:\s[^>]*)?>([\s\S]*?)<\/name>[\s\S]*?<\/author>/i);
  const channelTitle = channel.title || (feedName ? decodeXml(feedName[1].replace(/<[^>]+>/g, '')) : 'Canal do YouTube');

  const videos = entries.map((entry) => {
    const videoId = xmlTag(entry, 'yt:videoId');
    const title = xmlTag(entry, 'title');
    const published = xmlTag(entry, 'published') || xmlTag(entry, 'updated');
    const thumb = entry.match(/<media:thumbnail\b[^>]*\burl=["']([^"']+)["']/i);
    if (!videoId || !title) return null;
    return {
      id: videoId,
      title,
      url: 'https://www.youtube.com/watch?v=' + encodeURIComponent(videoId),
      thumbnail: thumb ? decodeXml(thumb[1]) : 'https://i.ytimg.com/vi/' + encodeURIComponent(videoId) + '/hqdefault.jpg',
      published,
      channelTitle,
    };
  }).filter(Boolean);
  return videos;
}

async function youtubeVideos(request) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Pedido inválido.' }, 400); }
  const channels = Array.isArray(body?.channels) ? body.channels.slice(0, 12) : [];
  if (!channels.length) return json({ videos: [], errors: [], checkedAt: Date.now() });
  const results = await Promise.all(channels.map(async (channel) => {
    const name = String(channel?.title || channel?.url || 'Canal').slice(0, 100);
    try {
      const videos = await youtubeChannelFeed(channel);
      return { videos, error: null };
    } catch (error) {
      return { videos: [], error: { channel: name, message: String(error?.message || 'Falha ao consultar o canal.').slice(0, 180) } };
    }
  }));
  const videos = results.flatMap((item) => item.videos);
  const unique = [...new Map(videos.map((video) => [video.id, video])).values()]
    .sort((a, b) => Date.parse(b.published || 0) - Date.parse(a.published || 0))
    .slice(0, 36);
  return json({
    videos: unique,
    errors: results.map((item) => item.error).filter(Boolean),
    checkedAt: Date.now(),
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
  if (path === '/api/youtube' && isPost) return youtubeVideos(request);
  if (path === '/api/session' && request.method === 'GET') return json({ ok: true });
  if (path === '/api/sync' && isPost) return sync(request, env);
  if (path === '/api/ocr' && isPost) return ocr(request, env);
  if (path === '/api/ics-link' && request.method === 'GET') return json({ url: `${url.origin}/api/ics?token=${await icsToken(env)}` });
  return json({ error: 'Não encontrado.' }, 404);
}

// CSS and service worker are returned through the Worker so their updates are not
// held back by an older static-assets manifest or an installed PWA cache.
const INLINE_STYLES = "/* Rotinas.\n   Ideia visual: folha de respostas de prova. Hábitos e tarefas são bolinhas que se preenchem a lápis,\n   e as horas de estudo aparecem numa régua com a meta e o teto marcados. */\n\n@font-face {\n  font-family: \"Bricolage Grotesque\";\n  font-style: normal;\n  font-weight: 400 800;\n  font-display: swap;\n  src: url(/fonts/bricolage.woff2) format(\"woff2\");\n  }\n:root {\n  --paper: #f0f2ec;\n  --surface: #fafbf8;\n  --ink: #1a1f1c;\n  --ink-2: #505a54;\n  --line: #d9ded5;\n  --line-strong: #b9c0b5;\n  --danger: #b3261e;\n  --focus: #1f4fb4;\n\n  --c-espiritual: #6b3fa0;\n  --c-obmep: #1f4fb4;\n  --c-olimp: #0f7c86;\n  --c-escola: #9a6200;\n  --c-ctc: #a3237f;\n  --c-corpo: #2e7d32;\n  --c-pessoal: #be3455;\n\n  color-scheme: light dark;\n}\n@media (prefers-color-scheme: dark) {\n  :root {\n    --paper: #121513;\n    --surface: #1a1f1c;\n    --ink: #e8ede7;\n    --ink-2: #a2aca5;\n    --line: #2a332d;\n    --line-strong: #44504a;\n    --danger: #ff8a80;\n    --focus: #9db8ff;\n\n    --c-espiritual: #b497e6;\n    --c-obmep: #7fa2f5;\n    --c-olimp: #4fc3cc;\n    --c-escola: #e0a93a;\n    --c-ctc: #e27cc4;\n    --c-corpo: #6fcb75;\n    --c-pessoal: #f08aa2;\n  }\n}\n\n*,\n*::before,\n*::after {\n  box-sizing: border-box;\n}\n* {\n  margin: 0;\n}\nhtml {\n  -webkit-text-size-adjust: 100%;\n}\nbody {\n  font-family: \"Bricolage Grotesque\", system-ui, sans-serif;\n  font-size: 1rem;\n  line-height: 1.5;\n  color: var(--ink);\n  background: var(--paper);\n  -webkit-font-smoothing: antialiased;\n}\nh1 {\n  font-size: clamp(2rem, 4vw, 2.75rem);\n  font-weight: 800;\n  letter-spacing: -0.03em;\n  line-height: 1.05;\n}\nh2 {\n  font-size: 1.3rem;\n  font-weight: 700;\n  letter-spacing: -0.015em;\n  line-height: 1.2;\n  margin-bottom: 12px;\n}\nh3 {\n  font-size: 1.0625rem;\n  font-weight: 650;\n  line-height: 1.3;\n}\np {\n  max-width: 70ch;\n}\na {\n  color: inherit;\n}\nbutton,\ninput,\nselect,\ntextarea {\n  font: inherit;\n  color: inherit;\n}\n:focus-visible {\n  outline: 2px solid var(--focus);\n  outline-offset: 2px;\n}\n#main:focus {\n  outline: none;\n}\n.muted {\n  color: var(--ink-2);\n}\n.small-text {\n  font-size: 0.875rem;\n}\n.grow {\n  flex: 1;\n  min-width: 0;\n}\n.pre {\n  white-space: pre-wrap;\n}\n.late {\n  color: var(--danger);\n  font-size: 0.875rem;\n  font-weight: 600;\n}\n.lead {\n  font-size: 1.125rem;\n  font-weight: 500;\n  margin-bottom: 8px;\n}\n\n/* ---------- estrutura ---------- */\n.shell {\n  display: grid;\n  grid-template-columns: 240px minmax(0, 1fr);\n  min-height: 100dvh;\n}\n.side {\n  position: sticky;\n  top: 0;\n  height: 100dvh;\n  padding: 28px 18px 24px;\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n  border-right: 1px solid var(--line);\n}\n.brand {\n  font-weight: 800;\n  font-size: 1.3rem;\n  letter-spacing: -0.03em;\n  line-height: 1.1;\n  margin: 0 12px 26px;\n}\n.side a {\n  padding: 9px 12px;\n  border-radius: 10px;\n  color: var(--ink-2);\n  text-decoration: none;\n  font-weight: 550;\n  transition: background 0.15s, color 0.15s;\n}\n.side a:hover {\n  background: color-mix(in srgb, var(--ink) 7%, transparent);\n  color: var(--ink);\n}\n.side a[aria-current=\"page\"] {\n  background: var(--ink);\n  color: var(--paper);\n}\n.sync {\n  margin: auto 12px 0;\n  font-size: 0.8125rem;\n  color: var(--ink-2);\n  max-width: 24ch;\n}\n.sync:empty {\n  display: none;\n}\n.sync::before {\n  content: \"\";\n  display: inline-block;\n  width: 8px;\n  height: 8px;\n  border-radius: 50%;\n  margin-right: 8px;\n  background: var(--c-corpo);\n}\n.sync[data-state=\"offline\"]::before {\n  background: var(--c-escola);\n}\n.sync[data-state=\"syncing\"]::before {\n  background: var(--c-obmep);\n}\n.sync[data-state=\"error\"]::before {\n  background: var(--danger);\n}\nmain {\n  padding: 36px clamp(20px, 4vw, 56px) 80px;\n  max-width: 1160px;\n  width: 100%;\n}\n.bottom {\n  display: none;\n}\n.page-head {\n  margin-bottom: 26px;\n}\n.page-head h1 + p {\n  margin-top: 6px;\n}\n.row-head {\n  display: flex;\n  justify-content: space-between;\n  align-items: flex-end;\n  gap: 14px 20px;\n  flex-wrap: wrap;\n}\n.head-actions {\n  display: flex;\n  gap: 8px;\n  align-items: center;\n  flex-wrap: wrap;\n}\n.block {\n  margin-bottom: 32px;\n}\n.block-head {\n  display: flex;\n  justify-content: space-between;\n  align-items: center;\n  gap: 12px;\n  flex-wrap: wrap;\n  margin-bottom: 12px;\n}\n.block-head h2 {\n  margin-bottom: 0;\n}\n.block h3 {\n  margin: 18px 0 8px;\n}\n.cols {\n  display: grid;\n  grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);\n  gap: 8px 44px;\n  align-items: start;\n}\n.cols.even {\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n}\n\n/* ---------- botões e campos ---------- */\n.btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 8px;\n  min-height: 40px;\n  padding: 8px 16px;\n  font-weight: 600;\n  border: 1.5px solid var(--line-strong);\n  border-radius: 10px;\n  background: transparent;\n  cursor: pointer;\n  text-decoration: none;\n  transition: background 0.15s, transform 0.08s;\n}\n.btn:hover {\n  background: color-mix(in srgb, var(--ink) 7%, transparent);\n}\n.btn:active {\n  transform: translateY(1px);\n}\n.btn:disabled {\n  opacity: 0.55;\n  cursor: wait;\n}\n.btn.primary,\n.btn.on {\n  background: var(--ink);\n  color: var(--paper);\n  border-color: var(--ink);\n}\n.btn.primary:hover,\n.btn.on:hover {\n  background: color-mix(in srgb, var(--ink) 85%, var(--paper));\n}\n.btn.big {\n  min-height: 52px;\n  padding: 0 28px;\n  font-size: 1.0625rem;\n}\n.btn.small {\n  min-height: 34px;\n  padding: 4px 12px;\n  font-size: 0.875rem;\n}\n.btn.ghost {\n  border-color: transparent;\n  color: var(--ink-2);\n}\n.btn.danger {\n  color: var(--danger);\n  border-color: currentColor;\n}\ninput,\nselect,\ntextarea {\n  width: 100%;\n  min-height: 42px;\n  padding: 9px 12px;\n  background: var(--surface);\n  border: 1.5px solid var(--line-strong);\n  border-radius: 10px;\n}\ntextarea {\n  resize: vertical;\n  line-height: 1.45;\n}\ninput[type=\"checkbox\"] {\n  width: 20px;\n  min-height: 20px;\n  height: 20px;\n}\n.field {\n  display: grid;\n  gap: 6px;\n  margin-bottom: 14px;\n}\n.field-label {\n  font-weight: 600;\n  font-size: 0.9rem;\n}\n.hint {\n  font-size: 0.8125rem;\n  color: var(--ink-2);\n}\n.inline-fields {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));\n  gap: 0 14px;\n  margin-bottom: 4px;\n}\n.filters {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 8px;\n  margin-bottom: 28px;\n}\n\n/* janela de formulário */\ndialog.sheet {\n  margin: auto;\n  border: 0;\n  border-radius: 18px;\n  padding: 24px;\n  width: min(520px, calc(100vw - 24px));\n  max-height: calc(100dvh - 24px);\n  overflow: auto;\n  background: var(--surface);\n  color: var(--ink);\n  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.3);\n  animation: sheet-in 0.2s cubic-bezier(0.2, 0.8, 0.2, 1);\n}\ndialog.sheet::backdrop {\n  background: rgba(10, 14, 12, 0.5);\n  animation: fade-in 0.2s ease-out;\n}\ndialog.sheet h2 {\n  margin-bottom: 18px;\n}\n.actions {\n  display: flex;\n  gap: 10px;\n  align-items: center;\n  margin-top: 8px;\n}\n.days {\n  display: flex;\n  gap: 6px;\n  flex-wrap: wrap;\n}\n.day-pick {\n  position: relative;\n}\n.day-pick input {\n  position: absolute;\n  opacity: 0;\n  width: 1px;\n  height: 1px;\n  min-height: 0;\n}\n.day-pick span {\n  display: block;\n  padding: 7px 12px;\n  border: 1.5px solid var(--line-strong);\n  border-radius: 999px;\n  font-weight: 600;\n  font-size: 0.875rem;\n  cursor: pointer;\n  transition: background 0.15s, color 0.15s;\n}\n.day-pick input:checked + span {\n  background: var(--ink);\n  color: var(--paper);\n  border-color: var(--ink);\n}\n.day-pick input:focus-visible + span {\n  outline: 2px solid var(--focus);\n  outline-offset: 2px;\n}\n.field-check {\n  grid-template-columns: auto 1fr;\n  align-items: center;\n}\n\n/* ---------- Hoje: régua de horas efetivas ---------- */\n.hero {\n  background: var(--surface);\n  border: 1px solid var(--line);\n  border-radius: 22px;\n  padding: clamp(20px, 3.5vw, 36px);\n  margin-bottom: 30px;\n  transition: border-color 0.3s;\n}\n.hero-title {\n  font-size: 1rem;\n  font-weight: 600;\n  color: var(--ink-2);\n  margin-bottom: 0;\n}\n.big-number {\n  font-size: clamp(4rem, 13vw, 8.5rem);\n  font-weight: 800;\n  letter-spacing: -0.055em;\n  line-height: 0.95;\n  font-variant-numeric: tabular-nums;\n  margin: 8px 0 22px;\n}\n.ruler-wrap {\n  position: relative;\n  padding-top: 22px;\n}\n.ruler-labels {\n  position: absolute;\n  inset: 0 0 auto 0;\n  height: 20px;\n}\n.at {\n  position: absolute;\n  left: var(--at);\n  top: 0;\n  font-size: 0.75rem;\n  font-weight: 600;\n  color: var(--ink-2);\n  white-space: nowrap;\n}\n.at:first-child {\n  transform: translateX(-100%);\n  padding-right: 7px;\n}\n.at:last-child {\n  padding-left: 7px;\n  color: var(--danger);\n}\n.ruler {\n  position: relative;\n  height: 20px;\n  border-radius: 10px;\n  overflow: hidden;\n  background-color: var(--paper);\n  background-image: repeating-linear-gradient(\n    to right,\n    transparent 0,\n    transparent calc(100% / var(--n) - 1px),\n    var(--line-strong) calc(100% / var(--n) - 1px),\n    var(--line-strong) calc(100% / var(--n))\n  );\n  border: 1px solid var(--line-strong);\n}\n.ruler-fill {\n  position: absolute;\n  inset: 0 auto 0 0;\n  width: var(--w, 0%);\n  background: var(--c-obmep);\n  opacity: 0.92;\n  transition: width 0.6s cubic-bezier(0.2, 0.8, 0.2, 1), background-color 0.3s;\n}\n.hero[data-state=\"done\"] .ruler-fill {\n  background: var(--c-corpo);\n}\n.hero[data-state=\"over\"] .ruler-fill {\n  background: var(--danger);\n}\n.hero[data-state=\"over\"] {\n  border-color: var(--danger);\n}\n.ruler-mark {\n  position: absolute;\n  top: 0;\n  bottom: 0;\n  left: var(--at);\n  width: 3px;\n  background: var(--ink);\n  transform: translateX(-1.5px);\n}\n.ruler-mark.teto {\n  background: var(--danger);\n}\n.hero-note {\n  margin: 16px 0 24px;\n  font-size: 1.0625rem;\n  font-weight: 500;\n}\n.hero[data-state=\"over\"] .hero-note {\n  color: var(--danger);\n}\n.timer-row {\n  display: flex;\n  gap: 12px;\n  align-items: center;\n  flex-wrap: wrap;\n}\n.timer-row select {\n  width: auto;\n  min-width: 190px;\n  min-height: 52px;\n}\n.timer-row input[type=\"text\"] {\n  flex: 1;\n  min-width: 200px;\n  min-height: 52px;\n}\n.timer-row.running {\n  justify-content: space-between;\n}\n.clock {\n  font-size: clamp(1.9rem, 5vw, 2.75rem);\n  font-weight: 700;\n  letter-spacing: -0.02em;\n  font-variant-numeric: tabular-nums;\n  line-height: 1.1;\n}\n\n/* ---------- listas ---------- */\n.rows {\n  list-style: none;\n  padding: 0;\n  margin: 0 0 14px;\n  border-top: 1px solid var(--line);\n}\n.row {\n  display: flex;\n  align-items: center;\n  gap: 12px;\n  min-height: 52px;\n  padding: 8px 2px;\n  border-bottom: 1px solid var(--line);\n}\n.rows.tight .row {\n  min-height: 44px;\n  padding: 4px 2px;\n}\n.row.is-done .grow {\n  color: var(--ink-2);\n  text-decoration: line-through;\n  text-decoration-thickness: 1px;\n}\n.time {\n  font-size: 0.875rem;\n  color: var(--ink-2);\n  white-space: nowrap;\n  font-variant-numeric: tabular-nums;\n}\n.chip {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  font-size: 0.8125rem;\n  font-weight: 600;\n  white-space: nowrap;\n}\n.chip::before {\n  content: \"\";\n  width: 9px;\n  height: 9px;\n  border-radius: 50%;\n  background: var(--tint);\n}\n.chips {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 8px 22px;\n  margin-top: 10px;\n}\n.empty {\n  display: grid;\n  gap: 12px;\n  justify-items: start;\n  padding: 18px 0;\n  color: var(--ink-2);\n  max-width: 62ch;\n}\n.warn {\n  padding: 12px 16px;\n  margin-bottom: 22px;\n  font-weight: 500;\n  border-left: 4px solid var(--danger);\n  border-radius: 4px 10px 10px 4px;\n  background: color-mix(in srgb, var(--danger) 10%, transparent);\n}\n.rules {\n  margin-top: 8px;\n  padding-top: 14px;\n  border-top: 1px solid var(--line);\n}\n.rules summary {\n  cursor: pointer;\n  font-weight: 700;\n}\n.rules ol {\n  padding-left: 1.4em;\n  margin-top: 12px;\n  display: grid;\n  gap: 8px;\n  max-width: 70ch;\n}\n\n/* ---------- bolinha de gabarito ---------- */\n.bubble {\n  position: relative;\n  flex: none;\n  display: grid;\n  place-items: center;\n  width: 30px;\n  height: 30px;\n  padding: 0;\n  border: 2px solid var(--tint);\n  border-radius: 50%;\n  background: transparent;\n  cursor: pointer;\n  transition: background 0.15s;\n}\n.bubble::before {\n  content: \"\";\n  position: absolute;\n  inset: -8px;\n}\n.bubble:hover:not(:disabled) {\n  background: color-mix(in srgb, var(--tint) 16%, transparent);\n}\n.bubble:disabled {\n  opacity: 0.3;\n  cursor: not-allowed;\n}\n.bubble:focus-visible {\n  outline-offset: 3px;\n}\n.bubble-fill {\n  width: 18px;\n  height: 18px;\n  border-radius: 50%;\n  background: var(--tint);\n  clip-path: inset(100% 0 0 0);\n}\n.bubble[aria-checked=\"true\"] .bubble-fill {\n  clip-path: inset(0);\n}\n.bubble.fresh[aria-checked=\"true\"] .bubble-fill {\n  animation: pencil 0.34s cubic-bezier(0.3, 0.7, 0.2, 1);\n}\n\n/* ---------- barras ---------- */\n.bar {\n  flex: 1;\n  min-width: 60px;\n  height: 10px;\n  border-radius: 5px;\n  background: var(--line);\n  overflow: hidden;\n}\n.bar-fill {\n  height: 100%;\n  width: var(--w);\n  background: var(--tint);\n  border-radius: 5px;\n}\n.entering .bar-fill,\n.entering .ruler-fill {\n  animation: grow-w 0.8s cubic-bezier(0.2, 0.8, 0.2, 1);\n}\n.entering .col-fill {\n  animation: grow-h 0.8s cubic-bezier(0.2, 0.8, 0.2, 1);\n}\n\n/* ---------- Metas ---------- */\n.cat-block {\n  margin-bottom: 38px;\n  padding-left: 18px;\n  border-left: 4px solid var(--tint);\n}\n.cat-block.neutral {\n  --tint: var(--line-strong);\n}\n.goal-list {\n  display: grid;\n  grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));\n  gap: 30px 44px;\n}\n.goal-head {\n  display: flex;\n  justify-content: space-between;\n  align-items: flex-start;\n  gap: 8px;\n}\n.goal-progress {\n  display: flex;\n  align-items: center;\n  gap: 12px;\n  margin: 10px 0 8px;\n}\n.pct {\n  min-width: 5.5rem;\n  text-align: right;\n  font-size: 0.875rem;\n  font-weight: 700;\n  font-variant-numeric: tabular-nums;\n}\n.goal .btn.small {\n  margin-top: 4px;\n}\n\n/* ---------- Hábitos ---------- */\n.sheet-wrap {\n  overflow-x: auto;\n  padding-bottom: 8px;\n}\n.sheet-grid {\n  display: grid;\n  grid-template-columns: minmax(200px, 1fr) repeat(7, 46px) 52px;\n  align-items: center;\n  min-width: 600px;\n  border-bottom: 1px solid var(--line);\n}\n.sheet-grid.head {\n  border-bottom: 2px solid var(--ink);\n}\n.dayhead {\n  display: grid;\n  justify-items: center;\n  padding: 6px 0;\n  font-size: 0.8125rem;\n}\n.dayhead small {\n  color: var(--ink-2);\n}\n.dayhead.today b {\n  padding: 0 8px;\n  border-radius: 999px;\n  background: var(--ink);\n  color: var(--paper);\n}\n.habit-name {\n  display: flex;\n  flex-direction: column;\n  align-items: flex-start;\n  padding: 11px 8px 11px 14px;\n  text-align: left;\n  font-weight: 550;\n  background: none;\n  border: 0;\n  border-left: 4px solid var(--tint);\n  cursor: pointer;\n}\n.habit-name small {\n  color: var(--ink-2);\n  font-weight: 400;\n}\n.cell {\n  display: grid;\n  place-items: center;\n  min-height: 54px;\n}\n.cell.off {\n  color: var(--line-strong);\n}\n.streak {\n  font-weight: 700;\n  font-variant-numeric: tabular-nums;\n}\n.note {\n  margin-top: 14px;\n  font-size: 0.875rem;\n}\n\n/* ---------- Estudo ---------- */\n.columns {\n  display: grid;\n  grid-template-columns: repeat(7, minmax(0, 1fr));\n  gap: 10px;\n  height: 230px;\n  margin: 18px 0 14px;\n}\n.col {\n  display: grid;\n  grid-template-rows: 1fr auto auto;\n  justify-items: center;\n  gap: 2px;\n  min-height: 0;\n}\n.col small {\n  color: var(--ink-2);\n  font-variant-numeric: tabular-nums;\n}\n.col.today b {\n  padding: 0 8px;\n  border-radius: 999px;\n  background: var(--ink);\n  color: var(--paper);\n}\n.col-bar {\n  position: relative;\n  width: 100%;\n  max-width: 64px;\n  display: flex;\n  align-items: flex-end;\n  background: var(--line);\n  border-radius: 10px 10px 4px 4px;\n  margin-bottom: 8px;\n}\n.col-bar::after {\n  content: \"\";\n  position: absolute;\n  left: -6px;\n  right: -6px;\n  bottom: var(--meta);\n  border-top: 2px dashed var(--ink);\n}\n.col-fill {\n  width: 100%;\n  height: var(--h);\n  background: var(--c-obmep);\n  border-radius: 10px 10px 4px 4px;\n  transition: height 0.5s cubic-bezier(0.2, 0.8, 0.2, 1);\n}\n.col-fill.done {\n  background: var(--c-corpo);\n}\n.col-fill.over {\n  background: var(--danger);\n}\n.chip-line {\n  font-size: 0.9rem;\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  font-variant-numeric: tabular-nums;\n}\n.rank {\n  list-style: none;\n  padding: 0;\n  display: grid;\n  gap: 10px;\n}\n.rank li {\n  display: grid;\n  grid-template-columns: minmax(110px, 38%) 1fr 44px;\n  gap: 12px;\n  align-items: center;\n}\n.rank strong {\n  text-align: right;\n  font-variant-numeric: tabular-nums;\n}\n\n/* ---------- Olimpíadas ---------- */\n.olimp-list {\n  list-style: none;\n  padding: 0;\n  margin: 0;\n  border-top: 1px solid var(--line);\n}\n.olimp {\n  display: flex;\n  align-items: flex-start;\n  gap: 16px;\n  padding: 16px 2px;\n  border-bottom: 1px solid var(--line);\n}\n.olimp.is-done h3 {\n  color: var(--ink-2);\n  text-decoration: line-through;\n  text-decoration-thickness: 1px;\n}\n.ordem {\n  flex: none;\n  width: 2.2ch;\n  font-size: 1.5rem;\n  font-weight: 800;\n  line-height: 1.1;\n  color: var(--ink-2);\n  font-variant-numeric: tabular-nums;\n}\n.olimp-dates {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 2px 22px;\n  margin-top: 4px;\n  font-size: 0.9rem;\n}\n.state-select {\n  width: auto;\n  min-width: 180px;\n}\n\n/* ---------- Semana ---------- */\n.week-grid {\n  display: grid;\n  grid-template-columns: repeat(7, minmax(0, 1fr));\n  gap: 12px;\n  margin-bottom: 30px;\n}\n.daycol h3 {\n  margin: 0 0 4px;\n  padding-bottom: 8px;\n  border-bottom: 2px solid var(--ink);\n  text-transform: capitalize;\n}\n.daycol.today h3 {\n  border-bottom-color: var(--c-obmep);\n}\n.long {\n  display: none;\n}\n.block-card {\n  display: grid;\n  gap: 2px;\n  width: 100%;\n  margin-top: 8px;\n  padding: 8px 10px;\n  text-align: left;\n  font-size: 0.875rem;\n  line-height: 1.3;\n  cursor: pointer;\n  background: color-mix(in srgb, var(--tint) 13%, var(--surface));\n  border: 0;\n  border-left: 4px solid var(--tint);\n  border-radius: 4px 10px 10px 4px;\n}\n.block-card b {\n  font-variant-numeric: tabular-nums;\n}\n.block-card.clash {\n  outline: 2px solid var(--danger);\n}\n.daycol > .muted {\n  margin-top: 8px;\n}\n\n/* ---------- Calendário ---------- */\n.month {\n  min-width: 11ch;\n  text-align: center;\n}\n.calendar {\n  display: grid;\n  grid-template-columns: repeat(7, minmax(0, 1fr));\n  border-top: 1px solid var(--line);\n  border-left: 1px solid var(--line);\n}\n.cal-head {\n  padding: 8px;\n  font-size: 0.8125rem;\n  font-weight: 600;\n  color: var(--ink-2);\n  border-right: 1px solid var(--line);\n  border-bottom: 1px solid var(--line);\n}\n.day {\n  display: flex;\n  flex-direction: column;\n  gap: 3px;\n  min-width: 0;\n  min-height: 106px;\n  padding: 6px;\n  border-right: 1px solid var(--line);\n  border-bottom: 1px solid var(--line);\n}\n.day.dim {\n  background: color-mix(in srgb, var(--line) 30%, transparent);\n  color: var(--ink-2);\n}\n.day-num {\n  align-self: flex-start;\n  width: 28px;\n  height: 28px;\n  font-size: 0.8125rem;\n  font-weight: 600;\n  background: none;\n  border: 0;\n  border-radius: 50%;\n  cursor: pointer;\n}\n.day-num:hover {\n  background: color-mix(in srgb, var(--ink) 10%, transparent);\n}\n.day.today .day-num {\n  background: var(--ink);\n  color: var(--paper);\n}\n.tag {\n  display: block;\n  width: 100%;\n  padding: 2px 5px;\n  font-size: 0.72rem;\n  line-height: 1.25;\n  text-align: left;\n  color: var(--ink);\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  background: color-mix(in srgb, var(--tint) 15%, var(--surface));\n  border: 0;\n  border-left: 3px solid var(--tint);\n  border-radius: 3px 5px 5px 3px;\n}\nbutton.tag {\n  cursor: pointer;\n}\n.tag.strong {\n  font-weight: 700;\n}\n\n/* ---------- Revisão ---------- */\n.stats {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));\n  gap: 22px 28px;\n  margin-bottom: 34px;\n}\n.stat {\n  display: grid;\n  gap: 2px;\n  padding-left: 14px;\n  border-left: 3px solid var(--line-strong);\n}\n.stat strong {\n  font-size: 2rem;\n  font-weight: 800;\n  letter-spacing: -0.03em;\n  line-height: 1.1;\n  font-variant-numeric: tabular-nums;\n}\n\n/* ---------- Ajustes ---------- */\n.integ {\n  list-style: none;\n  padding: 0;\n  display: grid;\n  gap: 16px;\n}\n.integ-head {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n  flex-wrap: wrap;\n}\n.badge {\n  padding: 1px 10px;\n  font-size: 0.75rem;\n  font-weight: 700;\n  color: var(--ink-2);\n  border: 1.5px solid var(--line-strong);\n  border-radius: 999px;\n}\n.badge.ok {\n  color: var(--c-corpo);\n  border-color: var(--c-corpo);\n}\n#main section.block form,\nform.block {\n  max-width: 720px;\n}\n\n/* ---------- entrada e avisos ---------- */\n.gate {\n  display: grid;\n  align-content: center;\n  justify-items: start;\n  gap: 14px;\n  min-height: 100dvh;\n  max-width: 440px;\n  margin: 0 auto;\n  padding: 24px;\n}\n.gate h1 {\n  font-size: clamp(2.5rem, 9vw, 3.5rem);\n}\n.gate form {\n  display: grid;\n  gap: 12px;\n  width: 100%;\n  margin-top: 8px;\n}\n.gate input {\n  min-height: 52px;\n}\n.error {\n  min-height: 1.5em;\n  color: var(--danger);\n  font-weight: 600;\n}\n.boot {\n  padding: 40px;\n  color: var(--ink-2);\n}\n.toast {\n  position: fixed;\n  left: 50%;\n  bottom: calc(28px + env(safe-area-inset-bottom));\n  transform: translateX(-50%);\n  z-index: 60;\n  padding: 11px 18px;\n  font-weight: 600;\n  color: var(--paper);\n  background: var(--ink);\n  border-radius: 12px;\n  animation: toast-in 0.25s cubic-bezier(0.2, 0.8, 0.2, 1);\n}\n\n/* ---------- animações (respondem a uma ação) ---------- */\n@keyframes pencil {\n  from {\n    clip-path: inset(100% 0 0 0);\n    transform: rotate(-14deg) scale(0.7);\n  }\n  to {\n    clip-path: inset(0);\n    transform: none;\n  }\n}\n@keyframes grow-w {\n  from {\n    width: 0;\n  }\n}\n@keyframes grow-h {\n  from {\n    height: 0;\n  }\n}\n@keyframes sheet-in {\n  from {\n    opacity: 0;\n    transform: translateY(12px) scale(0.98);\n  }\n}\n@keyframes fade-in {\n  from {\n    opacity: 0;\n  }\n}\n@keyframes toast-in {\n  from {\n    opacity: 0;\n    transform: translate(-50%, 10px);\n  }\n}\n@media (prefers-reduced-motion: reduce) {\n  *,\n  *::before,\n  *::after {\n    animation-duration: 0.01ms !important;\n    animation-iteration-count: 1 !important;\n    transition-duration: 0.01ms !important;\n  }\n}\n\n/* ---------- celular ---------- */\n@media (max-width: 820px) {\n  .shell {\n    grid-template-columns: minmax(0, 1fr);\n  }\n  .side {\n    display: none;\n  }\n  main {\n    padding: 24px 18px 120px;\n  }\n  .bottom {\n    position: fixed;\n    inset: auto 0 0 0;\n    z-index: 30;\n    display: grid;\n    grid-template-columns: repeat(5, 1fr);\n    gap: 4px;\n    padding: 6px 8px calc(6px + env(safe-area-inset-bottom));\n    background: var(--surface);\n    border-top: 1px solid var(--line);\n  }\n  .bottom a,\n  .bottom summary {\n    display: grid;\n    place-items: center;\n    min-height: 48px;\n    font-size: 0.8125rem;\n    font-weight: 600;\n    color: var(--ink-2);\n    text-decoration: none;\n    list-style: none;\n    border-radius: 10px;\n    cursor: pointer;\n  }\n  .bottom summary::-webkit-details-marker {\n    display: none;\n  }\n  .bottom a[aria-current=\"page\"] {\n    background: var(--ink);\n    color: var(--paper);\n  }\n  .more {\n    position: relative;\n  }\n  .more-menu {\n    position: absolute;\n    right: 0;\n    bottom: 58px;\n    display: grid;\n    min-width: 210px;\n    padding: 8px;\n    background: var(--surface);\n    border: 1px solid var(--line);\n    border-radius: 14px;\n    box-shadow: 0 12px 36px rgba(0, 0, 0, 0.25);\n  }\n  .more-menu a {\n    justify-items: start;\n    min-height: 46px;\n    padding: 0 12px;\n    font-size: 1rem;\n  }\n  .more-menu .sync {\n    margin: 6px 12px 4px;\n    max-width: none;\n  }\n  .toast {\n    bottom: calc(86px + env(safe-area-inset-bottom));\n  }\n  .cols,\n  .cols.even {\n    grid-template-columns: minmax(0, 1fr);\n  }\n  .week-grid {\n    grid-template-columns: minmax(0, 1fr);\n  }\n  .long {\n    display: inline;\n  }\n  .short {\n    display: none;\n  }\n  .day {\n    min-height: 74px;\n    padding: 3px;\n  }\n  .tag {\n    font-size: 0.65rem;\n    padding: 1px 3px;\n  }\n  .rank li {\n    grid-template-columns: minmax(90px, 36%) 1fr 36px;\n  }\n  .olimp {\n    flex-wrap: wrap;\n  }\n  .state-select {\n    margin-left: calc(2.2ch + 16px);\n  }\n  .timer-row.running {\n    align-items: stretch;\n  }\n  .row.session {\n    flex-wrap: wrap;\n    row-gap: 2px;\n  }\n  .row.session .grow {\n    order: 5;\n    flex-basis: 100%;\n  }\n  .sheet-grid {\n    grid-template-columns: repeat(7, minmax(0, 1fr)) 40px;\n    min-width: 0;\n  }\n  .sheet-grid.head > span:first-child {\n    display: none;\n  }\n  .habit-name {\n    grid-column: 1 / -1;\n    padding: 12px 8px 4px 12px;\n  }\n  .cell {\n    min-height: 46px;\n  }\n}\n\n.linklike{background:none;border:0;padding:0;font:inherit;color:inherit;text-align:left;cursor:pointer}\n.linklike:hover{text-decoration:underline}\n.photo-preview{max-width:100%;max-height:50vh;border:1px solid var(--line,#ccc);border-radius:6px}\n.review-row{display:grid;grid-template-columns:auto 1fr;gap:.4rem .6rem;align-items:center;padding:.6rem 0;border-bottom:1px solid var(--line,#ddd)}\n.review-row .fields{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.4rem}\n.review-row .fields input[type=text]{grid-column:1/3}\n@media(max-width:600px){.review-row .fields{grid-template-columns:repeat(2,minmax(0,1fr))}.review-row .fields input[type=text]{grid-column:1/-1}}\n\n\n/* ---------- Visão geral: centro de comando ---------- */\n.overview-hero{padding:clamp(24px,4vw,42px);margin-bottom:22px;border-radius:22px;background:var(--surface);border:1px solid var(--line)}\n.overview-kicker{font-size:.72rem;font-weight:800;letter-spacing:.12em;color:var(--ink-2);margin:0 0 8px;text-transform:uppercase}\n.overview-greeting{font-size:1.05rem;font-weight:650;margin:0 0 8px}\n.overview-hero h1{max-width:760px;font-size:clamp(2rem,5vw,3.4rem);line-height:1.04;letter-spacing:-.045em;margin:0 0 12px}\n.overview-actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:22px}\n.overview-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;margin-bottom:18px;align-items:start}\n.overview-grid-secondary{grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr)}\n.overview-panel{min-width:0;padding:22px;background:var(--surface);border:1px solid var(--line);border-radius:18px;margin-bottom:18px}\n.overview-panel h2{font-size:1.12rem;margin:0 0 12px}\n.overview-panel .block-head{align-items:center}\n.overview-panel .block-head h2{margin:0}\n.overview-progress-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:12px 0 8px}\n.overview-progress-head strong{font-variant-numeric:tabular-nums}\n.overview-rows{margin-top:10px}\n.overview-rows .row{padding-top:10px;padding-bottom:10px}\n.overview-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:16px 0}\n.overview-metric{display:grid;gap:5px;min-width:0;padding:12px;border:1px solid var(--line);border-radius:12px}\n.overview-metric strong{font-size:1.55rem;line-height:1.1;letter-spacing:-.04em}\n.overview-metric small{font-size:.75rem}\n.overview-study-number{display:block;font-size:3.5rem;line-height:1.1;letter-spacing:-.06em;font-variant-numeric:tabular-nums;margin:12px 0}\n.overview-shortcuts{display:flex;gap:12px;flex-wrap:wrap;margin-top:18px}\n.overview-shortcuts a,.text-link{font-size:.88rem;font-weight:650;color:var(--ink);text-decoration:none}\n.overview-shortcuts a:hover,.text-link:hover{text-decoration:underline}\n.overview-alert{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px 18px;margin:0 0 18px;border:1px solid color-mix(in srgb,var(--danger) 45%,var(--line));border-left:4px solid var(--danger);border-radius:14px;background:color-mix(in srgb,var(--danger) 5%,var(--surface))}\n.overview-alert p{margin:4px 0 0}\n.overview-footnote{text-align:center;color:var(--ink-2);font-size:.85rem;padding:10px 0 0}\n@media(max-width:820px){.overview-grid,.overview-grid-secondary{grid-template-columns:minmax(0,1fr);gap:0}.overview-panel{padding:18px}.overview-hero{padding:24px 20px}.overview-hero h1{font-size:2.2rem}.overview-metrics{gap:7px}.overview-metric{padding:9px}.overview-metric strong{font-size:1.3rem}.overview-alert{align-items:flex-start;flex-direction:column}}\n\n/* Navegação de datas: abrir a folha diária a partir do calendário */\n.day{position:relative}\n.day-add{position:absolute;top:4px;right:5px;width:22px;height:22px;border:1px solid var(--line);border-radius:50%;background:var(--surface);color:var(--ink-2);font-size:15px;line-height:1;cursor:pointer;opacity:.75}\n.day-add:hover{opacity:1;border-color:var(--ink)}\n.day-num{cursor:pointer}\n.day-num:hover{text-decoration:underline}\n\n.daycol h3{display:flex;align-items:center;gap:8px;flex-wrap:wrap}\n.day-date{font-size:.78rem;font-weight:500;color:var(--ink-2)}\n.day-open{margin-left:auto;font-size:.75rem;font-weight:650;color:var(--ink-2);text-decoration:none}\n.day-open:hover{color:var(--ink);text-decoration:underline}\n\n\n/* ---------- Ajustes de usabilidade do Rotinas ---------- */\n.side { overflow-y: auto; }\n.brand { margin-bottom: 8px; }\n.tutorial-shortcut { margin: 0 0 18px; font-size: .88rem; }\n.settings-layout { display: grid; gap: 14px; max-width: 820px; }\n.settings-panel { min-width: 0; padding: 20px; border: 1px solid var(--line); border-radius: 16px; background: var(--surface); }\n.settings-panel h2 { margin-bottom: 8px; }\n.settings-panel > p { margin: 0 0 10px; }\n.settings-panel .field { margin-top: 14px; }\n.settings-panel .head-actions { margin-top: 12px; }\n.goal-actions, .goal-order, .olimp-actions, .habit-actions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }\n.goal-actions { justify-content: flex-end; }\n.goal-order .btn, .habit-actions .btn, .olimp-actions .btn { min-width: 34px; padding-inline: 8px; }\n.danger-text { color: var(--danger) !important; }\n.habit-head-label { padding-left: 14px; font-size: .85rem; font-weight: 700; }\n.habit-card .habit-name { gap: 5px; }\n.habit-actions { margin-left: auto; }\n.tutorial-list { display: grid; gap: 10px; max-width: 820px; }\n.tutorial-item { display: grid; grid-template-columns: 42px minmax(0,1fr); gap: 14px; padding: 18px; border: 1px solid var(--line); border-radius: 14px; background: var(--surface); }\n.tutorial-item h2 { margin: 0 0 6px; font-size: 1.05rem; }\n.tutorial-number { color: var(--ink-2); font-size: 1.1rem; font-weight: 800; font-variant-numeric: tabular-nums; }\n.habit-actions .btn:disabled, .olimp-actions .btn:disabled, .goal-order .btn:disabled { opacity: .25; }\n\n@media (max-width: 820px) {\n  main { padding: 20px 14px calc(104px + env(safe-area-inset-bottom)); }\n  .page-head { margin-bottom: 20px; }\n  .page-head h1 { font-size: 2rem; }\n  .head-actions { width: 100%; gap: 6px; }\n  .head-actions > .btn { min-height: 44px; }\n  .bottom { grid-template-columns: repeat(5, minmax(0, 1fr)); padding: 5px 5px calc(5px + env(safe-area-inset-bottom)); gap: 2px; }\n  .bottom a, .bottom summary { min-width: 0; min-height: 50px; padding: 3px 1px; font-size: .74rem; white-space: nowrap; }\n  .more-menu { max-height: min(70dvh, 520px); overflow-y: auto; }\n  .sheet-wrap { overflow: visible; }\n  .sheet-grid { grid-template-columns: repeat(7, minmax(0, 1fr)) 32px; min-width: 0; }\n  .sheet-grid.head { grid-template-columns: repeat(7, minmax(0, 1fr)) 32px; }\n  .sheet-grid.head .habit-head-label { display: none; }\n  .habit-card { margin: 8px 0; padding: 5px 4px; border: 1px solid var(--line); border-radius: 13px; background: var(--surface); }\n  .habit-card .habit-name { grid-column: 1 / -1; display: flex; flex-direction: row; flex-wrap: wrap; align-items: center; padding: 8px 5px 10px; border-left: 0; border-bottom: 1px solid var(--line); }\n  .habit-card .habit-name strong { min-width: 100%; }\n  .habit-actions { width: 100%; margin: 4px 0 0; }\n  .habit-actions .btn { min-height: 38px; }\n  .cell { min-height: 42px; }\n  .dayhead { font-size: .72rem; }\n  .dayhead small { font-size: .68rem; }\n  .settings-panel { padding: 16px; }\n  .settings-panel .head-actions > * { flex: 1 1 auto; }\n  .goal-head { flex-wrap: wrap; }\n  .goal-actions { justify-content: flex-start; }\n  .olimp-actions { width: 100%; margin-left: 0; }\n  .tutorial-item { grid-template-columns: 30px minmax(0,1fr); padding: 14px; gap: 10px; }\n}\n\n.task-actions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }\n@media (max-width: 820px) { .task-actions { width: 100%; } .task-actions .btn { min-height: 38px; } }\n\n\n/* ---------- Configurações e ergonomia ---------- */\n.settings-group-label {\n  margin: 10px 2px 0;\n  color: var(--ink-2);\n  font-size: .72rem;\n  font-weight: 800;\n  letter-spacing: .12em;\n}\n.settings-layout { gap: 10px; }\n.settings-panel { scroll-margin-top: 18px; }\nbutton, a, input, select, textarea { touch-action: manipulation; }\n\n@media (max-width: 820px) {\n  main { max-width: none; padding: 20px 14px calc(112px + env(safe-area-inset-bottom)); }\n  .bottom {\n    padding: 6px 6px calc(7px + env(safe-area-inset-bottom));\n    gap: 3px;\n  }\n  .bottom a, .bottom summary {\n    min-height: 54px;\n    padding: 5px 2px;\n    font-size: .76rem;\n    line-height: 1.15;\n  }\n  .head-actions { gap: 7px; }\n  .head-actions > .btn { min-height: 44px; }\n  .habit-actions .btn, .task-actions .btn, .olimp-actions .btn, .goal-order .btn {\n    min-width: 40px;\n    min-height: 40px;\n  }\n  .settings-panel { padding: 16px; }\n  .settings-panel .head-actions > * { flex: 1 1 auto; min-height: 44px; }\n  .settings-panel input, .settings-panel textarea { min-height: 46px; }\n  .more-menu { max-height: min(72dvh, 560px); overflow-y: auto; }\n  .more-menu a { min-height: 48px; font-size: .95rem; }\n  .sheet-wrap { overflow-x: auto; overscroll-behavior-x: contain; }\n  .habit-card { min-width: 0; }\n  .habit-card .habit-name { align-items: flex-start; }\n  .habit-actions { gap: 5px; }\n  .row { gap: 8px; }\n  .row .chip { white-space: normal; }\n  .timer-row select, .timer-row input[type=\"text\"] {\n    width: 100%;\n    min-width: 0;\n    min-height: 48px;\n  }\n  .timer-row > .btn { min-height: 48px; }\n  .calendar { gap: 2px; border: 0; }\n  .cal-head {\n    padding: 6px 0;\n    text-align: center;\n    border: 0;\n  }\n  .day {\n    min-height: 64px;\n    padding: 4px 2px;\n    align-items: center;\n    gap: 3px;\n    border: 1px solid var(--line);\n    border-radius: 9px;\n  }\n  .day-num {\n    align-self: center;\n    width: 30px;\n    height: 30px;\n  }\n  .day-add { display: none; }\n  .day .tag {\n    display: inline-block;\n    flex: 0 0 6px;\n    width: 6px;\n    height: 6px;\n    min-height: 6px;\n    padding: 0;\n    overflow: hidden;\n    border: 0;\n    border-radius: 50%;\n    font-size: 0;\n    line-height: 0;\n  }\n  .day .tag.strong { outline: 1px solid var(--ink); }\n  .day > small { font-size: .65rem; line-height: 1; }\n  .overview-actions > .btn { min-height: 46px; }\n}\n\n@media (max-width: 600px) {\n  dialog.sheet {\n    position: fixed;\n    inset: auto 0 0;\n    margin: 0;\n    width: 100%;\n    max-width: none;\n    max-height: 92dvh;\n    padding: 22px 18px calc(18px + env(safe-area-inset-bottom));\n    border-radius: 20px 20px 0 0;\n  }\n  .actions { flex-wrap: wrap; gap: 8px; }\n  .actions .btn { flex: 1 1 42%; min-height: 46px; }\n  .actions .grow { display: none; }\n  .overview-hero { padding: 22px 18px; }\n  .overview-hero h1 { font-size: 2rem; }\n  .overview-metrics { grid-template-columns: repeat(3, minmax(0, 1fr)); }\n  .overview-metric { min-width: 0; overflow-wrap: anywhere; }\n}\n\n\n/* Reordenação por arrastar: alça independente dos controles do item */\n.drag-handle {\n  display: inline-grid;\n  flex: 0 0 38px;\n  place-items: center;\n  width: 38px;\n  min-width: 38px;\n  min-height: 40px;\n  padding: 0;\n  color: var(--ink-2);\n  background: var(--surface);\n  border: 1px solid var(--line);\n  border-radius: 9px;\n  font-size: 1.2rem;\n  line-height: 1;\n  cursor: grab;\n  touch-action: none;\n  user-select: none;\n  -webkit-user-select: none;\n}\n.drag-handle:active { cursor: grabbing; }\n.drag-handle:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }\n[data-sort-item].is-dragging { opacity: .42; }\n.goal-head h3 { display: flex; align-items: center; gap: 9px; }\n.goal-head h3 .drag-handle { margin-right: 2px; }\n.habit-name > .drag-handle { margin-right: 5px; }\n.olimp > .drag-handle { margin-top: -5px; }\n.sortable-row { min-width: 0; }\n@media (max-width: 820px) {\n  .drag-handle {\n    flex-basis: 42px;\n    width: 42px;\n    min-width: 42px;\n    min-height: 44px;\n  }\n  .habit-card .habit-name { flex-wrap: wrap; }\n  .habit-card .habit-name strong { min-width: 0; flex: 1 1 calc(100% - 54px); }\n}\n\n\n/* ---------- Acabamento visual e layout unificado ---------- */\n:root {\n  --radius-card: 14px;\n  --radius-control: 10px;\n  --shadow-soft: 0 6px 20px color-mix(in srgb, var(--ink) 5%, transparent);\n  --control-hover: color-mix(in srgb, var(--ink) 6%, var(--surface));\n}\nbody { min-width: 320px; }\nbutton, [role=\"button\"], summary { -webkit-tap-highlight-color: transparent; }\nbutton:not(:disabled), a, summary { cursor: pointer; }\nbutton:disabled { cursor: not-allowed; }\nbutton:focus-visible, a:focus-visible, summary:focus-visible,\ninput:focus-visible, select:focus-visible, textarea:focus-visible {\n  outline: 2px solid color-mix(in srgb, var(--focus) 80%, transparent);\n  outline-offset: 2px;\n}\n.shell {\n  display: grid;\n  grid-template-columns: 252px minmax(0, 1fr);\n  width: 100%;\n  min-height: 100dvh;\n}\n.side {\n  position: sticky;\n  top: 0;\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  width: 252px;\n  height: 100dvh;\n  min-height: 0;\n  overflow-y: auto;\n  padding: 24px 15px 18px;\n  background: var(--surface);\n  border-right: 1px solid var(--line);\n}\n.side-brand {\n  display: flex;\n  align-items: center;\n  gap: 11px;\n  padding: 2px 10px 22px;\n}\n.side-brand > div:last-child { display: grid; gap: 1px; }\n.side-brand strong { font-size: 1.15rem; line-height: 1.1; letter-spacing: -.03em; }\n.side-brand span { color: var(--ink-2); font-size: .72rem; }\n.brand-mark {\n  display: grid;\n  width: 36px;\n  height: 36px;\n  flex: 0 0 36px;\n  place-items: center;\n  color: var(--paper);\n  background: var(--ink);\n  border-radius: 11px;\n  font-weight: 800;\n}\n.side-section-label {\n  margin: 3px 10px 4px;\n  color: var(--ink-2);\n  font-size: .66rem;\n  font-weight: 800;\n  letter-spacing: .12em;\n}\n.side-section-label-secondary { margin-top: 15px; }\n.side-primary,\n.side-group > nav { display: grid; gap: 3px; }\n.side a {\n  display: flex;\n  align-items: center;\n  min-width: 0;\n  min-height: 40px;\n  padding: 8px 11px;\n  color: var(--ink-2);\n  border-radius: 9px;\n  font-size: .9rem;\n  font-weight: 600;\n  line-height: 1.25;\n  text-decoration: none;\n  transition: background .14s, color .14s;\n}\n.side a:hover { color: var(--ink); background: var(--control-hover); }\n.side a[aria-current=\"page\"] { color: var(--paper); background: var(--ink); }\n.side-group { margin-top: 3px; }\n.side-group > summary {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  min-height: 39px;\n  padding: 7px 11px;\n  color: var(--ink-2);\n  border-radius: 9px;\n  font-size: .84rem;\n  font-weight: 700;\n  list-style: none;\n  cursor: pointer;\n}\n.side-group > summary::-webkit-details-marker { display: none; }\n.side-group > summary::after { content: \"+\"; color: var(--ink-2); font-size: 1rem; }\n.side-group[open] > summary::after { content: \"−\"; }\n.side-group > summary:hover { color: var(--ink); background: var(--control-hover); }\n.side-group > nav { padding: 2px 0 5px 9px; }\n.side-group > nav a { min-height: 36px; padding-block: 7px; font-size: .85rem; }\n.nav-status {\n  margin-top: auto;\n  padding: 14px 8px 0;\n  border-top: 1px solid var(--line);\n}\n.nav-status .sync { margin: 0; max-width: none; font-size: .75rem; }\nmain {\n  width: 100%;\n  max-width: 1600px;\n  min-width: 0;\n  margin-inline: auto;\n  padding: clamp(26px, 3vw, 44px) clamp(24px, 3.2vw, 58px) 72px;\n}\n.page-head { min-width: 0; margin-bottom: 28px; }\n.page-head h1 { line-height: 1.08; }\n.page-head h1 + p { margin-top: 7px; }\n.page-head.row-head {\n  display: flex;\n  align-items: flex-end;\n  justify-content: space-between;\n  gap: 14px 22px;\n}\n.page-head.row-head > div:first-child { min-width: 0; }\n.page-head.row-head p { max-width: 68ch; }\n.head-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-width: 0; }\n.btn {\n  min-height: 42px;\n  padding: 9px 15px;\n  border-radius: var(--radius-control);\n  line-height: 1.2;\n  white-space: normal;\n}\n.btn.small { min-height: 36px; padding: 7px 11px; }\n.btn.primary, .btn.on { box-shadow: 0 1px 3px color-mix(in srgb, var(--ink) 10%, transparent); }\n.btn:not(.primary):not(.on):not(.danger):hover { background: var(--control-hover); border-color: var(--line-strong); }\ninput, select, textarea { min-width: 0; max-width: 100%; border-radius: var(--radius-control); }\ninput:hover, select:hover, textarea:hover { border-color: var(--line-strong); }\n.field { min-width: 0; }\n.field-label { line-height: 1.35; }\n.block, .cols, .overview-panel, .settings-panel { min-width: 0; }\n.block-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px 16px; }\n.block-head h2 { margin: 0; }\n.rows { border-top-color: var(--line); }\n.rows .row { min-width: 0; }\n.row > .grow { min-width: 0; overflow-wrap: anywhere; }\n.toast { max-width: min(520px, calc(100vw - 28px)); }\n.sync { line-height: 1.4; }\n\n/* Menu secundário no celular */\n.bottom { display: none; }\n.more-menu { display: none; }\n\n/* Visão geral: colunas equivalentes, espaçamento consistente e largura integral */\n.overview-hero {\n  max-width: none;\n  margin: 0 0 22px;\n  padding: clamp(24px, 3.2vw, 42px);\n  border: 1px solid var(--line);\n  border-radius: 18px;\n  background: var(--surface);\n  box-shadow: var(--shadow-soft);\n}\n.overview-hero h1 {\n  max-width: 900px;\n  margin: 0 0 12px;\n  font-size: clamp(2rem, 4vw, 3.25rem);\n  line-height: 1.06;\n  letter-spacing: -.045em;\n}\n.overview-kicker { margin: 0 0 8px; color: var(--ink-2); font-size: .7rem; font-weight: 800; letter-spacing: .12em; }\n.overview-greeting { margin: 0 0 8px; font-size: 1.02rem; font-weight: 650; }\n.overview-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 20px; }\n.overview-grid {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n  align-items: start;\n  gap: 18px;\n  margin-bottom: 22px;\n}\n.overview-grid-secondary { grid-template-columns: repeat(2, minmax(0, 1fr)); }\n.overview-panel {\n  min-width: 0;\n  margin: 0;\n  padding: 22px;\n  border: 1px solid var(--line);\n  border-radius: var(--radius-card);\n  background: var(--surface);\n}\n.overview-panel h2 { margin: 0 0 12px; font-size: 1.15rem; }\n.overview-panel .block-head { align-items: center; }\n.overview-panel .block-head h2 { margin: 0; }\n.overview-progress-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin: 14px 0 8px; }\n.overview-progress-head strong { font-variant-numeric: tabular-nums; }\n.overview-rows { margin-top: 10px; }\n.overview-rows .row { padding-block: 10px; }\n.overview-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 9px; margin: 15px 0; }\n.overview-metric { display: grid; gap: 5px; min-width: 0; padding: 12px; border: 1px solid var(--line); border-radius: 11px; }\n.overview-metric strong { font-size: clamp(1.15rem, 2vw, 1.5rem); line-height: 1.1; letter-spacing: -.04em; }\n.overview-metric small { font-size: .74rem; overflow-wrap: anywhere; }\n.overview-study-number { display: block; margin: 14px 0; font-size: clamp(2.5rem, 5vw, 3.4rem); line-height: 1.05; letter-spacing: -.06em; font-variant-numeric: tabular-nums; }\n.overview-shortcuts { display: flex; flex-wrap: wrap; gap: 9px 16px; margin-top: 17px; }\n.overview-shortcuts a, .text-link { color: var(--ink); font-size: .88rem; font-weight: 650; text-decoration: none; text-underline-offset: 3px; }\n.overview-shortcuts a:hover, .text-link:hover { text-decoration: underline; }\n.overview-alert {\n  display: flex;\n  justify-content: space-between;\n  align-items: center;\n  gap: 16px;\n  margin: 0 0 18px;\n  padding: 15px 18px;\n  border: 1px solid color-mix(in srgb, var(--danger) 38%, var(--line));\n  border-left: 3px solid var(--danger);\n  border-radius: 12px;\n  background: color-mix(in srgb, var(--danger) 4%, var(--surface));\n}\n.overview-alert p { margin-top: 4px; }\n.overview-footnote { padding-top: 8px; color: var(--ink-2); text-align: center; font-size: .82rem; }\n\n/* Configurações ocupam o espaço disponível e se agrupam por assunto */\n.settings-page-head { margin-bottom: 28px; }\n.settings-layout { display: grid; width: 100%; max-width: none; gap: 27px; }\n.settings-group { display: grid; gap: 11px; min-width: 0; }\n.settings-group-label {\n  margin: 0;\n  color: var(--ink-2);\n  font-size: .78rem;\n  font-weight: 800;\n  letter-spacing: .08em;\n  text-transform: uppercase;\n}\n.settings-group-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: 14px; min-width: 0; }\n.settings-group-single .settings-group-grid { grid-template-columns: minmax(0, 1fr); }\n.settings-panel {\n  width: 100%;\n  max-width: none;\n  min-width: 0;\n  padding: 21px;\n  border: 1px solid var(--line);\n  border-radius: var(--radius-card);\n  background: var(--surface);\n}\n.settings-panel h2 { margin: 0 0 8px; font-size: 1.08rem; }\n.settings-panel > p { margin: 0 0 11px; }\n.settings-panel .field { margin-top: 13px; }\n.settings-panel .head-actions { margin-top: 12px; }\n.settings-panel input, .settings-panel textarea, .settings-panel select { width: 100%; }\n.settings-help { margin-top: 22px; }\n.inline-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }\n\n/* Componentes comuns */\n.goal-actions, .goal-order, .olimp-actions, .habit-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; }\n.goal-actions { justify-content: flex-end; }\n.goal-order .btn, .habit-actions .btn, .olimp-actions .btn { min-width: 36px; padding-inline: 9px; }\n.danger-text { color: var(--danger) !important; }\n.habit-head-label { padding-left: 14px; font-size: .85rem; font-weight: 700; }\n.habit-card .habit-name { gap: 5px; }\n.habit-actions { margin-left: auto; }\n.tutorial-list { display: grid; gap: 12px; width: 100%; max-width: none; }\n.tutorial-item { display: grid; grid-template-columns: 42px minmax(0,1fr); gap: 14px; padding: 18px; border: 1px solid var(--line); border-radius: var(--radius-card); background: var(--surface); }\n.tutorial-item h2 { margin: 0 0 6px; font-size: 1.05rem; }\n.tutorial-number { color: var(--ink-2); font-size: 1.1rem; font-weight: 800; font-variant-numeric: tabular-nums; }\n.habit-actions .btn:disabled, .olimp-actions .btn:disabled, .goal-order .btn:disabled { opacity: .25; }\n.drag-handle {\n  display: inline-grid;\n  flex: 0 0 38px;\n  width: 38px;\n  min-width: 38px;\n  min-height: 40px;\n  place-items: center;\n  padding: 0;\n  color: var(--ink-2);\n  background: var(--surface);\n  border: 1px solid var(--line);\n  border-radius: 9px;\n  font-size: 1.2rem;\n  cursor: grab;\n  touch-action: none;\n  user-select: none;\n}\n.drag-handle:active { cursor: grabbing; }\n.drag-handle:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }\n[data-sort-item].is-dragging { opacity: .42; }\n.goal-head h3 { display: flex; align-items: center; gap: 9px; }\n.goal-head h3 .drag-handle { margin-right: 2px; }\n.habit-name > .drag-handle { margin-right: 5px; }\n.olimp > .drag-handle { margin-top: -5px; }\n\n/* Semana e calendário */\n.daycol h3 { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }\n.day-date { color: var(--ink-2); font-size: .78rem; font-weight: 500; }\n.day-open { margin-left: auto; color: var(--ink-2); font-size: .75rem; font-weight: 650; text-decoration: none; }\n.day-open:hover { color: var(--ink); text-decoration: underline; }\n.agenda-head { display: grid; grid-template-columns: minmax(0,1fr); gap: 10px; }\n.agenda-head > h2 { margin: 0; }\n.agenda-nav { display: grid; grid-template-columns: 44px minmax(0,1fr) 44px auto; align-items: center; gap: 8px; width: 100%; min-width: 0; }\n.agenda-nav > * { min-width: 0; }\n.agenda-nav > .grow { text-align: center; overflow-wrap: anywhere; }\n.agenda-nav > .btn { min-width: 44px; min-height: 42px; padding-inline: 10px; }\n\n/* Central: conteúdo primeiro, elementos visuais discretos */\n.central-page-head { margin-bottom: 24px; }\n.central-page-head h1 { margin-bottom: 6px; }\n.central-page-head p { color: var(--ink-2); }\n.central-section-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 0 0 13px; }\n.central-section-heading h2, .central-section-heading h3 { margin: 0; }\n.central-area-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }\n.central-area-card {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 16px;\n  min-width: 0;\n  min-height: 112px;\n  padding: 17px 19px;\n  color: var(--ink);\n  border: 1px solid var(--line);\n  border-left: 3px solid var(--area-color);\n  border-radius: 11px;\n  background: var(--surface);\n  text-decoration: none;\n  transition: border-color .14s, background .14s;\n}\n.central-area-card:hover { background: color-mix(in srgb, var(--area-color) 4%, var(--surface)); border-color: color-mix(in srgb, var(--area-color) 50%, var(--line)); }\n.central-area-card:focus-visible { outline-color: var(--area-color); }\n.central-area-card-main { display: grid; gap: 4px; min-width: 0; }\n.central-area-card h3 { margin: 0; font-size: 1rem; }\n.central-area-card p { margin: 0; color: var(--ink-2); font-size: .84rem; line-height: 1.4; }\n.central-area-counts { color: var(--ink-2); font-size: .73rem; }\n.central-area-arrow { flex: 0 0 auto; color: var(--ink-2); font-size: 1.1rem; }\n.central-workspace-head { display: grid; gap: 11px; }\n.central-back-row { display: flex; }\n.central-back-link { color: var(--ink-2); font-size: .86rem; font-weight: 650; text-decoration: none; }\n.central-back-link:hover { color: var(--ink); text-decoration: underline; }\n.central-area-heading { display: grid; gap: 4px; min-width: 0; padding-left: 13px; border-left: 3px solid var(--area-color); }\n.central-area-heading h1 { margin: 0; }\n.central-area-heading p { margin: 0; }\n.central-tabs {\n  display: flex;\n  gap: 18px;\n  width: 100%;\n  max-width: 100%;\n  margin: 0 0 22px;\n  padding: 0;\n  overflow-x: auto;\n  overscroll-behavior-x: contain;\n  border-bottom: 1px solid var(--line);\n}\n.central-tabs a {\n  display: inline-flex;\n  flex: 0 0 auto;\n  align-items: center;\n  justify-content: center;\n  min-height: 43px;\n  padding: 8px 3px;\n  color: var(--ink-2);\n  border-bottom: 2px solid transparent;\n  font-size: .87rem;\n  font-weight: 650;\n  text-decoration: none;\n  white-space: nowrap;\n}\n.central-tabs a:hover { color: var(--ink); }\n.central-tabs a.is-active { color: var(--ink); border-bottom-color: var(--ink); background: transparent; }\n.central-workspace-body { min-width: 0; }\n.central-overview-grid { display: grid; grid-template-columns: minmax(0,1fr) minmax(220px,280px); align-items: start; gap: 16px; }\n.central-overview-main, .central-overview-side { display: grid; min-width: 0; gap: 15px; }\n.central-start-panel, .central-overview-block, .central-count-panel {\n  min-width: 0;\n  padding: 18px 19px;\n  border: 1px solid var(--line);\n  border-radius: 12px;\n  background: var(--surface);\n}\n.central-start-panel { display: flex; align-items: center; justify-content: space-between; gap: 18px; }\n.central-start-panel h2 { margin: 0 0 4px; font-size: 1.05rem; }\n.central-start-panel p { margin: 0; font-size: .83rem; }\n.central-quick-actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 6px; }\n.central-quick-actions .btn { min-height: 38px; padding: 7px 11px; font-size: .82rem; }\n.central-overview-block .central-section-heading { margin-bottom: 8px; }\n.central-overview-block .central-section-heading h2 { font-size: 1.05rem; }\n.central-recent-list { display: grid; }\n.central-recent-item {\n  display: grid;\n  grid-template-columns: minmax(80px,110px) minmax(0,1fr) auto;\n  align-items: center;\n  gap: 10px;\n  min-width: 0;\n  padding: 12px 2px;\n  color: var(--ink);\n  border-bottom: 1px solid var(--line);\n  text-decoration: none;\n}\n.central-recent-item:last-child { border-bottom: 0; }\n.central-recent-item:hover strong { text-decoration: underline; }\n.central-recent-item strong { min-width: 0; overflow-wrap: anywhere; font-size: .88rem; }\n.central-recent-kind { color: var(--ink-2); font-size: .75rem; }\n.central-count-panel h3 { margin: 0 0 9px; font-size: 1rem; }\n.central-count-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  min-height: 42px;\n  color: var(--ink);\n  border-bottom: 1px solid var(--line);\n  font-size: .86rem;\n  text-decoration: none;\n}\n.central-count-row:last-child { border-bottom: 0; }\n.central-count-row strong { font-variant-numeric: tabular-nums; }\n.central-count-row:hover { text-decoration: underline; text-underline-offset: 3px; }\n.central-tab-content { display: grid; gap: 14px; }\n.central-tab-heading { display: flex; align-items: center; justify-content: space-between; gap: 16px; }\n.central-tab-heading h2 { margin: 0 0 4px; }\n.central-tab-heading p { margin: 0; }\n.central-search { width: 100%; max-width: 480px; min-height: 44px; background: var(--surface); }\n.central-items-grid { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); align-items: start; gap: 12px; }\n.central-item-card {\n  display: flex;\n  min-width: 0;\n  flex-direction: column;\n  gap: 10px;\n  min-height: 145px;\n  padding: 16px;\n  border: 1px solid var(--line);\n  border-radius: 11px;\n  background: var(--surface);\n}\n.central-item-card h3 { margin: 0; font-size: .98rem; overflow-wrap: anywhere; }\n.central-item-topline { display: flex; align-items: center; justify-content: space-between; gap: 10px; }\n.central-type { color: var(--ink-2); font-size: .73rem; font-weight: 650; }\n.central-item-body { margin: 0; color: var(--ink-2); font-size: .86rem; line-height: 1.5; overflow-wrap: anywhere; }\n.central-item-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: auto; padding-top: 5px; }\n.central-plan-card.is-done { opacity: .76; }\n.central-plan-card.is-done h3 { text-decoration: line-through; }\n.central-review-part { display: grid; gap: 4px; padding-top: 9px; border-top: 1px solid var(--line); font-size: .86rem; }\n.central-review-part strong { color: var(--ink-2); font-size: .78rem; }\n.central-review-part p { margin: 0; overflow-wrap: anywhere; }\n.central-dialog { width: min(660px, calc(100vw - 24px)); }\n.central-dialog h2 { margin: 0; }\n.central-dialog-head { display: grid; gap: 4px; margin-bottom: 16px; }\n.central-dialog .field textarea { min-height: 110px; }\n.central-dialog .actions { flex-wrap: wrap; }\n.central-dialog .actions .btn { min-width: 0; }\n\n/* Ajustes por largura */\n@media (max-width: 1100px) {\n  .shell { grid-template-columns: 226px minmax(0,1fr); }\n  .side { width: 226px; padding-inline: 12px; }\n  main { padding-inline: 28px; }\n  .settings-group-grid { grid-template-columns: repeat(2,minmax(0,1fr)); }\n  .central-overview-grid { grid-template-columns: minmax(0,1fr) 230px; }\n}\n@media (max-width: 900px) {\n  .central-overview-grid { grid-template-columns: minmax(0,1fr); }\n  .central-overview-side { grid-template-columns: repeat(2,minmax(0,1fr)); }\n}\n@media (max-width: 820px) {\n  .shell { display: block; width: 100%; min-height: 100dvh; }\n  .side { display: none; }\n  main {\n    width: 100%;\n    max-width: none;\n    margin: 0;\n    padding: 22px 18px calc(108px + env(safe-area-inset-bottom));\n  }\n  .bottom {\n    position: fixed;\n    inset: auto 0 0;\n    z-index: 30;\n    display: grid;\n    grid-template-columns: repeat(5, minmax(0,1fr));\n    gap: 4px;\n    padding: 6px 8px calc(7px + env(safe-area-inset-bottom));\n    background: color-mix(in srgb, var(--surface) 95%, transparent);\n    border-top: 1px solid var(--line);\n    box-shadow: 0 -5px 20px color-mix(in srgb, var(--ink) 6%, transparent);\n    backdrop-filter: blur(14px);\n    -webkit-backdrop-filter: blur(14px);\n  }\n  .bottom a, .bottom summary {\n    display: grid;\n    min-width: 0;\n    min-height: 50px;\n    place-items: center;\n    padding: 4px 2px;\n    color: var(--ink-2);\n    border-radius: 10px;\n    font-size: .73rem;\n    font-weight: 650;\n    line-height: 1.1;\n    text-align: center;\n    text-decoration: none;\n    list-style: none;\n    white-space: nowrap;\n    cursor: pointer;\n  }\n  .bottom summary::-webkit-details-marker { display: none; }\n  .bottom a[aria-current=\"page\"], .bottom summary[aria-current=\"page\"] {\n    color: var(--paper);\n    background: var(--ink);\n  }\n  .more { position: relative; }\n  .more-menu {\n    position: absolute;\n    right: 0;\n    bottom: calc(57px + env(safe-area-inset-bottom));\n    display: grid;\n    gap: 9px;\n    width: min(300px, calc(100vw - 24px));\n    max-height: min(72dvh, 560px);\n    overflow-y: auto;\n    padding: 13px;\n    background: var(--surface);\n    border: 1px solid var(--line);\n    border-radius: 14px;\n    box-shadow: 0 12px 36px color-mix(in srgb, var(--ink) 18%, transparent);\n  }\n  .more-group { display: grid; gap: 2px; }\n  .more-group + .more-group { padding-top: 8px; border-top: 1px solid var(--line); }\n  .more-group-title { margin: 0 7px 3px; color: var(--ink-2); font-size: .68rem; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; }\n  .more-menu a {\n    display: flex;\n    align-items: center;\n    min-height: 40px;\n    padding: 7px 9px;\n    color: var(--ink);\n    border-radius: 8px;\n    font-size: .88rem;\n    text-decoration: none;\n  }\n  .more-menu a:hover, .more-menu a[aria-current=\"page\"] { background: var(--control-hover); }\n  .more-status { padding: 8px 6px 0; color: var(--ink-2); border-top: 1px solid var(--line); font-size: .75rem; }\n  .page-head { margin-bottom: 22px; }\n  .page-head.row-head { align-items: flex-start; flex-direction: column; gap: 12px; }\n  .page-head h1 { font-size: clamp(1.85rem, 7vw, 2.25rem); }\n  .head-actions { width: 100%; justify-content: flex-start; }\n  .head-actions > .btn, .head-actions > a.btn { flex: 0 1 auto; min-width: 0; }\n  .overview-grid, .overview-grid-secondary { grid-template-columns: minmax(0,1fr); gap: 14px; margin-bottom: 14px; }\n  .overview-panel { padding: 18px; }\n  .overview-hero { padding: 24px 20px; }\n  .overview-hero h1 { font-size: clamp(1.9rem, 8vw, 2.5rem); }\n  .overview-alert { align-items: flex-start; flex-direction: column; }\n  .settings-layout { gap: 24px; }\n  .settings-group-grid { grid-template-columns: repeat(2,minmax(0,1fr)); }\n  .settings-panel { padding: 18px; }\n  .week-grid { grid-template-columns: minmax(0,1fr); gap: 10px; }\n  .cols, .cols.even { grid-template-columns: minmax(0,1fr); }\n  .row .time { font-size: .78rem; }\n  .filters { max-width: 100%; overflow-x: auto; overscroll-behavior-x: contain; }\n  .filters > * { flex: 0 0 auto; }\n  .timer-row { gap: 8px; }\n  .timer-row select, .timer-row input[type=\"text\"] { width: 100%; min-width: 0; }\n  .timer-row > .btn { flex: 1 1 100%; }\n  .olimp { gap: 10px; }\n  .olimp > .grow { flex-basis: calc(100% - 58px); }\n  .state-select { width: 100%; min-width: 0; margin-left: 0; }\n  .daycol { padding: 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }\n  .daycol h3 { gap: 6px; }\n  .calendar { gap: 3px; }\n  .cal-head { padding: 6px 0; font-size: .72rem; text-align: center; }\n  .day { min-height: 58px; padding: 4px 2px; border: 1px solid var(--line); border-radius: 8px; }\n  .day-num { width: 30px; height: 30px; }\n  .day-add { display: none; }\n  .day .tag { display: inline-block; width: 6px; height: 6px; min-height: 6px; padding: 0; overflow: hidden; border: 0; border-radius: 50%; font-size: 0; }\n  .day > small { font-size: .65rem; }\n  .overview-metrics { gap: 7px; }\n  .overview-metric { padding: 9px 7px; }\n  .overview-metric strong { font-size: 1.15rem; }\n  .overview-metric small { font-size: .68rem; }\n  .central-area-grid { grid-template-columns: minmax(0,1fr); gap: 9px; }\n  .central-area-card { min-height: 98px; padding: 15px 16px; }\n  .central-start-panel { align-items: flex-start; flex-direction: column; gap: 12px; }\n  .central-quick-actions { justify-content: flex-start; }\n  .central-overview-side { grid-template-columns: minmax(0,1fr); }\n  .central-items-grid { grid-template-columns: minmax(0,1fr); }\n  .central-tab-heading { align-items: stretch; flex-direction: column; }\n  .central-tab-heading > .btn { width: 100%; }\n  .central-search { max-width: none; }\n  .central-recent-item { grid-template-columns: 82px minmax(0,1fr); gap: 5px 9px; }\n  .central-recent-item .muted { grid-column: 2; }\n  .central-dialog { padding: 20px 16px calc(18px + env(safe-area-inset-bottom)); }\n  .central-dialog .actions .grow { display: none; }\n  .central-dialog .actions .btn { flex: 1 1 100%; min-height: 44px; }\n  .actions { flex-wrap: wrap; gap: 8px; }\n  .actions .btn { flex: 1 1 42%; min-height: 44px; }\n  .toast { bottom: calc(84px + env(safe-area-inset-bottom)); }\n}\n@media (max-width: 600px) {\n  main { padding: 18px 14px calc(104px + env(safe-area-inset-bottom)); }\n  .settings-group-grid, .settings-group-single .settings-group-grid { grid-template-columns: minmax(0,1fr); }\n  .settings-panel { padding: 16px; }\n  .settings-panel .head-actions > * { flex: 1 1 auto; min-height: 44px; }\n  .settings-panel input, .settings-panel textarea, .settings-panel select { min-height: 44px; }\n  .inline-fields { grid-template-columns: minmax(0,1fr); }\n  .central-tabs { gap: 14px; margin-bottom: 18px; }\n  .central-tabs a { min-height: 41px; font-size: .82rem; }\n  .central-area-card { min-height: 0; }\n  .central-area-card p { font-size: .82rem; }\n  .central-overview-block, .central-start-panel, .central-count-panel { padding: 15px; }\n  .central-quick-actions { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); width: 100%; }\n  .central-quick-actions .btn { width: 100%; min-width: 0; padding-inline: 8px; font-size: .78rem; }\n  .central-item-card { min-height: 0; padding: 15px; }\n  .central-item-actions > * { flex: 1 1 auto; min-width: 0; }\n  .central-dialog { width: calc(100vw - 16px); max-width: none; max-height: 92dvh; }\n  .overview-hero { padding: 20px 17px; }\n  .overview-actions > * { flex: 1 1 auto; }\n  .overview-metrics { grid-template-columns: repeat(3,minmax(0,1fr)); }\n  .overview-metric { min-width: 0; }\n  .overview-shortcuts { gap: 8px 12px; }\n  .overview-alert { padding: 14px; }\n  .row { gap: 8px; }\n  .row .chip { white-space: normal; }\n  .goal-progress { flex-wrap: wrap; }\n  .goal-progress .bar { flex-basis: 100%; }\n  .goal-progress .pct { margin-left: auto; }\n  .sheet-wrap { width: 100%; overflow-x: auto; overscroll-behavior-x: contain; }\n  .sheet-grid, .sheet-grid.head, .habit-card { min-width: 520px; }\n  .habit-card { margin: 8px 0; }\n  .habit-card .habit-name { grid-column: 1 / 2; flex-direction: column; align-items: flex-start; padding: 8px; }\n  .habit-card .habit-name strong { min-width: 0; }\n  .habit-actions { width: 100%; margin: 4px 0 0; }\n  .cell { min-height: 44px; }\n  .today-habit-list .row { display: grid; grid-template-columns: 36px 30px minmax(0,1fr) auto; gap: 8px; }\n  .today-habit-list .row .grow { min-width: 0; flex: initial; overflow-wrap: anywhere; }\n}\n@media (max-width: 380px) {\n  main { padding-inline: 11px; }\n  .bottom { gap: 2px; padding-inline: 5px; }\n  .bottom a, .bottom summary { font-size: .68rem; }\n  .overview-metric { padding-inline: 5px; }\n  .central-area-card { padding-inline: 13px; }\n  .central-area-counts { font-size: .68rem; }\n  .agenda-nav { grid-template-columns: 42px minmax(0,1fr) 42px 64px; gap: 6px; }\n  .agenda-nav > .btn { padding-inline: 6px; }\n}\n\n\n/* =========================================================\n   Hábitos, metas, tarefas e contagem de estudo\n   Regras específicas por viewport para evitar remendos cruzados.\n   ========================================================= */\n\n/* Hábitos: tabela com colunas consistentes no computador. */\n.habits-table {\n  display: grid;\n  width: 100%;\n  min-width: 0;\n  gap: 0;\n  overflow: visible;\n}\n.habit-table-head,\n.habit-card {\n  display: grid;\n  grid-template-columns: minmax(170px, 1fr) minmax(320px, 470px);\n  align-items: center;\n  column-gap: 12px;\n  width: 100%;\n  min-width: 0;\n}\n.habit-table-head {\n  padding: 0 8px 10px 4px;\n  border-bottom: 2px solid var(--ink);\n}\n.habit-head-label {\n  padding: 0 0 0 12px;\n  font-size: .86rem;\n  font-weight: 750;\n}\n.habit-week-head,\n.habit-week-days {\n  display: grid;\n  grid-template-columns: repeat(7, minmax(0, 1fr)) 44px;\n  align-items: center;\n  min-width: 0;\n  gap: 2px;\n}\n.habit-week-head .dayhead {\n  min-width: 0;\n  padding: 5px 0;\n}\n.habit-week-head .dayhead b { font-size: .78rem; }\n.habit-week-head .dayhead small { font-size: .72rem; }\n.habit-week-head .streak-head { text-align: center; }\n.habit-card {\n  padding: 5px 8px 5px 4px;\n  border-bottom: 1px solid var(--line);\n  transition: background .14s;\n}\n.habit-card:hover { background: color-mix(in srgb, var(--ink) 2%, transparent); }\n.habit-name {\n  display: grid;\n  grid-template-columns: 38px minmax(0,1fr);\n  grid-template-rows: auto auto;\n  align-items: center;\n  gap: 5px 10px;\n  min-width: 0;\n  padding: 10px 8px 10px 0;\n  border: 0;\n  border-left: 3px solid var(--tint);\n}\n.habit-name > .drag-handle {\n  grid-column: 1;\n  grid-row: 1 / span 2;\n  width: 34px;\n  min-width: 34px;\n  min-height: 38px;\n}\n.habit-name-info {\n  display: grid;\n  grid-column: 2;\n  grid-row: 1;\n  gap: 2px;\n  min-width: 0;\n}\n.habit-name-info strong {\n  min-width: 0;\n  overflow-wrap: anywhere;\n  font-size: .9rem;\n  line-height: 1.3;\n}\n.habit-name-info small { color: var(--ink-2); font-size: .76rem; }\n.habit-name .habit-actions {\n  grid-column: 2;\n  grid-row: 2;\n  width: auto;\n  margin: 2px 0 0;\n  gap: 5px;\n}\n.habit-name .habit-actions .btn {\n  min-height: 30px;\n  padding: 4px 8px;\n  font-size: .73rem;\n}\n.habit-week-days .cell { min-height: 52px; }\n.habit-week-days .bubble { width: 28px; height: 28px; }\n.habit-week-days .streak { font-size: .82rem; text-align: center; }\n.page-explainer {\n  max-width: 88ch;\n  margin: -10px 0 20px;\n  color: var(--ink-2);\n  font-size: .9rem;\n  line-height: 1.5;\n}\n.page-explainer strong { color: var(--ink); }\n\n/* Metas: cada resultado é um cartão; as tarefas ficam dentro dele. */\n.concept-guide {\n  display: grid;\n  grid-template-columns: repeat(3, minmax(0,1fr));\n  gap: 0;\n  margin: 0 0 22px;\n  padding: 13px 0;\n  border-top: 1px solid var(--line);\n  border-bottom: 1px solid var(--line);\n}\n.concept-guide > div {\n  min-width: 0;\n  padding: 3px 18px;\n  border-right: 1px solid var(--line);\n}\n.concept-guide > div:first-child { padding-left: 0; }\n.concept-guide > div:last-child { padding-right: 0; border-right: 0; }\n.concept-guide strong { display: block; margin-bottom: 3px; font-size: .9rem; }\n.concept-guide p { margin: 0; color: var(--ink-2); font-size: .82rem; line-height: 1.45; }\n.goal-category {\n  margin: 0 0 27px;\n  padding: 0;\n  border: 0;\n}\n.goal-category > h2 {\n  margin: 0 0 12px;\n  padding-left: 11px;\n  border-left: 3px solid var(--tint);\n  font-size: 1.05rem;\n}\n.goal-list {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(min(100%, 390px), 1fr));\n  align-items: start;\n  gap: 14px;\n}\n.goal-card {\n  display: grid;\n  gap: 11px;\n  min-width: 0;\n  padding: 17px;\n  border: 1px solid var(--line);\n  border-top: 3px solid var(--goal-tint);\n  border-radius: 12px;\n  background: var(--surface);\n}\n.goal-head {\n  display: flex;\n  align-items: flex-start;\n  justify-content: space-between;\n  gap: 10px;\n  min-width: 0;\n}\n.goal-title-wrap { display: grid; gap: 5px; min-width: 0; }\n.goal-title-wrap h3 {\n  display: flex;\n  align-items: flex-start;\n  gap: 8px;\n  min-width: 0;\n  margin: 0;\n  font-size: 1rem;\n  line-height: 1.35;\n}\n.goal-title-wrap h3 > span { min-width: 0; overflow-wrap: anywhere; }\n.goal-title-wrap .late,\n.goal-title-wrap .muted { font-size: .76rem; line-height: 1.35; }\n.goal-head > .btn { flex: 0 0 auto; margin: 0; }\n.goal-measure,\n.goal-notes {\n  margin: 0;\n  color: var(--ink-2);\n  font-size: .84rem;\n  line-height: 1.45;\n  overflow-wrap: anywhere;\n}\n.goal-measure strong { color: var(--ink); }\n.goal-progress { display: flex; align-items: center; gap: 10px; margin: 0; }\n.goal-progress .bar { min-width: 40px; }\n.goal-progress .pct { min-width: auto; white-space: nowrap; font-size: .78rem; }\n.goal-task-heading { display: flex; align-items: center; justify-content: space-between; gap: 10px; }\n.goal-task-heading strong { font-size: .84rem; }\n.goal-no-tasks { margin: 0; font-size: .82rem; }\n.goal-card .rows { margin: 0; }\n.goal-card .goal-add-task { justify-self: start; margin: 0; }\n.loose-tasks-section {\n  min-width: 0;\n  margin: 28px 0 0;\n  padding: 18px;\n  border: 1px solid var(--line);\n  border-radius: 12px;\n  background: var(--surface);\n}\n.loose-tasks-heading {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 14px;\n  margin-bottom: 13px;\n}\n.loose-tasks-heading h2 { margin: 0 0 3px; font-size: 1.08rem; }\n.loose-tasks-heading p { margin: 0; font-size: .82rem; }\n.loose-tasks-section .rows { margin: 0; }\n.task-row {\n  display: grid;\n  grid-template-columns: 36px 32px minmax(0,1fr) auto auto;\n  align-items: center;\n  gap: 8px;\n  min-width: 0;\n  padding: 9px 2px;\n}\n.task-row .task-title { min-width: 0; overflow-wrap: anywhere; line-height: 1.35; }\n.task-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; min-width: 0; }\n.task-meta .time,\n.task-meta .late { white-space: nowrap; font-size: .76rem; }\n.task-meta .chip { white-space: nowrap; }\n.task-actions { display: flex; align-items: center; justify-content: flex-end; gap: 5px; min-width: 0; }\n.task-actions .btn { min-height: 34px; margin: 0; }\n\n/* Contagem: configuração e sessão ativa têm layouts separados. */\n.timer-setup { display: grid; gap: 14px; }\n.timer-config-grid {\n  display: grid;\n  grid-template-columns: minmax(150px,.85fr) minmax(210px,1.3fr) minmax(160px,.9fr) minmax(130px,.65fr);\n  align-items: end;\n  gap: 11px;\n}\n.timer-config-field { display: grid; align-content: start; gap: 6px; min-width: 0; }\n.timer-config-field > span { color: var(--ink-2); font-size: .78rem; font-weight: 650; }\n.timer-config-field input,\n.timer-config-field select { width: 100%; min-width: 0; min-height: 46px; }\n.timer-setup-footer {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 16px;\n  padding-top: 12px;\n  border-top: 1px solid var(--line);\n}\n.timer-setup-footer p { max-width: 62ch; margin: 0; font-size: .83rem; }\n.timer-setup-footer .btn { flex: 0 0 auto; }\n.timer-active {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 18px;\n  padding-top: 15px;\n  border-top: 1px solid var(--line);\n}\n.timer-active-readout { display: grid; gap: 5px; min-width: 0; }\n.timer-active-readout .clock { font-size: clamp(2.1rem, 5vw, 3rem); }\n.timer-active-readout p { margin: 0; overflow-wrap: anywhere; }\n.timer-mode-note { color: var(--ink-2); font-size: .78rem; }\n.timer-active-actions { display: flex; flex: 0 0 auto; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }\n.timer-active-actions .btn { min-height: 44px; }\n\n/* Metas e hábitos em ecrãs menores: cartões em largura total e sem overflow. */\n@media (max-width: 980px) {\n  .goal-list { grid-template-columns: minmax(0,1fr); }\n}\n@media (max-width: 820px) {\n  .habit-table-head {\n    grid-template-columns: minmax(0,1fr);\n    padding: 0 6px 8px;\n  }\n  .habit-head-label { display: none; }\n  .habit-week-head,\n  .habit-week-days { grid-template-columns: repeat(7,minmax(0,1fr)) 34px; gap: 1px; }\n  .habit-week-head .dayhead { padding: 4px 0; }\n  .habit-week-head .dayhead b { font-size: .7rem; }\n  .habit-week-head .dayhead small { font-size: .65rem; }\n  .habit-card {\n    grid-template-columns: minmax(0,1fr);\n    gap: 5px;\n    margin: 9px 0;\n    padding: 10px 9px 7px;\n    border: 1px solid var(--line);\n    border-left: 3px solid var(--tint);\n    border-radius: 11px;\n    background: var(--surface);\n  }\n  .habit-card:hover { background: var(--surface); }\n  .habit-name {\n    grid-template-columns: 34px minmax(0,1fr);\n    grid-template-rows: auto auto;\n    gap: 4px 8px;\n    padding: 0 0 8px;\n    border: 0;\n    border-bottom: 1px solid var(--line);\n  }\n  .habit-name > .drag-handle {\n    grid-column: 1;\n    grid-row: 1 / span 2;\n    width: 32px;\n    min-width: 32px;\n    min-height: 36px;\n  }\n  .habit-name-info { grid-column: 2; grid-row: 1; }\n  .habit-name-info strong { font-size: .88rem; }\n  .habit-name .habit-actions {\n    grid-column: 2;\n    grid-row: 2;\n    width: auto;\n    margin: 0;\n    gap: 5px;\n  }\n  .habit-name .habit-actions .btn { min-height: 29px; padding: 4px 8px; }\n  .habit-week-days .cell { min-height: 38px; }\n  .habit-week-days .bubble { width: 24px; height: 24px; }\n  .habit-week-days .streak { font-size: .75rem; }\n  .page-explainer { margin: -7px 0 17px; font-size: .85rem; }\n  .concept-guide { grid-template-columns: minmax(0,1fr); margin-bottom: 17px; padding: 0; border: 1px solid var(--line); border-radius: 11px; }\n  .concept-guide > div,\n  .concept-guide > div:first-child,\n  .concept-guide > div:last-child {\n    padding: 10px 13px;\n    border-right: 0;\n    border-bottom: 1px solid var(--line);\n  }\n  .concept-guide > div:last-child { border-bottom: 0; }\n  .goal-card { padding: 15px; }\n  .goal-head { flex-wrap: wrap; align-items: flex-start; }\n  .goal-head > .btn { margin-left: auto; }\n  .task-row {\n    grid-template-columns: 34px 30px minmax(0,1fr);\n    gap: 6px;\n    padding: 10px 1px;\n  }\n  .task-row .task-title { grid-column: 3; }\n  .task-row .task-meta { grid-column: 3; grid-row: 2; }\n  .task-row .task-actions { grid-column: 3; grid-row: 3; justify-content: flex-start; }\n  .task-row .task-actions .btn { min-height: 36px; }\n  .loose-tasks-section { padding: 14px; }\n  .loose-tasks-heading { align-items: flex-start; flex-direction: column; }\n  .loose-tasks-heading > .btn { width: 100%; }\n  .timer-config-grid { grid-template-columns: repeat(2,minmax(0,1fr)); }\n  .timer-active { align-items: stretch; flex-direction: column; gap: 14px; }\n  .timer-active-actions { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); }\n  .timer-active-actions .btn { width: 100%; min-width: 0; }\n}\n@media (max-width: 520px) {\n  .timer-config-grid { grid-template-columns: minmax(0,1fr); }\n  .timer-setup-footer { align-items: stretch; flex-direction: column; gap: 10px; }\n  .timer-setup-footer .btn { width: 100%; }\n  .timer-active-actions { grid-template-columns: minmax(0,1fr); }\n  .timer-active-readout .clock { font-size: 2.25rem; }\n  .goal-title-wrap h3 { font-size: .95rem; }\n  .goal-head > .btn { min-height: 38px; }\n  .goal-progress { gap: 8px; }\n  .goal-progress .pct { font-size: .72rem; }\n  .task-row .task-meta .chip { font-size: .7rem; }\n}\n@media (max-width: 360px) {\n  .habit-card { padding-inline: 7px; }\n  .habit-week-head,\n  .habit-week-days { grid-template-columns: repeat(7,minmax(0,1fr)) 29px; }\n  .habit-week-head .dayhead b { font-size: .65rem; }\n  .habit-week-days .bubble { width: 21px; height: 21px; }\n  .task-row { grid-template-columns: 30px 27px minmax(0,1fr); gap: 5px; }\n}\n\n.timer-duration-field[hidden] { display: none; }\n\n\n/* Reordenação: item elevado, vizinhos deslizando e pouso suave. */\n.drag-handle {\n  position: relative;\n  z-index: 1;\n  transition:\n    color 150ms ease,\n    background-color 150ms ease,\n    border-color 150ms ease,\n    transform 150ms cubic-bezier(.2,.75,.25,1),\n    box-shadow 150ms ease;\n  cursor: grab;\n}\n.drag-handle:hover {\n  color: var(--ink);\n  background: var(--control-hover);\n  border-color: var(--line-strong);\n}\n.drag-handle:active {\n  cursor: grabbing;\n  transform: scale(.94);\n}\n.drag-handle[aria-grabbed=\"true\"] {\n  color: var(--paper);\n  background: var(--ink);\n  border-color: var(--ink);\n  box-shadow: 0 3px 10px color-mix(in srgb, var(--ink) 20%, transparent);\n}\n[data-sort-item].is-dragging {\n  position: relative;\n  z-index: 40;\n  opacity: 1 !important;\n  pointer-events: none;\n  transform: translate3d(0,-4px,0) scale(1.012);\n  border-color: var(--line-strong);\n  border-radius: 12px;\n  background: var(--surface);\n  box-shadow:\n    0 14px 30px color-mix(in srgb, var(--ink) 18%, transparent),\n    0 3px 8px color-mix(in srgb, var(--ink) 9%, transparent);\n  transition:\n    transform 130ms cubic-bezier(.2,.75,.25,1),\n    box-shadow 130ms ease,\n    border-color 130ms ease;\n  will-change: transform, box-shadow;\n}\n[data-sort-item].is-dragging .drag-handle {\n  color: var(--paper);\n  background: var(--ink);\n  border-color: var(--ink);\n  cursor: grabbing;\n}\n[data-sort-item].is-settling {\n  animation: sort-settle 210ms cubic-bezier(.2,.75,.25,1) both;\n}\n@keyframes sort-settle {\n  0% {\n    transform: translate3d(0,-3px,0) scale(1.008);\n    box-shadow: 0 10px 22px color-mix(in srgb, var(--ink) 13%, transparent);\n  }\n  65% { transform: translate3d(0,1px,0) scale(.998); }\n  100% { transform: translate3d(0,0,0) scale(1); box-shadow: none; }\n}\n@media (hover: none) {\n  .drag-handle { min-width: 42px; min-height: 44px; }\n  [data-sort-item].is-dragging {\n    transform: translate3d(0,-3px,0) scale(1.006);\n    box-shadow: 0 10px 22px color-mix(in srgb, var(--ink) 17%, transparent);\n  }\n}\n@media (prefers-reduced-motion: reduce) {\n  .drag-handle, [data-sort-item].is-dragging { transition: none !important; }\n  [data-sort-item].is-settling { animation: none !important; }\n}\n\n\n/* Indicador claro de destino durante uma reordenação de vários itens. */\n.sort-ghost {\n  opacity: .98;\n  border-color: var(--line-strong) !important;\n  background: var(--surface) !important;\n  box-shadow:\n    0 18px 38px color-mix(in srgb, var(--ink) 22%, transparent),\n    0 4px 12px color-mix(in srgb, var(--ink) 10%, transparent);\n  transform: scale(1.012);\n  pointer-events: none !important;\n}\n.sort-ghost * { pointer-events: none !important; }\n.sort-placeholder {\n  opacity: .62 !important;\n  border: 2px dashed var(--line-strong) !important;\n  border-radius: 12px;\n  background: color-mix(in srgb, var(--ink) 4%, var(--surface)) !important;\n  box-shadow: none !important;\n  transition:\n    height 150ms cubic-bezier(.2,.75,.25,1),\n    background-color 150ms ease,\n    border-color 150ms ease;\n}\n\n\n/* Central: alinhamento consistente dos atalhos e novas abas espirituais. */\n.central-start-panel {\n  display: grid;\n  align-items: stretch;\n  gap: 14px;\n}\n.central-quick-actions {\n  display: grid;\n  grid-template-columns: repeat(4, minmax(0, 1fr));\n  width: 100%;\n  gap: 8px;\n}\n.central-quick-actions .btn {\n  display: flex;\n  width: 100%;\n  min-width: 0;\n  min-height: 44px;\n  padding: 8px 9px;\n  white-space: normal;\n  text-align: center;\n  line-height: 1.25;\n}\n.youtube-tab { min-width: 0; }\n.youtube-tab-actions {\n  display: flex;\n  flex: 0 0 auto;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: flex-end;\n  gap: 8px;\n}\n.youtube-status { max-width: none; min-height: 1.5em; font-size: .84rem; }\n.youtube-video-grid {\n  display: grid;\n  grid-template-columns: repeat(3, minmax(0, 1fr));\n  align-items: start;\n  gap: 14px;\n}\n.youtube-video-card {\n  display: grid;\n  min-width: 0;\n  overflow: hidden;\n  border: 1px solid var(--line);\n  border-radius: 12px;\n  background: var(--surface);\n  color: var(--ink);\n  text-decoration: none;\n  transition: border-color 150ms ease, transform 150ms ease;\n}\n.youtube-video-card:hover {\n  border-color: var(--line-strong);\n  transform: translateY(-2px);\n}\n.youtube-video-thumb-wrap {\n  position: relative;\n  overflow: hidden;\n  aspect-ratio: 16 / 9;\n  background: var(--line);\n}\n.youtube-video-thumb {\n  display: block;\n  width: 100%;\n  height: 100%;\n  object-fit: cover;\n}\n.youtube-play-mark {\n  position: absolute;\n  inset: 50% auto auto 50%;\n  display: grid;\n  width: 46px;\n  height: 32px;\n  place-items: center;\n  padding-left: 2px;\n  border-radius: 9px;\n  color: white;\n  background: rgba(0,0,0,.72);\n  transform: translate(-50%, -50%);\n}\n.youtube-video-info {\n  display: grid;\n  align-content: start;\n  gap: 5px;\n  padding: 12px;\n}\n.youtube-video-info strong {\n  display: -webkit-box;\n  overflow: hidden;\n  font-size: .9rem;\n  line-height: 1.35;\n  overflow-wrap: anywhere;\n  -webkit-box-orient: vertical;\n  -webkit-line-clamp: 3;\n}\n.youtube-video-info .small-text { font-size: .76rem; }\n.youtube-channel-section {\n  display: grid;\n  gap: 9px;\n  margin-top: 8px;\n  padding-top: 17px;\n  border-top: 1px solid var(--line);\n}\n.youtube-channel-section .central-section-heading { margin: 0; }\n.youtube-channel-section .central-section-heading h3 { font-size: .95rem; }\n.youtube-channel-list {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n  gap: 8px;\n}\n.youtube-channel-row {\n  display: flex;\n  min-width: 0;\n  min-height: 48px;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  padding: 7px 9px;\n  border: 1px solid var(--line);\n  border-radius: 10px;\n  background: var(--surface);\n  font-size: .82rem;\n}\n.youtube-channel-row > span {\n  min-width: 0;\n  overflow-wrap: anywhere;\n}\n.youtube-channel-row .btn { flex: 0 0 auto; }\n.readings-tab { max-width: 760px; }\n.readings-tab > div:first-child h2 { margin: 0 0 4px; }\n.readings-card {\n  padding: clamp(18px, 3vw, 28px);\n  border: 1px solid var(--line);\n  border-left: 4px solid var(--c-espiritual);\n  border-radius: 13px;\n  background: var(--surface);\n}\n.readings-card-copy { display: grid; justify-items: start; gap: 11px; }\n.readings-card-copy h3 { font-size: 1.25rem; }\n.readings-card-copy p { max-width: 65ch; color: var(--ink-2); line-height: 1.55; }\n.readings-card-copy .btn { margin-top: 4px; }\n\n@media (max-width: 1000px) {\n  .central-quick-actions { grid-template-columns: repeat(2, minmax(0, 1fr)); }\n  .youtube-video-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }\n}\n@media (max-width: 820px) {\n  .central-start-panel { gap: 12px; }\n  .central-quick-actions { grid-template-columns: repeat(2, minmax(0, 1fr)); }\n  .youtube-tab-heading { align-items: stretch; flex-direction: column; }\n  .youtube-tab-actions { justify-content: flex-start; }\n  .youtube-channel-list { grid-template-columns: minmax(0, 1fr); }\n}\n@media (max-width: 520px) {\n  .central-quick-actions { grid-template-columns: minmax(0, 1fr); }\n  .central-quick-actions .btn { justify-content: center; }\n  .youtube-video-grid { grid-template-columns: minmax(0, 1fr); }\n  .youtube-tab-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }\n  .youtube-tab-actions .btn { width: 100%; min-width: 0; }\n}\n\n@media (max-width: 820px) {\n  .youtube-tab .central-tab-heading {\n    align-items: stretch;\n    flex-direction: column;\n  }\n}\n";
const INLINE_SW = "// Mantém o Rotinas disponível offline e recebe cliques nas notificações.\n// Os dados em si ficam no IndexedDB (veja js/db.js); a API nunca passa por aqui.\nconst CACHE = 'rotinas-v26';\nconst SHELL = ['/', '/index.html', '/styles.css', '/manifest.webmanifest', '/icon.svg', '/fonts/bricolage.woff2'];\n\nself.addEventListener('install', (event) => {\n  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));\n});\n\nself.addEventListener('activate', (event) => {\n  event.waitUntil(\n    caches\n      .keys()\n      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))\n      .then(() => self.clients.claim()),\n  );\n});\n\nself.addEventListener('fetch', (event) => {\n  const req = event.request;\n  const url = new URL(req.url);\n  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;\n\n  // Navegações sempre tentam a rede primeiro: evita servir uma página inicial antiga\n  // que possa ter sido armazenada com cabeçalhos incorretos. O cache é fallback offline.\n  if (req.mode === 'navigate') {\n    event.respondWith(\n      caches.open(CACHE).then(async (cache) => {\n        try {\n          const res = await fetch(req, { cache: 'no-store' });\n          const type = res.headers.get('content-type') || '';\n          const disposition = res.headers.get('content-disposition') || '';\n          if (res.ok && type.includes('text/html') && !disposition.toLowerCase().includes('attachment')) {\n            await cache.put('/index.html', res.clone());\n          }\n          return res;\n        } catch {\n          return (await cache.match('/index.html')) || Response.error();\n        }\n      }),\n    );\n    return;\n  }\n\n  event.respondWith(\n    caches.open(CACHE).then(async (cache) => {\n      const cached = await cache.match(req, { ignoreSearch: true });\n      if (cached) return cached;\n      const res = await fetch(req);\n      if (res.ok) await cache.put(req, res.clone());\n      return res;\n    }),\n  );\n});\n\n\nself.addEventListener('push', (event) => {\n  let payload = {};\n  try { payload = event.data ? event.data.json() : {}; } catch { payload = { body: event.data?.text() || '' }; }\n  event.waitUntil(self.registration.showNotification(payload.title || 'Rotinas', {\n    body: payload.body || 'Você tem um lembrete.',\n    icon: '/icon-192.png',\n    badge: '/icon-192.png',\n    tag: payload.tag || undefined,\n    renotify: false,\n    requireInteraction: true,\n    vibrate: [200, 100, 200],\n    data: { url: payload.url || '/#/inicio' },\n  }));\n});\n\nself.addEventListener('notificationclick', (event) => {\n  event.notification.close();\n  const url = event.notification.data?.url || '/#/inicio';\n  event.waitUntil((async () => {\n    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });\n    for (const client of windows) {\n      if ('focus' in client) {\n        await client.focus();\n        if ('navigate' in client) await client.navigate(url);\n        return;\n      }\n    }\n    if (self.clients.openWindow) await self.clients.openWindow(new URL(url, self.location.origin).href);\n  })());\n});\n";

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(sendDueReminders(env).catch((error) => console.error('Erro no agendador de notificações:', error)));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if ((url.pathname === '/styles.css' || url.pathname === '/sw.js') && (request.method === 'GET' || request.method === 'HEAD')) {
      const isStyles = url.pathname === '/styles.css';
      return new Response(request.method === 'HEAD' ? null : (isStyles ? INLINE_STYLES : INLINE_SW), {
        headers: {
          'Content-Type': isStyles ? 'text/css; charset=utf-8' : 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          'X-Content-Type-Options': 'nosniff',
          ...(isStyles ? {} : { 'Service-Worker-Allowed': '/' }),
        },
      });
    }
    if (!url.pathname.startsWith('/api/')) {
      // A raiz deve entregar o documento HTML explicitamente, nunca um asset binário.
      const assetRequest = url.pathname === '/' && (request.method === 'GET' || request.method === 'HEAD')
        ? new Request(new URL('/index.html', url), request)
        : request;
      const response = await env.ASSETS.fetch(assetRequest);
      const headers = new Headers(response.headers);
      // Alguns fallbacks de assets podem sinalizar download; o painel é sempre conteúdo inline.
      headers.delete('Content-Disposition');
      headers.set('Content-Security-Policy', "default-src 'self'; img-src 'self' data: https://i.ytimg.com https://yt3.ggpht.com https://yt3.googleusercontent.com; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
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
