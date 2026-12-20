-- Align SignalEmbedding.updatedAt with prisma/schema.prisma (@updatedAt has no SQL default)
-- Safe no-op on fresh databases; drops legacy DEFAULT CURRENT_TIMESTAMP on transitioned Neon development databases.
ALTER TABLE "SignalEmbedding" ALTER COLUMN "updatedAt" DROP DEFAULT;
