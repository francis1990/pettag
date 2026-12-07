// Sesión de la SPA (Auth v2, QA F-13 / Security N16).
//
// - El access token (JWT de 15 min) vive SOLO en memoria: nunca en localStorage/sessionStorage.
// - El refresh es una cookie HttpOnly (Path=/api/v1/auth) que la SPA no puede leer; se canjea con
//   POST /auth/refresh, que rota la cookie.
// - Refresco silencioso al cargar (restore) y ante un 401 (request reintenta una vez).
// - Los refresh se serializan: dentro de la pestaña con una sola promesa en curso y entre pestañas
//   con navigator.locks. Así dos pestañas no presentan a la vez el mismo refresh (el servidor
//   rechazaría a la perdedora con 401; pasados 15 s, o si el sucesor ya se usó, lo trataría como
//   reutilización y revocaría la familia).
// - Si el refresh falla, se limpia la sesión y se avisa (onExpired), que lleva a /login.
//
// Sin dependencias de Vue ni de Vite para poder probarlo con `node --test`.

export interface SessionUser {
  id: string;
  email: string;
  status: string;
}

export interface AuthResponse {
  user: SessionUser;
  accessToken: string;
  expiresIn: number;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

type LockRunner = <T>(name: string, fn: () => Promise<T>) => Promise<T>;

export interface SessionOptions {
  apiUrl: string;
  fetch?: typeof fetch;
  /** Exclusión entre pestañas; por defecto navigator.locks si existe. */
  lock?: LockRunner;
}

export const REFRESH_LOCK_NAME = 'pettag-auth-refresh';

function defaultLock(): LockRunner | undefined {
  const locks = (globalThis as { navigator?: { locks?: LockManager } }).navigator?.locks;
  if (!locks) return undefined;
  // request() resuelve con lo que devuelve fn (ya desenvuelto); el tipo de lib.dom lo anida.
  return <T>(name: string, fn: () => Promise<T>) =>
    locks.request(name, { mode: 'exclusive' }, fn) as unknown as Promise<T>;
}

export class Session {
  private accessToken: string | null = null;
  private user: SessionUser | null = null;
  private refreshing: Promise<boolean> | null = null;
  private restored: Promise<boolean> | null = null;
  private readonly apiUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly lock?: LockRunner;
  private readonly expiredListeners = new Set<() => void>();

  constructor(options: SessionOptions) {
    this.apiUrl = options.apiUrl.replace(/\/+$/, '');
    this.fetchFn = options.fetch ?? ((...args) => globalThis.fetch(...args));
    this.lock = options.lock ?? defaultLock();
  }

  get isAuthenticated(): boolean {
    return this.accessToken !== null;
  }

  get currentUser(): SessionUser | null {
    return this.user;
  }

  /** Para tests y diagnóstico; la SPA no lo necesita fuera de este módulo. */
  get token(): string | null {
    return this.accessToken;
  }

  /** Registra un aviso para cuando la sesión caduca sin poder renovarse. Devuelve cómo quitarlo. */
  onExpired(listener: () => void): () => void {
    this.expiredListeners.add(listener);
    return () => this.expiredListeners.delete(listener);
  }

  /** Guarda en memoria la respuesta de login/registro/refresh. */
  accept(auth: AuthResponse): void {
    this.accessToken = auth.accessToken;
    this.user = auth.user;
  }

  /**
   * Borra la sesión en memoria. También fija el resultado de restore() a «sin sesión» (QA N-05):
   * si no, una pestaña que se recuperó con restore() seguiría devolviendo true después de que
   * su refresh dejara de valer, y el guard rebotaría de /login a /pets.
   */
  clear(): void {
    this.accessToken = null;
    this.user = null;
    this.restored = Promise.resolve(false);
  }

  /**
   * Refresco silencioso al cargar la SPA: una sola vez por carga. Devuelve si hay sesión.
   * Un fallo aquí no avisa a onExpired (simplemente no había sesión). Tras clear() (logout,
   * sesión caducada o revocada) devuelve false sin volver a llamar a la API.
   */
  restore(): Promise<boolean> {
    if (this.accessToken) return Promise.resolve(true);
    this.restored ??= this.refresh();
    return this.restored;
  }

  /**
   * Canjea la cookie de refresh por un access token nuevo. Una sola petición en curso por pestaña
   * y, con navigator.locks, una sola a la vez entre pestañas.
   */
  refresh(): Promise<boolean> {
    this.refreshing ??= this.runRefresh().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async runRefresh(): Promise<boolean> {
    const doRefresh = async () => {
      try {
        const res = await this.fetchFn(`${this.apiUrl}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
        });
        if (!res.ok) {
          this.clear();
          return false;
        }
        this.accept((await res.json()) as AuthResponse);
        return true;
      } catch {
        // Red caída: no se borra una sesión que podría seguir siendo válida, pero no hay token.
        return false;
      }
    };
    return this.lock ? this.lock(REFRESH_LOCK_NAME, doRefresh) : doRefresh();
  }

  /** Cierra la sesión en el servidor (revoca la familia y borra la cookie) y en memoria. */
  async logout(): Promise<void> {
    try {
      await this.fetchFn(`${this.apiUrl}/auth/logout`, { method: 'POST', credentials: 'include' });
    } catch {
      // Sin red la cookie sigue ahí, pero en memoria la sesión se cierra igual.
    } finally {
      this.clear();
    }
  }

  /**
   * Petición a la API con el access token. Ante un 401 con sesión, intenta un refresh y repite
   * la petición una vez; si no se puede renovar, limpia la sesión y avisa a onExpired.
   */
  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const isAuthRoute = path.startsWith('/auth/');
    let res = await this.send(path, init, isAuthRoute);
    if (res.status === 401 && !isAuthRoute) {
      const renewed = await this.refresh();
      if (!renewed) {
        this.expire();
        throw await toError(res);
      }
      res = await this.send(path, init, false);
      if (res.status === 401) {
        this.clear();
        this.expire();
      }
    }
    if (!res.ok) throw await toError(res);
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  private send(path: string, init: RequestInit, withCookies: boolean): Promise<Response> {
    const headers = new Headers(init.headers);
    if (init.body !== undefined && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (this.accessToken) headers.set('Authorization', `Bearer ${this.accessToken}`);
    return this.fetchFn(`${this.apiUrl}${path}`, {
      ...init,
      headers,
      // La cookie del refresh solo hace falta (y solo se envía, por su Path) en /auth/*.
      credentials: withCookies ? 'include' : 'same-origin',
    });
  }

  private expire(): void {
    this.clear();
    for (const listener of this.expiredListeners) listener();
  }
}

async function toError(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as { message?: unknown; code?: unknown } | null;
  const message = typeof body?.message === 'string' ? body.message : 'Request failed';
  const code = typeof body?.code === 'string' ? body.code : undefined;
  return new ApiError(res.status, message, code);
}
