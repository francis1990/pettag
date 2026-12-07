// Decisión de navegación según la sesión (sin dependencias de vue-router para probarla con
// `node --test`; router/index.ts la usa en beforeEach).

export interface GuardRoute {
  fullPath: string;
  meta: { requiresAuth?: unknown; guestOnly?: unknown };
}

export type GuardResult = undefined | string | { path: string; query: { redirect: string } };

/**
 * Al cargar la SPA no hay token en memoria: restore() intenta un refresco silencioso con la cookie
 * (una vez por carga). Sin sesión válida, las rutas privadas llevan a /login?redirect=…; con
 * sesión, /login y /register llevan a /pets.
 */
export async function authGuard(
  session: { restore(): Promise<boolean> },
  to: GuardRoute,
): Promise<GuardResult> {
  const authenticated = await session.restore();
  if (to.meta.requiresAuth && !authenticated) {
    return { path: '/login', query: { redirect: to.fullPath } };
  }
  if (to.meta.guestOnly && authenticated) {
    return '/pets';
  }
  return undefined;
}
