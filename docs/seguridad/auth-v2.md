# Auth v2 (lote 5 de seguridad)

Estado: implementado en la rama `fix/seguridad-lotes-4-5`. Decisiones del dueño: PETTAG_SPECIFICATION.md §7 (Autenticación), §18 (filas Autenticación y Cookies) y §21 E; plan de Security, lote 5 y D3, D6 y D7.

## 1. Diseño

| Pieza | Decisión |
|---|---|
| Contraseñas | Argon2id con `@node-rs/argon2`: m = 19 MiB, t = 2, p = 1. **Sin bcrypt:** el proyecto no se ha publicado y no hay cuentas heredadas, así que se retiró `bcryptjs`, la verificación y el rehash heredados y el worker thread del lote 4 (ver §4). |
| Access token | JWT HS256, 15 min, `iss=pettag-api`, `aud=pettag-web`, payload `{ sub, sid }` (sin email). La SPA lo guarda **solo en memoria**. |
| Refresh token | Opaco, 32 bytes aleatorios (256 bits) en base64url (43 caracteres). En BD solo su SHA-256 en hex (`user_sessions.refreshTokenHash`, único). |
| Cookie | `__Secure-pettag_rt`; `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth`; `Expires` = la caducidad del refresh (ver la fila siguiente). |
| Caducidad del refresh | Deslizante de 14 días (inactividad) con **tope absoluto de 30 días desde el login** (B1): cada rotación emite un refresh que vence en `min(now + 14 d, inicio_de_familia + 30 d)`. El inicio de la familia es el `createdAt` de su primera fila (la que tiene `id = familyId`); no hay columna nueva. Pasados los 30 días, el refresh da 401 y hay que volver a entrar. |
| Sesiones | Una fila de `user_sessions` por refresh emitido. Las de un mismo login comparten `familyId`. El `sid` del JWT es el `id` de la fila con la que se emitió. |
| Guard | En una sola consulta (D7 a) comprueba que la sesión `sid` es de `sub`, no está revocada ni caducada, y que el usuario está `ACTIVE` y no borrado. |
| Rotación | `POST /auth/refresh` crea la fila siguiente y reclama la actual con un `UPDATE … WHERE rotatedAt IS NULL AND revokedAt IS NULL`, todo en una transacción. |
| Concurrencia (B4 / QA N-06) | De dos refresh con el mismo token, gana uno. El perdedor recibe 401, **no revoca** la familia y no borra la cookie, tanto si pierde la carrera atómica como si llega después del commit del ganador, siempre que sea dentro de una **gracia de 15 s** desde `rotatedAt` y con el sucesor (`replacedById`) **sin usar** (ni rotado ni revocado). Cubre otra pestaña sin `navigator.locks`, una recarga con un refresh en vuelo o un reintento de red. |
| Reutilización | Presentar un refresh ya rotado o revocado fuera de esa gracia, o cuando su sucesor ya se ha canjeado, revoca **toda la familia**: todos sus refresh y todos sus `sid`. Coste de la gracia: si un ladrón canjea el refresh antes que la víctima y esta lo presenta en menos de 15 s, no se revoca en ese momento; se revoca en el siguiente refresh de la víctima (fuera de la gracia o con el sucesor ya usado). |
| Logout | Revoca la familia del refresh de la cookie y borra la cookie. Es idempotente. |
| CSRF (M1) | Todo `/auth/*` (registro, login, refresh y logout): cookie `SameSite=Strict` más `Origin` obligatorio, que debe estar en `CORS_ORIGINS` (coincidencia exacta). Además la API **solo acepta JSON**: no hay parser `urlencoded` ni `multipart`, y una petición con cuerpo y otro `Content-Type` da 415. Así un formulario de otro sitio no puede iniciar la sesión de la víctima en la cuenta del atacante (login CSRF). |
| Caché (QA N-09) | Login, registro, refresh y logout responden con `Cache-Control: no-store`. |
| Rate limit (B5 / QA N-09) | Ver §2 bis. |
| Topología | Web y API en el mismo sitio (D6 a). Con dominios de sitios distintos, `SameSite=Strict` impediría el refresh. |
| Perfil público | Al dar de alta una mascota se crea vacío e inactivo (`isActive=false`, sin copiar datos) y ya no se sincroniza al editar la mascota. |

