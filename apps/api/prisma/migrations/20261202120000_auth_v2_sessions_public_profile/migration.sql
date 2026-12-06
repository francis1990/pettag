-- Auth v2 (lote 5): sesiones con refresh rotatorio y perfil público privado por defecto.
-- SQL ajustado a mano (aprobado por el dueño el 2026-12-02): familyId se añade en 3 pasos para
-- no fallar si user_sessions tuviera filas. Se ejecuta en una sola transacción (Prisma/PG).

-- user_sessions: columnas nuevas (familyId primero como NULL)
ALTER TABLE "user_sessions" ADD COLUMN "familyId" TEXT,
ADD COLUMN "lastUsedAt" TIMESTAMP(3),
ADD COLUMN "replacedById" TEXT,
ADD COLUMN "rotatedAt" TIMESTAMP(3);

-- Relleno: el código anterior nunca escribía sesiones; si hubiera filas, cada una es su propia
-- familia y queda revocada (no hay refresh válido que conservar).
UPDATE "user_sessions" SET "familyId" = "id", "revokedAt" = COALESCE("revokedAt", CURRENT_TIMESTAMP);

ALTER TABLE "user_sessions" ALTER COLUMN "familyId" SET NOT NULL;

-- pet_public_profiles: privado por defecto. Las filas existentes conservan publicName,
-- publicSpecies y publicBreed (decisión del dueño), pero quedan inactivas.
ALTER TABLE "pet_public_profiles" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "publicName" DROP NOT NULL,
ALTER COLUMN "publicSpecies" DROP NOT NULL;

UPDATE "pet_public_profiles" SET "isActive" = false;

-- CreateIndex
CREATE UNIQUE INDEX "user_sessions_refreshTokenHash_key" ON "user_sessions"("refreshTokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "user_sessions_replacedById_key" ON "user_sessions"("replacedById");

-- CreateIndex
CREATE INDEX "user_sessions_familyId_idx" ON "user_sessions"("familyId");

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_replacedById_fkey" FOREIGN KEY ("replacedById") REFERENCES "user_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
