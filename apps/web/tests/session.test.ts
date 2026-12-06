// Pruebas de la sesión de la SPA (Auth v2, QA F-13 / N16) sin dependencias nuevas:
//   npm --prefix apps/web test   (node --test con eliminación de tipos de Node 22)
// Simulan la API con un fetch falso que reproduce la rotación del refresh y la caducidad del
// access token. Playwright no está instalado en el proyecto; la prueba en navegador queda pendiente.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { authGuard } from '../src/router/guard.ts';
import { ApiError, REFRESH_LOCK_NAME, Session } from '../src/services/session.ts';

const API = 'https://app.pettag.test/api/v1';

interface Call {
  path: string;
  method: string;
  auth: string | null;
  credentials?: RequestCredentials;
}

/** API falsa: cookie de refresh rotatoria (una sola válida) y access tokens que se pueden caducar. */
function fakeApi() {
  let n = 0;
  let cookie: string | null = null; // la "cookie HttpOnly" del navegador
  const validRefresh = new Set<string>();
  const validAccess = new Set<string>();
  const calls: Call[] = [];
  let refreshDelay = 0;
  let networkDown = false;

  const issue = () => {
    n += 1;
    const access = `access-${n}`;
    const refresh = `refresh-${n}`;
    validAccess.add(access);
    validRefresh.clear();
    validRefresh.add(refresh);
    cookie = refresh;
    return { user: { id: 'u1', email: 'ana@example.test', status: 'ACTIVE' }, accessToken: access, expiresIn: 900 };
  };
  const json = (status: number, body?: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  const fetchFn = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const path = String(input).slice(API.length);
    const auth = new Headers(init.headers).get('Authorization');
    const method = init.method ?? 'GET';
    calls.push({ path, method, auth, credentials: init.credentials });
    if (networkDown) throw new TypeError('Failed to fetch');
    const sentCookie = init.credentials === 'include' ? cookie : null;
    switch (`${method} ${path}`) {
      case 'POST /auth/login':
        return json(201, issue());
      case 'POST /auth/refresh': {
        if (refreshDelay) await new Promise((r) => setTimeout(r, refreshDelay));
        if (!sentCookie || !validRefresh.has(sentCookie)) {
          return json(401, { code: 'INVALID_REFRESH_TOKEN', message: 'Invalid or expired session' });
        }
        return json(200, issue());
      }
      case 'POST /auth/logout':
        validRefresh.clear();
        validAccess.clear();
        cookie = null;
        return new Response(null, { status: 204 });
      default: {
        const token = auth?.replace(/^Bearer /, '');
        if (!token || !validAccess.has(token)) {
          return json(401, { code: 'UNAUTHORIZED', message: 'Unauthorized' });
        }
        return json(200, [{ id: 'p1', name: 'Toby' }]);
      }
    }
  }) as typeof fetch;

  return {
    fetchFn,
    calls,
    /** Caducan todos los access tokens emitidos (pasan los 15 min). */
    expireAccess: () => validAccess.clear(),
    /** El servidor revoca la sesión (logout en otro dispositivo, reutilización, baja...). */
    revokeAll: () => {
      validAccess.clear();
      validRefresh.clear();
    },
    setRefreshDelay: (ms: number) => (refreshDelay = ms),
    setNetworkDown: (down: boolean) => (networkDown = down),
    count: (path: string) => calls.filter((c) => c.path === path).length,
    get cookie() {
      return cookie;
    },
  };
}

async function loggedIn(server = fakeApi(), lock?: ConstructorParameters<typeof Session>[0]['lock']) {
  const session = new Session({ apiUrl: API, fetch: server.fetchFn, lock });
  const res = await session.request<{ accessToken: string; user: never; expiresIn: number }>(
    '/auth/login',
    { method: 'POST', body: JSON.stringify({ email: 'a', password: 'b' }) },
  );
  session.accept(res);
  return { session, server };
}