La SPA (`apps/web/src/services/session.ts`):

- hace un refresco silencioso al cargar (guard del router, una vez por carga);
- ante un 401 de la API, refresca y repite la petición una vez;
- si el refresh falla, limpia la sesión y vuelve a `/login?redirect=…`, aceptando solo rutas internas;
- serializa los refresh: dentro de una pestaña con una sola promesa en curso, y entre pestañas con `navigator.locks` (`pettag-auth-refresh`);
- tiene un botón «Cerrar sesión» en `/pets`.

## 2. Contratos que cambian

| Endpoint | Antes (lotes 1–4) | Ahora |
|---|---|---|
| `POST /auth/register` 201 | `{ user, accessToken }` | `{ user, accessToken, expiresIn: 900 }` + `Set-Cookie` del refresh. El refresh nunca va en el cuerpo. |
| `POST /auth/login` 201 | `{ user, accessToken }` | Igual que el registro. Un hash que no sea Argon2id (por ejemplo, un `$2b$` de bcrypt) da 401 `INVALID_CREDENTIALS`, como una contraseña incorrecta. |
| `POST /auth/refresh` | no existía | 200 `{ user, accessToken, expiresIn }` + cookie nueva. 401 `INVALID_REFRESH_TOKEN` si falta la cookie o es desconocida, caducada, rotada o revocada (y la cookie se borra, salvo al perder la carrera). 403 `ORIGIN_NOT_ALLOWED` si el `Origin` falta o no está permitido. |
| `POST /auth/logout` | no existía | 204 y cookie borrada (`Expires` en 1970), con cookie o sin ella. 403 `ORIGIN_NOT_ALLOWED` igual que refresh. |
| Rutas con `Bearer` | JWT `{ sub }` | Exigen `{ sub, sid }`. Los tokens emitidos antes del despliegue (sin `sid`) dan **401**: los usuarios con sesión abierta tienen que volver a entrar. Un `sid` revocado (logout, reutilización o usuario deshabilitado) o caducado da 401 al instante. |
| `POST /auth/register` y `/auth/login` (M1) | sin comprobación de `Origin` | 403 `ORIGIN_NOT_ALLOWED` si el `Origin` falta o no está en `CORS_ORIGINS`. |
| Cualquier petición con cuerpo (M1) | `application/json` o `application/x-www-form-urlencoded` | Solo `application/json` (con o sin `charset`); otro tipo da **415** `UNSUPPORTED_MEDIA_TYPE` (antes `text/plain` daba 400). Límite del cuerpo: 100 kB, como antes. |
| `/auth/*` (QA N-09) | sin `Cache-Control` | `Cache-Control: no-store`. |
| Rate limit de login (B5) | 5/min por IP y 5/min por email | 5/min por email + IP, 30/min por IP y 30/hora por email (§2 bis). |
| `/auth/refresh` y `/auth/logout` (QA N-09) | solo el global (120/min por IP) | además 60/min por IP entre los dos. |
| Contraseña (registro y login) | ≤ 72 bytes UTF-8 | ≤ **256** bytes UTF-8; más da 400 `password must not exceed 256 bytes (UTF-8)`. |
| `POST /pets` → `publicProfile` | copiaba nombre, especie y raza | `isActive: false` y todos los campos públicos en `null`. |
| `PATCH /pets/:id` → `publicProfile` | se sincronizaba con la mascota | no cambia. |

Los clientes que no sean la SPA (scripts, Postman) tienen que enviar `Origin` con un valor de `CORS_ORIGINS` para usar **cualquier** ruta de `/auth` (también registro y login, desde M1) y enviar los cuerpos como `application/json`. Esto es intencionado.

## 2 bis. Rate limit de `/auth` (lote 4, revisado en B5 y QA N-09)

Almacén en memoria (una sola instancia; con varias réplicas, Redis). La IP es `req.ip` (depende de `TRUST_PROXY`). Al superar un límite se responde 429 con `Retry-After` y el bloqueo dura lo mismo que la ventana.

