> **Nota:** Este documento queda sustituido por [PETTAG_SPECIFICATION.md](PETTAG_SPECIFICATION.md) v2.0. Sus reglas de trabajo del agente (sección 15) están en [docs/REGLAS_DE_TRABAJO.md](docs/REGLAS_DE_TRABAJO.md).

# PETTAG — Especificación funcional y técnica
**Versión:** 1.0 — Documento inicial de definición
**Estado:** Pendiente de revisión y aprobación técnica
**Alcance:** Primera versión exclusivamente para mascotas.

## 1. Visión del producto
PetTag es una plataforma web de identificación digital de mascotas mediante códigos QR y tecnología NFC.

Su objetivo es facilitar la identificación de una mascota y permitir que cualquier persona que la encuentre pueda consultar información autorizada y contactar con su propietario.

El sistema debe ser sencillo, accesible desde dispositivos móviles, seguro y preparado para crecer.

## 2. Alcance del proyecto

### Incluido en V1

- Registro de propietarios.
- Autenticación de usuarios.
- Gestión de múltiples mascotas por propietario.
- Creación de perfiles digitales.
- Fotografías de mascotas.
- Generación de identificadores QR.
- Compatibilidad con etiquetas NFC.
- Perfiles públicos accesibles mediante URL.
- Gestión de información pública y privada.
- Modo mascota perdida.
- Notificaciones al propietario.
- Historial de escaneos.
- Panel privado de administración de mascotas.

### Fuera del alcance de V1

- Identificación de personas.
- Identificación de objetos.
- Red social de mascotas.
- Marketplace.
- Aplicaciones móviles nativas.
- Funcionalidades que no hayan sido aprobadas expresamente.
La arquitectura podrá facilitar futuras ampliaciones, pero no deben implementarse estos módulos ahora.

## 3. Usuarios y roles

### Propietario
Puede:

- Crear una cuenta.
- Iniciar y cerrar sesión.
- Registrar mascotas.
- Modificar sus datos.
- Gestionar fotografías.
- Consultar identificadores.
- Activar o desactivar el modo perdido.
- Consultar los escaneos.
- Configurar la información pública.

### Visitante
No necesita registrarse.

Puede:

- Escanear un QR.
- Acceder al perfil público.
- Consultar información autorizada.
- Ver si la mascota está perdida.
- Contactar con el propietario mediante los mecanismos habilitados.

### Administrador
Rol reservado para futuras necesidades de administración y soporte de la plataforma. No implementar un panel administrativo complejo sin aprobación.

## 4. Gestión de mascotas
Cada mascota tendrá un perfil con información como:

- Identificador interno.
- Nombre.
- Especie.
- Raza.
- Sexo.
- Fecha de nacimiento o edad aproximada.
- Peso (opcional).
- Color y características físicas.
- Fotografía principal.
- Fotografías adicionales.
- Descripción.
- Información veterinaria relevante (opcional).
- Alergias (opcional).
- Medicación (opcional).
- Datos de contacto autorizados.
Los campos deben poder ampliarse en el futuro sin comprometer la estructura del sistema.

## 5. Identificación QR y NFC
Cada mascota podrá disponer de uno o varios identificadores físicos.

Cada identificador debe:

- Tener un identificador único.
- Estar asociado a una mascota.
- Disponer de un código QR.
- Poder asociarse a una etiqueta NFC.
- Permitir consultar el perfil público.
- Mantener su dirección pública permanente.

### Regla fundamental
La URL pública no debe depender de los datos modificables de la mascota.

Ejemplo conceptual:

`https://pettag.com/p/IDENTIFICADOR_UNICO`

El identificador debe ser aleatorio, no secuencial y difícil de adivinar.

La información podrá modificarse desde el panel sin necesidad de cambiar el QR o reprogramar la etiqueta NFC.

El sistema debe contemplar identificadores activos, desactivados y sustituidos.

## 6. Perfil público
El perfil público debe estar optimizado para móviles.

Debe mostrar:

- Fotografía principal.
- Nombre de la mascota.
- Especie y características.
- Información pública autorizada.
- Mensaje personalizado.
- Estado de mascota perdida.
- Opciones de contacto.
No debe mostrar información privada del propietario.

La configuración de privacidad debe aplicarse también a la API pública.

## 7. Modo mascota perdida
El propietario podrá activar o desactivar este modo.

Cuando esté activo:

- Aparecerá un aviso destacado.
- Se mostrará un mensaje de búsqueda.
- Se facilitarán los mecanismos de contacto autorizados.
- Se registrarán los nuevos escaneos.
- Se notificará al propietario cuando alguien consulte el perfil, según sus preferencias.
El sistema debe permitir modificar el mensaje de búsqueda.

## 8. Historial de escaneos
Registrar, cuando sea técnicamente posible:

- Identificador de la mascota.
- Identificador de la etiqueta.
- Fecha y hora.
- Tipo de acceso (QR o NFC, si puede determinarse).
- Información técnica mínima necesaria.
No almacenar datos personales innecesarios.

La geolocalización no debe activarse automáticamente ni asumirse como disponible. Si se incorpora, deberá solicitar consentimiento y aprobación.

