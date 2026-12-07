# PETTAG — Especificación funcional y técnica revisada

**Versión:** 2.0 — Especificación de referencia
**Estado:** Aprobada por el dueño el 2026-12-01 como especificación de referencia. La aprobación **no incluye** las decisiones pendientes de la sección 18 (dominio, correo, almacenamiento, residencia de datos, plazos de retención y demás temas de esa tabla) ni las propuestas marcadas como tales en el texto; siguen pendientes, salvo las filas Autenticación y Cookies de la sección 18, decididas el 2026-12-01 (ver §21 E).
**Alcance:** Primera versión exclusivamente para mascotas
**Reglas de trabajo del agente:** [docs/REGLAS_DE_TRABAJO.md](docs/REGLAS_DE_TRABAJO.md)
**Decisiones del dueño y hoja de ruta:** [sección 21](#21-decisiones-del-dueño-y-hoja-de-ruta)

> Este documento corrige las ambigüedades identificadas en la auditoría técnica. Las decisiones marcadas como **propuesta** requieren aprobación expresa; las **confirmadas** pertenecen al alcance original y no deben interpretarse como decisiones futuras.

## 1. Visión y objetivos

PetTag permite identificar mascotas mediante códigos QR y etiquetas NFC. Cualquier persona puede consultar, mediante una URL pública permanente, la información autorizada por el propietario y utilizar los canales de contacto habilitados.

> Nota de compatibilidad (2026-12-01): esta especificación está redactada en español, pero no fija el idioma del producto como requisito. El primer mercado decidido es Estados Unidos (USD); el idioma (inglés o bilingüe) está pendiente. Decidido el 2026-12-02: producto bilingüe, inglés por defecto y español, con la página pública según el idioma del navegador y selector manual. Ver §21 F.

### Objetivos de V1

- Gestionar propietarios y cuentas autenticadas.
- Gestionar múltiples mascotas por propietario.
- Mantener perfiles privados separados de perfiles públicos.
- Crear uno o varios identificadores físicos por mascota.
- Resolver URLs públicas permanentes independientemente de cambios en la mascota.
- Compatibilidad operativa con QR y NFC.
- Activar y desactivar el modo mascota perdida.
- Notificar al propietario sin revelar datos públicos innecesarios.
- Registrar escaneos con datos técnicos mínimos.
- Mantener una arquitectura preparada para crecer sin microservicios prematuros.

### Fuera de V1

- Identificación de personas u objetos.
- Red social de mascotas.
- Marketplace o pagos.
- Aplicaciones nativas.
- Cualquier funcionalidad no aprobada expresamente.
- Transferencia de propiedad de mascotas.
- Geolocalización automática o seguimiento continuo.
- MFA, aunque debe quedar preparado para una evolución futura.

> Nota (2026-12-02): la identificación de personas (pulseras del sector salud) es una línea futura descrita en §21 H; no cambia el alcance de V1.

> Nota de compatibilidad (2026-12-01): §21 F describe productos de pago único y una suscripción anual (Plus). Esta lista sigue excluyendo marketplace y pagos de V1; esta sección no decide si la venta de productos entra en V1 ni cuándo. La pasarela de pago está pendiente. Ver §21 F.

## 2. Usuarios y permisos

### Propietario confirmado

- Crear cuenta y gestionar su perfil.
- Crear, editar y eliminar mascotas bajo su propiedad.
- Gestionar fotografías.
- Gestionar configuraciones públicas y privadas.
- Crear, desactivar, sustituir y consultar identificadores propios.
- Activar o desactivar el modo perdido.
- Consultar historial de escaneos.
- Gestionar preferencias y entregas de notificaciones.

> Nota de compatibilidad (2026-12-01): (1) El Producto 1 no necesita cuenta: la página la rellena pet_tag al imprimir, así que hasta reclamar la chapa no hay propietario con cuenta que pueda gestionarla. Pendiente: cómo se vincula una chapa sin cuenta a un propietario. (2) §21 F reserva los avisos al escanear y las entregas de notificaciones al Plus; esta lista los da por incluidos para todo propietario. Pendiente: qué avisos conserva un propietario sin Plus. (3) §21 F asigna el modo perdido al Producto 2; no consta si el Producto 1 o el Plus lo incluyen. Pendiente de decisión. Ver §21 F.

### Visitante confirmado

- Escanear QR o abrir una URL NFC sin autenticarse.
- Consultar únicamente el DTO público autorizado.
- Consultar el estado perdido y el mensaje autorizado.
- Enviar una solicitud de contacto mediante el canal habilitado.

Un visitante no puede consultar identificadores internos, propietarios, direcciones privadas, datos veterinarios privados ni sesiones.

### Administrador

No se implementará un panel administrativo complejo en V1. Si se necesita soporte, se utilizarán permisos técnicos mínimos separados de los permisos públicos y privados. El acceso de soporte debe auditarse y no debe convertirse en acceso global a datos personales.

> Nota de compatibilidad (2026-12-01): el Producto 1 exige que pet_tag rellene la página al imprimir y emita códigos de reclamación de un solo uso. Son operaciones internas que esta sección no contempla. Pendiente de diseño: alcance y permisos de ese flujo, que no debe convertirse en acceso global a datos personales. Ver §21 F.

## 3. Modelo funcional

### Mascota

Una mascota posee:

- Datos básicos: nombre, especie, raza, sexo y edad o fecha de nacimiento.
- Datos físicos opcionales: peso, color y características.
- Descripción autorizable públicamente.
- Datos privados veterinarios opcionales: veterinario, alergias y medicación.
- Fotografías, una principal y varias adicionales.

  > Nota (2026-12-01): en V1 solo la foto principal; la galería pasa a V2. Ver §21 A.
- Datos públicos autorizados.
- Estado perdido y mensaje de búsqueda.
- Uno o varios identificadores físicos.

### Campos públicos seguros por defecto

Los siguientes datos serán privados por defecto:

- Número de teléfono.
- Dirección.
- Correo electrónico.
- Información veterinaria.
- Medicación.
- Alergias.
- Identificadores internos.
- Datos técnicos del propietario.
- Información de notificación.

La única exposición pública inicial debe componerse explícitamente desde:

- Nombre de la mascota.
- Fotografía principal aprobada.
- Especie.
- Raza opcional.
- Color y características autorizadas.
- Mensaje público personalizado.
- Estado perdido.
- Mecanismo de contacto autorizado.

Cualquier campo nuevo se deberá añadir primero a una matriz de privacidad y luego a un DTO público concreto.

> Nota de compatibilidad (2026-12-01): el Producto 1 se entrega impreso con "contacto" y sin cuenta. Esta sección exige que el teléfono sea privado salvo opt-in del propietario, y el contacto público habitual es el formulario. Pendiente de decisión: si la chapa impresa muestra el formulario o un teléfono; en ese caso, quién activa el opt-in. Ver §21 F.

### Política pública propuesta

- Todo dato privado por defecto.
- El propietario debe aprobar explícitamente cada dato público sensible.
- Las fotografías públicas se separan de las privadas.
- La API pública nunca serializa entidades Prisma completas.
- Los cambios de privacidad se aplican inmediatamente.
- El perfil público devuelve siempre una respuesta diseñada, no campos opcionales implícitamente heredados.

## 4. Identificadores QR y NFC

### Identificador físico

Cada mascota puede tener uno o varios identificadores físicos.

> Nota de compatibilidad (2026-12-01): §21 F reserva "varias chapas" al Plus. Esta sección ya permite varios identificadores por mascota sin condición de plan. Pendiente de decisión: cuántas chapas incluye cada producto (1, 2 y Plus). Ver §21 F.

Un identificador contiene:

- Identificador interno UUID.
- Clave pública aleatoria independiente de datos modificables.
- Asociación a una mascota.
- Tipo: QR, NFC o ambos.
- Estado: activo, desactivado, sustituido o revocado.
- Fecha de activación y última modificación.

### Formato público

```text
https://<dominio>/p/<publicIdentifier>
```

La clave pública tendrá al menos 128 bits de entropía, no será secuencial y no será predecible.

- El UUID interno nunca aparecerá en la URL.
- El identificador público no será una credencial de autenticación.
- QR y NFC apuntarán a la misma URL permanente.
- Los datos modificables de la mascota no modifican la URL.
- La información publicada se puede actualizar sin reimprimir ni reprogramar.

### NFC

La etiqueta NFC inicial almacenará un registro NDEF URI con la misma URL pública utilizada por el QR.

El backend no podrá asumir que el canal NFC es técnicamente detectable en todos los dispositivos. Una solicitud proveniente de NFC será identificada mediante el flujo definido por la aplicación solamente si el canal puede verificarse de forma fiable; en caso contrario se registrará como `UNKNOWN`.

### Máquinas de estado

```mermaid
stateDiagram-v2
    [*] --> ACTIVE
    ACTIVE --> DISABLED: propietario desactiva
    DISABLED --> ACTIVE: reactivación aprobada
    ACTIVE --> REPLACED: se sustituye
    DISABLED --> REPLACED: sustitución desde desactivado
    REPLACED --> [*]
    ACTIVE --> REVOKED: revocación administrativa
    DISABLED --> REVOKED: revocación administrativa
```

### Reglas del ciclo de vida

- Solo el propietario puede desactivar o solicitar sustitución.
- Una sustitución crea una referencia al identificador reemplazado.
- El identificador reemplazado conserva su historial privado.
- La URL sustituida debe mostrar una respuesta neutral o redirigir a una página sin datos privados.
- No se mostrará al visitante si un identificador existe, fue desactivado o fue sustituido.
- La reactivación estará permitida únicamente para etiquetas no sustituidas ni revocadas.
- Toda transición debe registrar usuario, fecha y motivo razonado.

> Nota de compatibilidad (2026-12-01): tal como se formula en §21 F, la regla "ninguna chapa deja de funcionar" se aplica al vencimiento del Plus. No cambia las transiciones de esta sección: la desactivación, la sustitución y la revocación administrativa siguen pudiendo dejar una URL sin perfil público. Pendiente de decisión: si la revocación administrativa puede aplicarse por impago u otros motivos. Ver §21 F.

## 5. Modelo de datos

### Entidades

| Entidad | Responsabilidad |
|---|---|
| User | Cuenta y datos privados básicos del propietario |
| UserSession | Sesiones activas y tokens revocables |
| Pet | Identidad funcional y datos privados internos |
| PetPublicProfile | Proyección pública configurada |
| PetPrivateProfile | Datos privados veterinarios y autorizaciones |
| PetPhoto | Fotografías y estado de publicación |
| LostStatus | Estado perdido y mensaje de búsqueda |
| Identification | QR/NFC físico asociado a una mascota |
| ScanEvent | Consulta técnica mínima de un identificador |
| NotificationPreference | Configuración de avisos por mascota |
| NotificationDelivery | Cola y estado de entrega de una notificación |
| ContactRequest | Solicitud de contacto creada por un visitante |
| AuditEvent | Operación relevante y trazabilidad |

### Relaciones

```mermaid
erDiagram
    USER ||--o{ PET : owns
    USER ||--o{ USER_SESSION : has
    USER ||--o{ AUDIT_EVENT : performs
    PET ||--|| PET_PUBLIC_PROFILE : exposes
    PET ||--|| PET_PRIVATE_PROFILE : contains
    PET ||--o{ PET_PHOTO : has
    PET ||--|| LOST_STATUS : may_have
    PET ||--o{ IDENTIFICATION : has
    IDENTIFICATION ||--o{ SCAN_EVENT : generates
    PET ||--|| NOTIFICATION_PREFERENCE : configures
    IDENTIFICATION ||--o{ NOTIFICATION_DELIVERY : triggers
    IDENTIFICATION ||--o{ CONTACT_REQUEST : receives
    USER ||--o{ NOTIFICATION_DELIVERY : receives
```

> Nota de compatibilidad (2026-12-01): `Pet.ownerId` e `Identification.petId` son obligatorios en este modelo, y la chapa sin dueño del Producto 1 no encaja con ellos. Pendiente de diseño, no aprobado ni implementado: chapa sin dueño con código de reclamación de un solo uso, derechos por cuenta o mascota con fecha de vencimiento, y registro de pedidos o de impresión. Ver §21 F.

### Campos mínimos por entidad

#### User

- id UUID
- email normalizado
- passwordHash
- emailVerifiedAt
- status
- createdAt
- updatedAt
- deletedAt opcional

#### Pet

- id UUID
- ownerId
- name
- species
- breed
- sex
- birthDate
- approximateAge
- weightKg
- color
- physicalCharacteristics
- description
- createdAt
- updatedAt
- deletedAt opcional

#### PetPublicProfile

- petId
- approvedPhotoId
- publicName
- publicSpecies
- publicBreed
- publicDescription
- publicCharacteristics
- publicContactMode
- searchMessage
- updatedAt

#### PetPrivateProfile

- petId
- veterinaryInfo
- allergies
- medications
- privateContactData
- updatedAt

Los datos médicos pueden cifrar columnas específicas si el proveedor de despliegue confirma obligaciones superiores.

#### Identification

- id UUID
- publicIdentifier
- petId
- type
- status
- replacedById opcional
- createdAt
- activatedAt
- disabledAt opcional
- revokedAt opcional
- replacementReason opcional

#### ScanEvent

- id UUID
- identificationId
- petId
- accessType: QR, NFC, UNKNOWN
- occurredAt
- ipHash opcional y rotativo
- userAgentCategory
- countryCode derivado opcional
- responseResult

No se almacenará ubicación ni IP completa en V1. El hash IP, si se activa, tendrá una clave rotativa y una ventana de retención corta.

#### NotificationPreference

- petId
- notifyOnScan
- notifyCooldownMinutes
- emailEnabled
- updatedAt

#### NotificationDelivery

- id
- notificationType
- identificationId
- ownerId
- status
- attemptCount
- nextAttemptAt
- deliveredAt
- failedAt
- errorCode anonimizable

#### ContactRequest

- id
- identificationId
- channel
- status
- message
- visitorContact opcional
- ipHash opcional
- createdAt
- resolvedAt

#### AuditEvent

- id
- actorId opcional
- action
- entityType
- entityId
- result
- requestId
- createdAt
- metadata permitida y saneada

### Índices mínimos

- User.email único.
- Pet.ownerId.
- Identification.publicIdentifier único.
- Identification.petId.
- ScanEvent.identificationId y occurredAt.
- NotificationDelivery.status y nextAttemptAt.
- ContactRequest.identificationId y createdAt.
- AuditEvent.entityType, entityId y createdAt.

## 6. Arquitectura técnica

### Arquitectura general

Monorepo con un monolito modular NestJS y una SPA Vue 3.

```mermaid
flowchart LR
    Visitor[Visitante] --> CDN[CDN / Reverse Proxy]
    Owner[Propietario] --> CDN
    CDN --> Web[Vue 3 SPA]
    CDN --> API[NestJS REST API]

    API --> Users[Users module]
    API --> Pets[Pets module]
    API --> PublicProfile[Public Profile module]
    API --> Identification[Identification module]
    API --> QR[QR module]
    API --> Lost[Lost Pet module]
    API --> Scan[Scan History module]
    API --> Notifications[Notifications module]
    API --> Contact[Contact module]

    Users --> PostgreSQL[(PostgreSQL)]
    Pets --> PostgreSQL
    PublicProfile --> PostgreSQL
    Identification --> PostgreSQL
    Lost --> PostgreSQL
    Scan --> PostgreSQL
    Notifications --> PostgreSQL
    Contact --> PostgreSQL

    API --> Storage[(S3 compatible)]
    Notifications -.-> Email[Email provider]
```

### Hexagonalidad por módulo

```text
module/
├── domain/
│   ├── entities/
│   ├── value-objects/
│   ├── repositories/
│   └── rules/
├── application/
│   ├── use-cases/
│   ├── ports/
│   └── dtos/
├── infrastructure/
│   ├── persistence/
│   ├── storage/
│   └── external-services/
└── presentation/
    ├── controllers/
    └── dto/
```

El dominio no importará NestJS, Prisma, Express, Redis ni SDK externos.

El módulo deberá comenzar simple y evitar repositorios genéricos o ports abstractos que no tengan una implementación sustituta real.

### Backend

- Node.js LTS.
- NestJS.
- TypeScript estricto.
- Prisma.
- PostgreSQL.
- Swagger/OpenAPI.
- Docker.
- S3 compatible.
- GitHub Actions.

### Frontend

- Vue 3.
- TypeScript.
- Vite.
- Tailwind CSS.
- Pinia si el estado compartido lo necesita.
- Vue Router.

No se utilizará Pinia solo por convención; el estado debe justificarse.

## 7. Contratos REST

Convenciones:

- Base: `/api/v1`.
- JSON por defecto.
- UUID internos prohibidos en perfiles públicos.
- DTO independientes para privado y público.
- ISO 8601 UTC.
- Paginación cursor inicial para escaneos; página para colecciones privadas pequeñas si es suficiente.
- OpenAPI generado en el build.

Formato estándar de error:

```json
{
  "code": "PET_NOT_FOUND",
  "message": "La mascota no existe.",
  "requestId": "uuid",
  "details": {}
}
```

Los detalles no incluirán tokens, datos privados ni información que permita enumerar recursos.

### Autenticación

#### Propuesta de V1

- Access token con JWT firmado y vida corta.
- Refresh token opaco almacenado en cookie `HttpOnly`, `Secure`, `SameSite=Lax` o `Strict` según análisis de CORS. (Decidido el 2026-12-01: `SameSite=Strict`, ver §21 E.)
- Access token almacenado en memoria de la SPA.
- Revocación por sesión.
- Logout revoca la sesión actual.
- Contraseñas con Argon2id o alternativa aprobada.
- Verificación de correo propuesta obligatoria para cambios sensibles.

### Endpoints

#### Usuarios y autenticación

| Método | Endpoint | Acceso | Observaciones |
|---|---|---|---|
| POST | `/auth/register` | Público | Rate limit estricto |
| POST | `/auth/login` | Público | Rate limit por IP y cuenta |
| POST | `/auth/refresh` | Sesión | Solo cookie segura |
| POST | `/auth/logout` | Sesión | Revoca refresh |
| POST | `/auth/password/reset/request` | Público | Respuesta uniforme |
| POST | `/auth/password/reset` | Público | Token de una sola vez |
| POST | `/auth/verify-email/request` | Sesión | Cooldown |
| POST | `/auth/verify-email` | Público | Token de una sola vez |
| GET | `/users/me` | Propietario | |
| PATCH | `/users/me` | Propietario | |
| DELETE | `/users/me` | Propietario | Confirmación y eliminación |

#### Mascotas

| Método | Endpoint | Acceso |
|---|---|---|
| GET | `/pets` | Propietario |
| POST | `/pets` | Propietario |
| GET | `/pets/{petId}` | Propietario |
| PATCH | `/pets/{petId}` | Propietario |
| DELETE | `/pets/{petId}` | Propietario |
| GET | `/pets/{petId}/public-profile` | Propietario |
| PUT | `/pets/{petId}/public-profile` | Propietario |
| GET | `/pets/{petId}/private-profile` | Propietario |
| PATCH | `/pets/{petId}/private-profile` | Propietario |
| GET | `/pets/{petId}/lost-status` | Propietario |
| PUT | `/pets/{petId}/lost-status` | Propietario |

Todas las operaciones privadas verifican propiedad antes de consultar o modificar la entidad.

#### Fotografías

| Método | Endpoint | Acceso |
|---|---|---|
| POST | `/pets/{petId}/photos/upload-session` | Propietario |
| POST | `/pets/{petId}/photos` | Propietario |
| GET | `/pets/{petId}/photos` | Propietario |
| PATCH | `/pets/{petId}/photos/{photoId}/primary` | Propietario |
| DELETE | `/pets/{petId}/photos/{photoId}` | Propietario |

Las cargas usan URLs firmadas y limitan tamaño, tipo y cantidad. El EXIF sensible debe eliminarse. El procesamiento puede realizarse de forma asíncrona.

> Nota (2026-12-01): en V1 solo la foto principal; la galería pasa a V2. Ver §21 A.

#### Identificadores

| Método | Endpoint | Acceso |
|---|---|---|
| GET | `/pets/{petId}/identifications` | Propietario |
| POST | `/pets/{petId}/identifications` | Propietario |
| GET | `/identifications/{identificationId}` | Propietario |
| POST | `/identifications/{identificationId}/disable` | Propietario |
| POST | `/identifications/{identificationId}/reactivate` | Propietario |
| POST | `/identifications/{identificationId}/replace` | Propietario |
| GET | `/identifications/{identificationId}/qr` | Propietario |

Las operaciones de sustitución deben aceptar `Idempotency-Key` y verificar que la identificación pertenezca a la mascota.

#### Perfil público

| Método | Endpoint | Acceso |
|---|---|---|
| GET | `/public/p/{publicIdentifier}` | Público |
| POST | `/public/p/{publicIdentifier}/contact` | Público |
| POST | `/public/p/{publicIdentifier}/resolve` | Público |

`resolve` registra el escaneo y devuelve el perfil público autorizado en una sola operación controlada.

La respuesta pública no incluirá nunca:

- ownerId.
- petId interno.
- identificationId.
- correo o teléfono privados.
- datos veterinarios.
- historial.
- preferencias.

#### Historial y notificaciones

| Método | Endpoint | Acceso |
|---|---|---|
| GET | `/pets/{petId}/scans` | Propietario |
| GET | `/identifications/{identificationId}/scans` | Propietario |
| GET | `/pets/{petId}/notification-preferences` | Propietario |
| PUT | `/pets/{petId}/notification-preferences` | Propietario |
| GET | `/pets/{petId}/notification-deliveries` | Propietario |

## 8. Flujo de contacto público

La implementación inicial utilizará un formulario interno que no exponga directamente el correo o teléfono del propietario.

### Requisitos

- Solo disponible si el propietario lo habilita.
- Genera una notificación al propietario.
- Permite al propietario responder mediante un canal protegido.
- Aplica rate limiting por identificador, IP anonimizada y usuario técnico.
- Valida el tamaño y contenido del mensaje.
- Requiere challenge humano si el proveedor considera abuso elevado.
- Guarda el mensaje por una retención definida, propuesta de 90 días.
- Permite eliminar la solicitud por propietario.

El canal real se implementará detrás de una interfaz de aplicación para permitir cambios futuros de proveedor.

> Nota de compatibilidad (2026-12-01): un canal protegido para que el propietario responda presupone una cuenta. Con el Producto 1, sin cuenta, ese canal no existe hasta reclamar la chapa. Pendiente de decisión: cómo llega el aviso de contacto al propietario hasta entonces. Ver §21 F.

## 9. Historial de escaneos y retención

### Datos registrados

- Identificador público resuelto.
- Mascota asociada.
- Fecha y hora UTC.
- Canal QR, NFC o desconocido.
- Resultado de resolución.
- Categoría mínima de dispositivo.
- Código de país derivado opcional.

### Datos prohibidos

- Dirección física.
- Coordenadas geográficas.
- IP completa.
- Fingerprint persistente.
- Audio, video o archivos de visitante.

### Propuesta de retención

- Escaneos: 12 meses si no existe requisito legal contrario.
- Solicitudes de contacto: 90 días.
- Notificaciones entregadas o fallidas: 12 meses.
- Auditoría: 24 meses para operaciones críticas.
- Datos eliminados: borrado lógico con posterior borrado físico según la política aprobada.

Estas condiciones deben confirmar residencias de datos y obligaciones locales antes del lanzamiento.

> Nota de compatibilidad (2026-12-01): los plazos de retención y el borrado no contradicen "ninguna chapa deja de funcionar", pero sí chocan con "sin perder datos" de §21 F si el historial de escaneos se considera dato del producto. Pendiente de decisión: qué datos se conservan cuando vence el Plus y si el historial forma parte de lo que no se pierde. Para el mercado de EE. UU. queda además pendiente revisar las leyes estatales de privacidad (p. ej. CCPA/CPRA). Ver §21 F.

## 10. Seguridad

### Controles obligatorios

- Contraseñas hash con Argon2id o algoritmo aprobado equivalente.
- JWT firmado con secretos rotables.
- Refresh tokens revocables y aleatorios.
- Validación de DTO con allowlist.
- Prisma sin concatenación SQL.
- CORS restringido por entorno.
- Helmet y cabeceras de seguridad.
- TLS obligatorio.
- Rate limiting global y por operación.
- Protección estricta de registro, login y recuperación.
- Carga de archivos autenticada y firmada.
- Validación real de MIME y dimensiones.
- Eliminación de EXIF sensible.
- Auditoría de operaciones relevantes.
- Request ID y logs estructurados sin secretos.
- Cifrado TLS entre servicios internos.
- Secretos fuera del repositorio.

### Autorización

Cada operación privada seguirá:

```text
usuario autenticado
→ sesión activa
→ usuario activo
→ propietario de la entidad
→ permiso operativo
```

Las operaciones públicas estarán aisladas en controladores específicos y utilizarán proyecciones públicas.

### Accesos públicos

- Backoff y deduplicación de escaneos.
- Cooldown configurable por notificación.
- Detección de consultas automáticas sin usar fingerprint persistente.
- Respuestas uniformes ante identificadores inválidos o inactivos.
- Caché segura para perfiles públicos anónimos.
- No caché de datos privados.

## 11. Fotografías

### Propuesta inicial

- Máximo 10 fotografías por mascota.

  > Nota (2026-12-01): en V1 solo la foto principal; la galería pasa a V2. Ver §21 A.

- 10 MB por archivo.
- Tipos JPEG, PNG y WebP.
- Escaneo antivirus si el proveedor lo permite.
- Eliminación de metadatos EXIF.
- Una fotografía principal obligatoria para perfil completo.
- Imagen original privada hasta la aprobación pública.
- Derivadas públicas generadas por el backend.

Si se aprueban límites diferentes, deben reflejarse en DTO y almacenamiento.

## 12. Escalabilidad

### Diseño inicial

- Un despliegue NestJS, no microservicios.
- PostgreSQL gestionado o controlado con backups.
- CDN o almacenamiento público solo para variantes aprobadas.
- Redis opcional solo cuando haya métricas que lo justifiquen.
- Cola de correo opcional para reintentos cuando se amplíe el volumen.
- Procesamiento de imágenes fuera del flujo HTTP si supera carga definida.

### Índices y consultas

- Resolución pública por clave única.
- Consulta privada de mascotas por ownerId.
- Historial paginado por identificación y fecha descendente.
- Política de archivado para escaneos antiguos.
- Caché corto para perfiles públicos activos.

### Riesgos de escala

| Riesgo | Mitigación |
|---|---|
| Spam de escaneos | Rate limit, deduplicación y cooldown |
| Carga masiva pública | CDN, caché y límites |
| Crecimiento del historial | Particionado o archivado futuro |
| Correos excesivos | Cola, reintento limitado y agrupación |
| Fotos voluminosas | Límites, derivadas y almacenamiento S3 |
| Enumeración | Claves aleatorias y respuestas uniformes |
| Base PostgreSQL única | Observabilidad y escalado vertical antes de particionar |

## 13. Arquitectura de pruebas

Cobertura objetivo: 80 % global; controles críticos con cobertura de ramas superior.

### Unitarias

- Generación de claves públicas.
- Transiciones de estado de identificadores.
- Resolución pública.
- Proyección pública.
- Autorización por propietario.
- Cooldown de notificaciones.
- Privacidad de campos.

### Integración

- Prisma y PostgreSQL.
- Migraciones.
- Repositorio de identificadores.
- Adaptador de correo.
- Cargas S3 mediante emulador o adaptador falso.
- Colas si se habilitan.

### API

Supertest para:

- Registro y autenticación.
- Sesiones y revocación.
- Recuperación de contraseña.
- CRUD de mascotas.
- Verificación de propiedad.
- Privacidad pública.
- Identificadores activos e inactivos.
- Sustituciones idempotentes.
- Escaneos repetidos.
- Contacto abusivo.
- Eliminación de datos.

### E2E

Playwright para:

- Registro y login.
- Gestión de mascota y perfil público.
- Carga y selección de fotografía.
- Crear QR y verificar resolución.
- Activar/desactivar perdida.
- Escaneo público sin autenticación.
- Prueba de que datos privados no aparecen.
- Sustitución y desactivación.

## 14. Observabilidad

V1 debe incluir:

- Logs estructurados.
- Request ID.
- Health liveness y readiness.
- Métricas de latencia y errores.
- Métricas de resolución pública.
- Métricas de entregas y fallos de correo.
- Alertas de base de datos y almacenamiento.
- Backups cifrados y prueba periódica de restauración.
- Migraciones desplegadas antes o durante el arranque controlado.

Los logs no deben contener contraseñas, tokens, datos privados ni mensajes completos de visitantes.

## 15. Transferencia de propiedad

La transferencia de propiedad queda fuera de V1.

No se implementará un endpoint ni un proceso de soporte informal que reasigne `Pet.ownerId` directamente.

> Nota de compatibilidad (2026-12-01): la reclamación de una chapa sin dueño (código de un solo uso, Producto 1) no es transferencia de una mascota existente, pero también asigna el propietario. Esta sección prohíbe reasignarlo sin un proceso diseñado y auditado. Pendiente de diseño: si una chapa ya reclamada puede pasar a otro propietario y si eso cuenta como transferencia. Ver §21 F.

Si se aprueba posteriormente:

- Se usará una solicitud temporal.
- El propietario anterior deberá autorizarla.
- El nuevo propietario deberá aceptar.
- Se registrará auditoría completa.
- Se definirán reglas para datos veterinarios y privados.
- El propietario anterior perderá acceso una vez completada la transición.

## 16. Eliminación de datos

- Eliminar una mascota elimina o desasocia sus datos privados según la política aprobada.
- Las referencias históricas se conservarán anonimizadas cuando exista obligación de auditoría.
- Eliminar una cuenta elimina o anonimizará recursos aplicables.
- Las solicitudes de contacto se retienen por el plazo aprobado.
- Eliminar una fotografía elimina original y derivados.
- Toda eliminación debe validar que no existan identificadores activos asociados.

## 17. Casos límite obligatorios

- PublicIdentifier inválido.
- Identificador desactivado.
- Identificador sustituido.
- Identificador revocado.
- Mascota eliminada.
- Mascota sin fotografía pública.
- Mascota perdida sin mensaje personalizado.
- Fotografía corrupta o pendiente.
- Acceso cruzado de propietarios.
- Escaneo repetido.
- Acceso desde bot o crawler.
- Contacto deshabilitado.
- Contacto spam.
- Cuenta eliminada.
- Usuario sin correo verificado.
- Sesión revocada.
- QR generado antes de que exista una URL definitiva.
- Sustitución concurrente.
- Reactivación de identificador sustituido.
- Falta de proveedor de correo.
- Falta temporal de almacenamiento.

## 18. Decisiones pendientes propuestas

Estas decisiones no están aprobadas hasta confirmarse explícitamente, salvo las filas Autenticación y Cookies, decididas el 2026-12-01 (ver §21 E):

| Tema | Recomendación inicial |
|---|---|
| Autenticación | JWT corto, refresh opaco en cookie segura — **Decidido 2026-12-01** (§21 E) |
| Verificación de correo | Obligatoria para cambios sensibles |
| Cookies | HttpOnly, Secure, SameSite — **Decidido 2026-12-01** (§21 E) |
| Datos públicos | Nombre, especie, fotografía principal aprobada y contacto autorizado |
| Datos privados | Veterinario, medicación, alergias y datos personales |
| Canal de contacto | Formulario interno protegido |
| Transferencia | Fuera de V1 |
| Sustitución | Máquinas de estados explícitas |
| Correo | Adaptador abstracto; proveedor pendiente |
| Almacenamiento | S3 compatible |
| Historial | 12 meses |
| Contactos | 90 días |
| Auditoría | 24 meses |
| Geolocalización | Fuera de V1 |
| Dominio | Pendiente |
| Residencia de datos | Pendiente según mercado objetivo |
| Despliegue | Contenedores detrás de reverse proxy |
| Pagos | Fuera de V1 |

> Nota de compatibilidad (2026-12-01): la fila Pagos sigue en "Fuera de V1", mientras §21 F define productos de pago único y suscripción anual. No se decide aquí si la venta entra en V1; la pasarela está pendiente. La fila Transferencia se entiende como se explica en §15 (reclamación de chapa). Residencia de datos sigue pendiente aunque el primer mercado ya esté decidido (Estados Unidos). El proveedor de correo comercial (CAN-SPAM) también está pendiente, y es distinto de los avisos de sistema. Ver §21 F.

## 19. Criterios de aceptación de la arquitectura

La Fase 0 estará completa cuando:

1. Se apruebe la matriz de privacidad pública.
2. Se apruebe el canal seguro de contacto.
3. Se apruebe la autenticación propuesta.
4. Se apruebe el ciclo de vida QR/NFC.
5. Se aprueben límites y retención de datos.
6. Se apruebe la relación Pet-User-Identification.
7. Se aprueben contratos REST y formato de errores.
8. Se apruebe el plan de pruebas críticas.
9. Se confirme el dominio y residencia inicial.
10. Se confirme el proveedor de correo y almacenamiento.

## 20. Plan de fases

### Fase 1 — Fundaciones

- Monorepo.
- Docker.
- PostgreSQL.
- Prisma.
- NestJS.
- Vue.
- CI básico.
- OpenAPI inicial.

Criterio: entorno reproducible y migraciones válidas.

### Fase 2 — Identidad y mascotas

- Registro.
- Login.
- Sesiones.
- Perfil privado.
- CRUD de mascotas.
- Separación pública y privada.

Criterio: no existen accesos cruzados entre propietarios.

### Fase 3 — Identificadores

- PublicIdentifier.
- Estados.
- QR.
- NFC NDEF.
- Sustitución.
- URL permanente.

Criterio: QR/NFC resuelven el mismo perfil y mantienen estado correcto.

### Fase 4 — Perfil público

- Página móvil.
- Proyección pública.
- Contacto protegido.
- Diseño responsive.

Criterio: los datos privados no pueden aparecer en ninguna prueba pública.

### Fase 5 — Mascota perdida

- Estado perdido.
- Mensaje personalizado.
- Preferencias.
- Cooldown.
- Entregas de correo.

Criterio: una consulta genera como máximo el aviso configurado.

### Fase 6 — Historial y calidad

- Escaneos mínimos.
- Panel privado.
- Auditoría.
- Pruebas de seguridad.
- E2E.
- Observabilidad.

Criterio: controles críticos aprobados y cobertura global de al menos 80 %.

> Nota de compatibilidad (2026-12-01): ninguna fase cubre los productos de §21 F: pedidos e impresión, códigos de reclamación, suscripción Plus ni pagos. Las Fases 5 y 6 incluyen avisos y entregas de correo como funciones base, que §21 F reserva al Plus. Pendiente de decisión: en qué fase o versión entran los productos 1, 2 y Plus. El marco IA sigue en V2, como indica §21 C. Ver §21 F.

---

## 21. Decisiones del dueño y hoja de ruta

Estas decisiones complementan la especificación. Lo que siga pendiente sigue sujeto a la sección 18; de la sección 18 solo quedan decididas las filas Autenticación y Cookies (ver E).

| Bloque | Estado | Alcance |
|---|---|---|
| A. Foto de perfil | Decidido | Complementa las secciones 3 y 11 |
| B. Página pública personalizada | Decidido para V1 | Incluye una dependencia pendiente de aprobación |
| C. Marco híbrido con IA | Decidido para V2 | Fuera de V1 |
| D. Otras ideas de IA | Sin decidir | Ideas para más adelante |
| E. Seguridad y publicación | Decidido | Complementa las secciones 7, 10 y 18 |
| F. Modelo de negocio y productos | Decidido | Complementa las secciones 2, 3 y 18; impacto en el modelo de datos pendiente de diseño; idioma decidido el 2026-12-02 |
| G. Ideas por decidir (de la competencia) | Sin decidir | Ideas para evaluar; no son requisitos |
| H. Visión a futuro (no V1) | Visión; no aprobado para implementar | Fuera de V1; nada de esta sección se implementa ahora |

### A. Foto de perfil

Fecha: 2026-12-01 · Decidido por el dueño

- Opcional al crear la mascota, pero muy recomendada: si no hay foto, se avisa de que el perfil está incompleto.
- En V1 hay una foto principal; la galería se añadirá después.
- La foto es privada hasta que el dueño la apruebe como pública.
- Se eliminan los metadatos EXIF y la ubicación.
- Formatos JPG, PNG o WebP, de hasta 10 MB.
- Recorte cuadrado.
- Si no hay foto, se muestra una silueta según la especie.
- En V1 solo la foto principal; la galería (hasta 10 fotos, §3 y §11) pasa a V2.

> Nota de compatibilidad (2026-12-01): "la foto es privada hasta que el dueño la apruebe" no encaja con el Producto 1, que se imprime con foto y se entrega sin cuenta: nadie puede aprobarla antes de imprimir. Pendiente de decisión: si la foto impresa se aprueba al hacer el pedido u otra forma. Ver §21 F.

### B. Página pública personalizada (V1)

Fecha: 2026-12-01 · Decidido por el dueño

La página pública es personalizada, no una plantilla genérica.

- **Paleta de color:** 5–6 colores extraídos de la foto con un algoritmo, sin IA (sustituido el 2026-12-01: ver Diseño aprobado). Se calcula al subir la foto y se guarda con el perfil. Sus roles son acento, fondo, texto y decoración. El contraste WCAG AA está garantizado, con ajuste automático. Si la foto es oscura, clara o en escala de grises, o si no hay foto, se usa una base neutra cálida (sustituido el 2026-12-01: ver Diseño aprobado). El dueño puede ajustar el acento.
- **Decoración y marco generativos (SVG):** la semilla es estable por mascota, así que son iguales siempre para la misma mascota y distintos entre mascotas. Los motivos dependen de la especie y usan los colores de la misma paleta.
- **Estados:** normal; mascota perdida (con más urgencia); identificador inválido o desactivado (respuesta neutral).
- **Tono de referencia:** la tarjeta de Google Sites del dueño, cálida, cercana y hecha a mano. La tipografía manuscrita se usa solo en titulares.
- **Contacto:** mediante formulario protegido. El teléfono solo se muestra si el dueño lo activa.
- **Pendiente:** la nueva dependencia para extraer la paleta necesita aprobación del dueño.

#### Diseño aprobado (2026-12-01)

Fecha: 2026-12-01 · Decidido por el dueño

Fuente externa al repositorio (no es un enlace del repo): /home/francis/.orca/bots/design/pet_tag/pagina-publica/ (RESUMEN.md)

- Paleta calculada en el servidor al subir la foto.
- 11 colores a partir de un matiz, con luminosidades fijadas para cumplir AA.
- El color se toma priorizando al animal (punto focal), no el fondo.
- Fondo siempre claro; sin modo oscuro en V1.
- Foto gris o sin foto: paleta de marca ámbar y terracota.
- Modo perdida: banda roja fija, que no cambia con la foto, y botón de contacto más grande, antes del mensaje.
- Tipografía: Caveat Brush solo en titulares; Nunito en el resto.
- Teléfono oculto salvo opt-in, con aviso de visibilidad.
- Formulario de contacto: mensaje obligatorio; nombre y email opcionales; retención de 90 días.
- Editor del dueño: slider de matiz, punto focal y "otra decoración".
- Datos públicos: solo los de la lista pública de §3, sin edad ni sexo.
- Cada página conserva su versión de decoración hasta que el dueño pida otra.

> Nota de compatibilidad (2026-12-01): esta sección no distingue productos. Según §21 F, el editor del dueño y el diseño personalizado son del Producto 2, y el Producto 1 se rellena al imprimir. Pendiente de decisión: si la página del Producto 1 lleva paleta y decoración personalizadas, y si la banda de modo perdida es para todos los productos o solo para los de pago. Ver §21 F.

### C. Marco híbrido con IA (V2, fuera de V1)

Fecha: 2026-12-01 · Decidido por el dueño · Decidido para V2; no forma parte de V1.

- La paleta se sigue calculando en local.
- El prompt se arma solo con especie, paleta en hexadecimal, estilo y modo (normal o perdida).
- La foto y los datos personales nunca se envían a la IA.
- El resultado es solo el marco, con el centro transparente y sin texto. Se genera una vez y se reutiliza para combinaciones parecidas.
- Si la IA falla, se usa como alternativa la decoración generativa de V1.
- **Pendiente para V2:** proveedor de IA, coste y estilos disponibles.

Plantilla del prompt, con marcadores de posición:

```
Decorative hand-drawn frame for a pet profile, {especie} theme, {estilo} style, colors {colores}, transparent empty center, no text, no animals, {modo_o_motivos}
```

Ejemplo literal:

```
Decorative hand-drawn frame for a pet profile, dog theme, watercolor brush style, colors #C8432F, #1E1A1A, #E8C9A0, #F7F3EE, transparent empty center, no text, no animals, soft paw prints and organic waves
```

Corregido el 2026-12-01 por decisión del dueño: el prompt no usa el sexo de la mascota.

### D. Otras ideas de IA para más adelante (sin decidir)

Ideas sin decidir; no son requisitos ni están aprobadas.

- Recorte del fondo de la foto.
- Sugerencia del mensaje de búsqueda.
- Detección de especie y color.
- Moderación de fotos.

### E. Seguridad y publicación

Fecha: 2026-12-01 · Decidido por el dueño

- Sin licencia (todos los derechos reservados).
- Swagger desactivado en producción.
- Web y API en el mismo dominio (cookie SameSite=Strict).
- Contraseñas solo con Argon2id (@node-rs/argon2). (Actualizado el 2026-12-06 por decisión del dueño: bcrypt y el rehash progresivo desde bcrypt se retiran porque no había usuarios reales. Antes de desplegar sobre una base de datos con datos, la consulta de hashes de contraseña que no empiecen por `$argon2id$` debe devolver 0.)
- Refresh token opaco en cookie HttpOnly, con sesiones revocables.
- Límite de intentos con @nestjs/throttler.

### F. Modelo de negocio y productos

Fecha: 2026-12-01 · Decidido por el dueño

**Mercado**

- Primer mercado: Estados Unidos. Moneda: USD.
- Pendiente: idioma (inglés o bilingüe), precios, pasarela de pago, leyes de privacidad estatales (p. ej. CCPA/CPRA) y correo comercial (CAN-SPAM) (idioma decidido el 2026-12-02: ver Idioma y dominio).

**Productos**

- **Producto 1, chapa básica (pago único).** Se imprime y entrega con nombre, foto y contacto. El cliente no necesita cuenta. La página la rellena pet_tag al imprimir y apunta igualmente a `/p/<clave>`. Incluye un código para reclamar el perfil y pasar al Producto 2 o 3.
- **Producto 2, chapa con perfil (pago único).** Cuenta propia y permanente: editar datos, foto, diseño personalizado y modo perdida.
- **Producto 3, Plus (suscripción anual).** Avisos al escanear, campaña de búsqueda, varias chapas y, en V2, el marco IA (§21 C).

**Regla de continuidad**

- Ninguna chapa deja de funcionar. Al vencer el Plus, la chapa vuelve al nivel del producto que tenga, sin perder datos.
- Descartados: el perfil que caduca, y el QR estático con los datos dentro, porque expone el teléfono y no se puede actualizar.

**Impacto en el modelo de datos (pendiente de diseño; no aprobado ni implementado)**

- Chapa sin dueño, con código de reclamación de un solo uso.
- Plan o derechos por cuenta o mascota, con fecha de vencimiento.
- Registro de pedidos o de impresión.

**Contexto de competencia (sin precios)**

- PetHub: perfil básico gratis y premium por suscripción.
- Life360: chapa QR de pago único; su negocio está en el GPS por suscripción.
- Placas baratas en marketplaces.
- Diferenciación: página personalizada con la paleta de la foto, contacto sin exponer el teléfono, y privacidad.

**Idioma y dominio**

Fecha: 2026-12-02 · Decidido por el dueño

- Producto bilingüe: inglés por defecto, y español.
- La página pública se muestra en el idioma del navegador de quien escanea, con selector manual.
- Dominio: pendiente; debe ser definitivo antes de imprimir chapas reales.

### G. Ideas por decidir (de la competencia)

Fecha: 2026-12-02 · Estado: Sin decidir

Ideas para evaluar; no son requisitos ni están aprobadas.

**Prioritarias (prioridad)**

1. Botón "Lo tengo yo" para quien encuentra a la mascota.
2. Cartel de "Se busca" imprimible, con la paleta y el QR.
3. Alianza con refugios (chapa al adoptar), y canal de veterinarias y tiendas con chapas sin dueño.
4. Chapas NFC más QR, resistentes, con el nombre grabado de respaldo.
5. Avisos de escaneo con ciudad aproximada, en el Plus.

**Después**

- Compartir ubicación de forma voluntaria (nunca automática).
- Alerta a refugios cercanos.
- Compartir con la familia.
- Ficha médica con recordatorios.
- Programas municipales.
- Kits de regalo.

**Descartado** (decidido por el dueño, 2026-12-02): GPS automático de quien escanea.

**Lecciones**

- Dejar claro lo gratuito.
- No exponer el teléfono del dueño.

### H. Visión a futuro (no V1)

Fecha: 2026-12-02 · Estado: Visión; no aprobado para implementar

> Nada de esta sección se implementa ahora. No forma parte de V1 ni del alcance aprobado.

**GPS (posible V3)**

- Collar de un socio integrado por API, no hardware propio.
- Entidad Dispositivo separada de Identificación.
- Tabla de posiciones particionada por fecha, con PostGIS o TimescaleDB, retención corta (30–90 días) y fuera de la ruta de la página pública.
- La ubicación precisa es dato sensible (CCPA/CPRA): consentimiento explícito y borrado fácil.
- Es distinto de la ubicación de quien escanea, que sigue prohibida.

**Sector salud**

- Pulseras para personas con alzhéimer y otras enfermedades que provocan desorientación, reutilizando placas, página pública, contacto protegido y modo perdida.
- Requisitos a estudiar antes:
  - HIPAA, si se vende a proveedores de salud;
  - la regla de la FTC sobre notificación de brechas en apps de salud;
  - leyes estatales de datos de salud (p. ej. Washington My Health My Data);
  - el consentimiento del paciente o de su tutor;
  - si la pulsera no se considera dispositivo médico.

**Guía de arquitectura para no cerrar estas puertas**

Los módulos de identificadores, página pública, contacto y modo perdida no deben tener lógica que dependa de "mascota" más allá de lo necesario. Nada de esto se implementa ahora.

---

**Fin de la especificación revisada de PetTag.**