| Límite | Clave | Valor por defecto | Variable | Para qué |
|---|---|---|---|---|
| Global | IP | 120 / min | `THROTTLE_GLOBAL_LIMIT` | Toda la API. |
| Login estricto | email normalizado + IP | **5 / min** | `THROTTLE_LOGIN_LIMIT` | Fuerza bruta contra una cuenta: el 6.º intento seguido desde la misma IP da 429, también con la contraseña buena. |
| Login por IP | IP | **30 / min** | `THROTTLE_LOGIN_IP_LIMIT` | Relleno de credenciales desde una IP. Generoso para no bloquear a todos los usuarios de una misma NAT. |
| Login por email | email normalizado (todas las IP) | **30 / hora** | `THROTTLE_LOGIN_EMAIL_LIMIT` | Fuerza bruta distribuida contra una cuenta. |
| Registro | IP | 3 / hora | `THROTTLE_REGISTER_LIMIT` | Altas masivas. |
| Refresh y logout | IP (un solo cubo para los dos) | **60 / min** | `THROTTLE_SESSION_LIMIT` | La SPA hace uno al cargar y otro cada ~15 min por pestaña. |

Antes (lote 4) el login tenía 5/min por IP y 5/min por email **global**: cualquiera podía bloquear el login de una víctima conocida con 5 intentos por minuto desde cualquier IP (Security B5), y una NAT entera quedaba bloqueada tras 5 fallos (QA N-09). Ahora el bloqueo de 5/min solo afecta al par email + IP del atacante; para bloquear a la víctima desde todas partes hacen falta 31 intentos en una hora, y el bloqueo dura como mucho esa hora. Es el compromiso aceptado: sin él, la fuerza bruta distribuida no tendría tope por cuenta. Un retraso progresivo en lugar del 429 duro queda como mejora futura.

## 3. Despliegue de la migración `20261202120000_auth_v2_sessions_public_profile`

1. **Copia de seguridad** de la BD (`pg_dump -Fc`).
2. **Comprobación previa.** `refreshTokenHash` pasa a ser único. El código anterior nunca escribía sesiones, pero si la tabla tuviera duplicados la migración fallaría (y se desharía entera):
   ```sql
   SELECT "refreshTokenHash", count(*) FROM user_sessions GROUP BY 1 HAVING count(*) > 1;
   ```
   Si devuelve filas, bórralas antes: son sesiones que nunca fueron válidas.
3. Para la API antigua (o acepta que los JWT antiguos dejen de valer al cambiar de versión).
4. `npx prisma migrate deploy` desde `apps/api` con `DATABASE_URL` de producción. Es una sola transacción con este efecto:
   - en `user_sessions` añade `familyId` en 3 pasos (columna nula → relleno con `familyId = id` y todas las filas existentes revocadas → `NOT NULL`), además de `rotatedAt`, `replacedById` (FK a sí misma, única) y `lastUsedAt`; crea el índice único de `refreshTokenHash` y el índice de `familyId`;
   - en `pet_public_profiles` añade `isActive` (por defecto `false`) y hace opcionales `publicName` y `publicSpecies`. Las filas existentes **conservan** los datos copiados y quedan **inactivas**.
5. Arranca la API nueva. Variables: `CORS_ORIGINS` debe contener el origen exacto de la web (por ejemplo `https://app.ejemplo.com`); `TRUST_PROXY=1` detrás de Nginx (lote 4).
6. Nginx (lote 7) debe servir la web y `/api/v1` en el mismo sitio y sobre HTTPS: la cookie es `Secure` y `__Secure-`.
7. Mide la latencia de Argon2id en el servidor real (§5). Si `UV_THREADPOOL_SIZE` sigue en 4, como mucho habrá 4 hashes simultáneos (≈ 76 MiB).

Efecto en los usuarios: todos tienen que volver a iniciar sesión una vez, porque los JWT sin `sid` dejan de valer. La migración no toca las contraseñas ni necesita bcrypt; pero esta versión ya no verifica hashes bcrypt, así que, si en la BD hubiera alguno, esa cuenta no podría entrar hasta que exista la recuperación de contraseña. Antes de desplegar sobre una BD con datos, comprueba que no queda ninguno:

```sql
SELECT count(*) FROM users WHERE "passwordHash" NOT LIKE '$argon2id$%';  -- debe dar 0
```

