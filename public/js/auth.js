const HEADERS = { 'content-type': 'application/json', 'x-requested-with': 'painel' };

// 'ok' | 'login' | 'offline' | 'error'
export async function checkSession() {
  try {
    const res = await fetch('/api/session', { cache: 'no-store' });
    if (res.ok) return 'ok';
    return res.status === 401 ? 'login' : 'error';
  } catch {
    return 'offline';
  }
}

export async function login(password) {
  try {
    const res = await fetch('/api/login', { method: 'POST', headers: HEADERS, body: JSON.stringify({ password }) });
    if (res.ok) return { ok: true };
    const body = await res.json().catch(() => ({}));
    return { ok: false, error: body.error || 'Não foi possível entrar.' };
  } catch {
    return { ok: false, error: 'Sem conexão. Tente de novo quando a internet voltar.' };
  }
}

export async function logout() {
  try {
    await fetch('/api/logout', { method: 'POST', headers: HEADERS });
  } catch {
    /* sem internet: o cookie expira sozinho */
  }
  localStorage.removeItem('hadSession');
  localStorage.removeItem('rotinas:ui-state');
}

export async function googleConfig() {
  try {
    const res = await fetch('/api/google/config', { cache: 'no-store' });
    if (!res.ok) return { enabled: false };
    return await res.json();
  } catch {
    return { enabled: false };
  }
}

export async function googleLogin(credential) {
  try {
    const res = await fetch('/api/google/login', {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ credential }),
    });
    if (res.ok) return { ok: true };
    const body = await res.json().catch(() => ({}));
    return { ok: false, error: body.error || 'Não foi possível entrar com o Google.' };
  } catch {
    return { ok: false, error: 'Sem conexão. Tente novamente quando a internet voltar.' };
  }
}