## 9. Notificaciones
El sistema debe permitir notificar al propietario cuando alguien escanee el identificador.

Canales previstos:

- Correo electrónico.
- Otros canales en futuras versiones.
Las notificaciones deben ser configurables y evitar envíos excesivos.

## 10. Arquitectura tecnológica
Tecnologías previstas:

### Backend

- Node.js.
- TypeScript.
- NestJS.
- API REST.
- Prisma ORM.
- PostgreSQL.

### Frontend

- Vue 3.
- TypeScript.
- Vite.
- Tailwind CSS.

### Infraestructura

- Docker.
- Almacenamiento compatible con S3.
- GitHub Actions.
- Swagger / OpenAPI.

### Arquitectura de software

- Arquitectura hexagonal.
- DDD ligero.
- Separación de dominio, aplicación e infraestructura.
- Principios SOLID.
- Código mantenible y testeable.
El dominio no debe depender directamente de NestJS, Prisma ni de servicios externos.

## 11. Módulos iniciales

1. Users: usuarios y autenticación.
2. Pets: gestión de mascotas.
3. Identification: identificadores físicos.
4. QR: generación y validación de códigos.
5. Notifications: notificaciones.
6. ScanHistory: historial de escaneos.
Se podrán proponer módulos adicionales si existe una justificación técnica y funcional.

## 12. Seguridad

- Contraseñas almacenadas mediante algoritmos seguros de hashing.
- Autorización por propietario.
- Validación de entradas.
- Protección contra accesos no autorizados.
- Rate limiting.
- Protección de endpoints públicos.
- URLs de identificación difíciles de adivinar.
- Control de acceso a fotografías y archivos.
- Protección de datos personales.
- Registro de operaciones relevantes.
La información privada nunca debe exponerse mediante endpoints públicos.

## 13. Pruebas y calidad
Utilizar:

- Jest.
- Supertest.
- Vitest.
- Playwright.
Cobertura objetivo inicial: 80 %.

Incluir:

- Pruebas unitarias.
- Pruebas de integración.
- Pruebas E2E.
- Validación de permisos.
- Pruebas de generación y resolución de identificadores.
- Pruebas de privacidad.

## 14. Fases de desarrollo

### Fase 0 — Análisis y diseño

- Revisar requisitos.
- Diseñar arquitectura.
- Diseñar modelo de datos.
- Definir API.
- Identificar riesgos.
- Presentar decisiones técnicas pendientes.

### Fase 1 — Infraestructura

- Configurar repositorios y estructura.
- Docker.
- PostgreSQL.
- NestJS.
- Vue.
- Integración continua.

### Fase 2 — Usuarios y mascotas

- Registro.
- Autenticación.
- Gestión de mascotas.
- Panel privado.

### Fase 3 — Identificación

- Generación de identificadores.
- Generación QR.
- Resolución de URL permanente.
- Compatibilidad NFC.

### Fase 4 — Perfil público

- Página pública.
- Privacidad.
- Contacto.
- Diseño responsive.

### Fase 5 — Mascotas perdidas

- Activación.
- Mensajes.
- Notificaciones.

### Fase 6 — Historial y pruebas

- Registro de escaneos.
- Panel de actividad.
- Pruebas de seguridad.
- Pruebas E2E.

## 15. Reglas de trabajo para el agente

1. No implementar funcionalidades fuera del alcance aprobado.
2. No inventar requisitos.
3. Diferenciar requisitos confirmados de propuestas.
4. Consultar antes de tomar decisiones importantes de arquitectura.
5. Priorizar soluciones sencillas y mantenibles.
6. Mantener documentación técnica actualizada.
7. Implementar por fases.
8. No comenzar a escribir código hasta recibir aprobación del diseño técnico.
9. No introducir dependencias innecesarias.
10. Mantener la compatibilidad futura como criterio arquitectónico, sin desarrollar funcionalidades futuras.

## 16. Decisiones pendientes
El agente debe identificar y presentar propuestas para:

- Métodos de autenticación.
- Verificación de correo.
- Gestión de múltiples etiquetas por mascota.
- Proceso de transferencia de propiedad.
- Política de desactivación y sustitución de etiquetas.
- Proveedor de correo electrónico.
- Proveedor de almacenamiento.
- Política de conservación del historial.
- Política de privacidad y protección de datos.
- Dominio definitivo.
- Despliegue y alojamiento.
- Posibles planes gratuitos y de pago.
No asumir ninguna de estas decisiones como aprobada.

## 17. Criterio de aceptación del diseño
La Fase 0 estará completada cuando se entregue:

1. Documento de arquitectura.
2. Diagrama de componentes.
3. Estructura de carpetas.
4. Modelo entidad-relación.
5. Descripción de módulos.
6. Contratos de API.
7. Estrategia de seguridad.
8. Estrategia de pruebas.
9. Plan de implementación.
10. Lista de decisiones pendientes con sus respectivas recomendaciones.
El propietario del proyecto debe revisar y aprobar el diseño antes de comenzar la implementación.

---

**Fin de la especificación inicial de PetTag.**