Probado (lote 5): desde cero (`migrate deploy` en una BD vacía) y sobre una BD con el esquema anterior y datos (mascotas, perfiles públicos con nombre, una sesión activa y otra revocada). En los dos casos `prisma migrate diff` contra `schema.prisma` no da diferencias. Los perfiles conservaron sus datos con `isActive=false` y las sesiones antiguas quedaron revocadas con `familyId = id`.

## 4. S8: longitud de la contraseña; bcrypt retirado

- **Tope contra DoS:** 256 bytes UTF-8 en registro y login (`MAX_PASSWORD_BYTES`). Argon2id no trunca, así que cuenta la contraseña entera. El coste de Argon2id apenas depende de la longitud: el tope limita el cuerpo y el trabajo previo, y el número de intentos lo limita el rate limit (§2 bis: 5/min por email + IP y 30/hora por email). El tope deja sitio de sobra para frases de paso y gestores de contraseñas (≥ 64 caracteres aunque sean de 4 bytes).
- **bcrypt retirado:** el proyecto no se ha publicado y no hay usuarios reales, así que no hay hashes bcrypt que migrar. Se retiraron `bcryptjs` (dependencia y lockfile), la verificación y el rehash heredados y el worker thread del lote 4, que solo existía para bcryptjs (JS puro, ~380 ms por verificación). Con ello desaparecen Security B2 (canal temporal de las cuentas bcrypt) y B3 (rehash del prefijo de 72 bytes), y QA N-08. `PasswordHasher.verify` solo acepta `$argon2id$`; cualquier otro formato da `valid: false` tras verificar contra el hash ficticio, así que tarda lo mismo.
- **Worker thread:** ya no hace falta. `@node-rs/argon2` es nativo y asíncrono (threadpool de libuv) y no bloquea el bucle de eventos. Se mantienen los criterios del lote 4 (e2e `throttling`): tiempos de login con usuario inexistente y con contraseña errónea dentro de ±20 %, y `/health` en menos de 1 s con 50 logins concurrentes, tanto con los límites reales como sin límite (50 verificaciones Argon2id reales).
- **Tiempos:** un email inexistente o un hash con otro formato se verifican contra un hash Argon2id ficticio con los mismos parámetros (≈ 22 ms), igual que un usuario real.
- **Si hiciera falta volver a bcrypt** (por ejemplo, si apareciesen cuentas heredadas), basta con `git revert` del commit que lo retiró: es autocontenido y deja el código como en el commit anterior, que ya aplica Security B3 (el rehash a Argon2id solo con contraseñas de **menos** de 72 bytes).

## 5. Latencia medida (2026-12-06, i7-1065G7, 8 hilos, Node 22.23)

| Operación | Mediana | p90 |
|---|---|---|
| Argon2id hash | 23 ms | 30 ms |
| Argon2id verify | 22 ms | 30 ms |
| 50 verify concurrentes | 0,74 s en total; retraso máximo del bucle de eventos de 8 ms | |

## 6. Reversión manual

La reversión es de código y BD a la vez: la API anterior no entiende el esquema nuevo para el perfil público vacío, y la nueva no funciona sin las columnas nuevas.

1. Para la API nueva y haz una copia de seguridad.
2. Ejecuta este SQL (probado sobre una BD migrada con datos):
   ```sql
   BEGIN;
   -- user_sessions: se pierde la información de rotación; las sesiones Auth v2 dejan de servir
   -- (la API anterior no usa la tabla). Se borran porque sus refresh ya no se pueden canjear.
   ALTER TABLE "user_sessions" DROP CONSTRAINT "user_sessions_replacedById_fkey";
   DROP INDEX "user_sessions_replacedById_key";
   DROP INDEX "user_sessions_familyId_idx";
   DROP INDEX "user_sessions_refreshTokenHash_key";
   DELETE FROM "user_sessions";
   ALTER TABLE "user_sessions" DROP COLUMN "familyId", DROP COLUMN "lastUsedAt",
     DROP COLUMN "replacedById", DROP COLUMN "rotatedAt";
   -- pet_public_profiles: la API anterior exige nombre y especie; se rellenan desde la mascota
   -- los perfiles creados vacíos por Auth v2.
   UPDATE "pet_public_profiles" pp SET "publicName" = p."name"
     FROM "pets" p WHERE p."id" = pp."petId" AND pp."publicName" IS NULL;
   UPDATE "pet_public_profiles" pp SET "publicSpecies" = p."species"
     FROM "pets" p WHERE p."id" = pp."petId" AND pp."publicSpecies" IS NULL;
   ALTER TABLE "pet_public_profiles" ALTER COLUMN "publicName" SET NOT NULL,
     ALTER COLUMN "publicSpecies" SET NOT NULL, DROP COLUMN "isActive";
   DELETE FROM "_prisma_migrations"
     WHERE "migration_name" = '20261202120000_auth_v2_sessions_public_profile';
   COMMIT;
   ```