describe('Session (SPA, Auth v2)', () => {
  it('el access token vive solo en memoria: el módulo no usa localStorage ni sessionStorage', async () => {
    const { readFile } = await import('node:fs/promises');
    const code = await readFile(new URL('../src/services/session.ts', import.meta.url), 'utf8');
    const api = await readFile(new URL('../src/services/api.ts', import.meta.url), 'utf8');
    for (const src of [code.replace(/^\s*\/\/.*$/gm, ''), api]) {
      assert.doesNotMatch(src, /localStorage|sessionStorage|document\.cookie/);
    }
  });

  it('refresco silencioso al cargar: restore() recupera la sesión con la cookie, una sola vez', async () => {
    const server = fakeApi();
    await loggedIn(server); // deja la cookie en el "navegador"
    const reloaded = new Session({ apiUrl: API, fetch: server.fetchFn }); // recarga: memoria vacía
    assert.equal(reloaded.isAuthenticated, false);
    const [a, b] = await Promise.all([reloaded.restore(), reloaded.restore()]);
    assert.equal(a && b, true);
    assert.equal(server.count('/auth/refresh'), 1);
    assert.equal(reloaded.currentUser?.email, 'ana@example.test');
    assert.deepEqual(await reloaded.request('/pets'), [{ id: 'p1', name: 'Toby' }]);
  });

  it('sin cookie válida, restore() da false sin lanzar ni avisar de caducidad', async () => {
    const server = fakeApi();
    const s = new Session({ apiUrl: API, fetch: server.fetchFn });
    let expired = 0;
    s.onExpired(() => expired++);
    assert.equal(await s.restore(), false);
    assert.equal(s.isAuthenticated, false);
    assert.equal(expired, 0);
  });

  it('sobrevive a la caducidad del access token: 401 → refresh → repite la petición', async () => {
    const { session, server } = await loggedIn();
    for (let i = 0; i < 3; i++) {
      server.expireAccess();
      const before = session.token;
      assert.deepEqual(await session.request('/pets'), [{ id: 'p1', name: 'Toby' }]);
      assert.notEqual(session.token, before);
    }
    assert.equal(server.count('/auth/refresh'), 3);
    // La repetición lleva el token nuevo.
    const last = server.calls.filter((c) => c.path === '/pets').at(-1)!;
    assert.equal(last.auth, `Bearer ${session.token}`);
  });

  it('varios 401 a la vez provocan un único refresh (no se presenta dos veces el mismo refresh)', async () => {
    const { session, server } = await loggedIn();
    server.expireAccess();
    server.setRefreshDelay(20);
    const results = await Promise.all([session.request('/pets'), session.request('/pets'), session.request('/pets')]);
    assert.equal(results.length, 3);
    assert.equal(server.count('/auth/refresh'), 1);
  });

  it('el refresh se serializa con navigator.locks (exclusivo, mismo nombre en todas las pestañas)', async () => {
    const names: string[] = [];
    let held = false;
    const lock = async <T>(name: string, fn: () => Promise<T>) => {
      names.push(name);
      while (held) await new Promise((r) => setTimeout(r, 1));
      held = true;
      try {
        return await fn();
      } finally {
        held = false;
      }
    };
    const server = fakeApi();
    const tabA = await loggedIn(server, lock);
    // Segunda pestaña: comparte la cookie (mismo navegador) pero no la memoria.
    const tabB = new Session({ apiUrl: API, fetch: server.fetchFn, lock });
    server.setRefreshDelay(10);
    server.expireAccess();
    const [a, b] = await Promise.all([tabA.session.refresh(), tabB.restore()]);
    // Serializadas, la segunda usa la cookie ya rotada por la primera: las dos ganan.
    assert.equal(a, true);
    assert.equal(b, true);
    assert.deepEqual(names, [REFRESH_LOCK_NAME, REFRESH_LOCK_NAME]);
  });

  it('si el refresh falla: limpia la sesión, avisa (→ /login) y lanza ApiError 401', async () => {
    const { session, server } = await loggedIn();
    let expired = 0;
    session.onExpired(() => expired++);
    server.revokeAll();
    await assert.rejects(session.request('/pets'), (e: unknown) => e instanceof ApiError && e.status === 401);
    assert.equal(session.isAuthenticated, false);
    assert.equal(session.currentUser, null);
    assert.equal(expired, 1);
  });

  it('si tras renovar la API vuelve a dar 401, también se limpia y se avisa (sin bucles)', async () => {
    const server = fakeApi();
    const { session } = await loggedIn(server);
    let expired = 0;
    session.onExpired(() => expired++);
    // Cada access token caduca nada más emitirse.
    const origFetch = server.fetchFn;
    const s2 = new Session({
      apiUrl: API,
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const r = await origFetch(input, init);
        if (String(input).endsWith('/auth/refresh')) server.expireAccess();
        return r;
      }) as typeof fetch,
    });
    s2.onExpired(() => expired++);
    session.clear();
    await s2.restore();
    await assert.rejects(s2.request('/pets'), ApiError);
    assert.equal(s2.isAuthenticated, false);
    assert.equal(expired, 1);
    assert.equal(server.count('/auth/refresh'), 2); // restore + un único reintento
  });

  it('un 401 de /auth/login no intenta refresh (credenciales malas no son sesión caducada)', async () => {
    const server = fakeApi();
    const fetch401 = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/auth/login')) {
        return new Response(JSON.stringify({ code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' }), { status: 401 });
      }
      return server.fetchFn(input, init);
    }) as typeof fetch;
    const s = new Session({ apiUrl: API, fetch: fetch401 });
    await assert.rejects(s.request('/auth/login', { method: 'POST', body: '{}' }), (e: unknown) =>
      e instanceof ApiError && e.code === 'INVALID_CREDENTIALS' && e.message === 'Invalid credentials',
    );
    assert.equal(server.count('/auth/refresh'), 0);
  });

  it('la cookie solo se envía a /auth/* (credentials include); el resto va sin ella', async () => {
    const { session, server } = await loggedIn();
    await session.request('/pets');
    const byPath = (p: string) => server.calls.filter((c) => c.path === p);
    assert.ok(byPath('/auth/login').every((c) => c.credentials === 'include'));
    assert.ok(byPath('/pets').every((c) => c.credentials === 'same-origin'));
    server.expireAccess();
    await session.request('/pets');
    assert.ok(byPath('/auth/refresh').every((c) => c.credentials === 'include' && c.auth !== undefined));
  });

  it('logout: POST /auth/logout con la cookie, sesión borrada; una recarga ya no la recupera', async () => {
    const { session, server } = await loggedIn();
    await session.logout();
    assert.equal(session.isAuthenticated, false);
    const call = server.calls.find((c) => c.path === '/auth/logout')!;
    assert.equal(call.method, 'POST');
    assert.equal(call.credentials, 'include');
    assert.equal(await session.restore(), false);
    const reloaded = new Session({ apiUrl: API, fetch: server.fetchFn });
    assert.equal(await reloaded.restore(), false);
  });

  it('logout sin red: la sesión en memoria se cierra igual', async () => {
    const { session, server } = await loggedIn();
    server.setNetworkDown(true);
    await session.logout();
    assert.equal(session.isAuthenticated, false);
  });

  it('un fallo de red en el refresh no lanza: devuelve false', async () => {
    const { session, server } = await loggedIn();
    server.setNetworkDown(true);
    assert.equal(await session.refresh(), false);
  });

  it('QA N-05: tras recargar (restore), revocar la familia y caducar el access, «Agregar» lleva a /login?redirect=/pets', async () => {
    const server = fakeApi();
    // 1) Login en una pestaña.
    const { session: first } = await loggedIn(server);
    assert.equal(first.isAuthenticated, true);
    // 2) Recarga: sesión nueva en memoria que se recupera con la cookie (guard de /pets).
    const tab = new Session({ apiUrl: API, fetch: server.fetchFn });
    const pets = { fullPath: '/pets', meta: { requiresAuth: true } };
    assert.equal(await authGuard(tab, pets), undefined);
    assert.equal(tab.isAuthenticated, true);
    // 3) La familia se revoca (logout en otra pestaña) y 4) el access token caduca.
    server.revokeAll();
    server.expireAccess();
    // 5) «Agregar»: POST /pets → 401 → refresh 401 → onExpired, que en la SPA hace
    //    router.replace('/login?redirect=/pets'); el guard decide esa navegación.
    const navigations: unknown[] = [];
    tab.onExpired(() => navigations.push('expired'));
    await assert.rejects(
      tab.request('/pets', { method: 'POST', body: JSON.stringify({ name: 'Rex', species: 'dog' }) }),
      (e: unknown) => e instanceof ApiError && e.status === 401,
    );
    assert.deepEqual(navigations, ['expired']);
    const login = { fullPath: '/login?redirect=/pets', meta: { guestOnly: true } };
    // Antes del arreglo restore() seguía dando true y el guard rebotaba a /pets.
    assert.equal(await authGuard(tab, login), undefined);
    assert.equal(await tab.restore(), false);
    // Y si se vuelve a pedir /pets, el guard lleva a /login con el redirect.
    assert.deepEqual(await authGuard(tab, pets), { path: '/login', query: { redirect: '/pets' } });
  });

  it('QA N-05: tras un refresh fallido fuera de request(), restore() tampoco devuelve una sesión antigua', async () => {
    const server = fakeApi();
    const tab = new Session({ apiUrl: API, fetch: server.fetchFn });
    await loggedIn(server);
    assert.equal(await tab.restore(), true);
    server.revokeAll();
    assert.equal(await tab.refresh(), false);
    assert.equal(await tab.restore(), false);
  });
});