3. Despliega la versión anterior de la API y de la web.

**Lo que no se revierte:** las contraseñas. Todas son Argon2id desde el lote 5 y la API anterior (bcryptjs) no las verifica. Por eso, después de registros o logins reales, volver a la versión anterior deja fuera a esas cuentas: hay que restaurar la copia de seguridad del paso 1 (perdiendo lo escrito después) o desplegar una versión intermedia que verifique Argon2id.

## 7. Conservación de las sesiones (para la política de privacidad)

Qué se guarda por sesión (`user_sessions`, una fila por login y otra por cada refresh): el usuario, el SHA-256 del refresh (nunca el token), las fechas (creación, caducidad, rotación, último uso, revocación) y el `User-Agent` del navegador (como mucho 256 caracteres, sin caracteres de control). No se guarda la IP (`ipHash` no se usa).

**Plazo de conservación:**

- Mientras la sesión está viva: como mucho **30 días desde el inicio de sesión** (B1), o 14 días sin usarla.
- Una tarea diaria dentro de la API (`SessionsCleanupService`) borra las filas **caducadas hace más de 1 día** y las **revocadas hace más de 30 días** (cierre de sesión, reutilización, usuario dado de baja). Nunca borra filas de una familia todavía viva, porque hacen falta para detectar la reutilización de un refresh robado.
- Resultado: ninguna fila dura más de **32 días desde el inicio de sesión** (30 de vida máxima + 1 de margen + hasta 1 día hasta la siguiente pasada). Si se borra la cuenta (borrado físico), sus sesiones se borran en el acto (cascada).

Texto propuesto para la política de privacidad: «Guardamos un registro técnico de cada sesión (fechas y tipo de navegador, sin la dirección IP) para mantenerte conectado y detectar usos indebidos. Se borra automáticamente como máximo 32 días después de iniciar la sesión.»

Funcionamiento: primera pasada 1 minuto después de arrancar y luego cada 24 h (`setInterval` con `unref`, sin dependencias nuevas); no se solapan dos pasadas en la misma instancia; un fallo se registra en el log (sin datos de las filas) y se reintenta en la pasada siguiente. Con varias instancias, cada una ejecuta la suya (el `DELETE` es idempotente). Se desactiva con `SESSION_CLEANUP_ENABLED=false` (solo `true` o `false`; se valida al arrancar). Si se desactiva, hay que ejecutar el mismo borrado por otra vía (cron de BD) para cumplir el plazo:

```sql
DELETE FROM "user_sessions" s
WHERE (s."expiresAt" < (now() AT TIME ZONE 'UTC') - INTERVAL '1 day'
       OR s."revokedAt" < (now() AT TIME ZONE 'UTC') - INTERVAL '30 days')
  AND NOT EXISTS (SELECT 1 FROM "user_sessions" l
                  WHERE l."familyId" = s."familyId" AND l."revokedAt" IS NULL
                    AND l."rotatedAt" IS NULL AND l."expiresAt" > (now() AT TIME ZONE 'UTC'));
```

## 8. Pendientes

- Cambio y recuperación de contraseña. Al implementarlos hay que revocar todas las familias del usuario.
- «Cerrar todas las sesiones» y una lista de sesiones para el usuario (`userAgent` ya se guarda; `ipHash` sigue sin usarse).
- Prueba en navegador real (Playwright no está instalado en el proyecto). Hoy está cubierta con las pruebas de `apps/web/tests` y con una prueba integrada de la clase `Session` contra la API real.
- Repetir la medida de latencia en el servidor de producción.
