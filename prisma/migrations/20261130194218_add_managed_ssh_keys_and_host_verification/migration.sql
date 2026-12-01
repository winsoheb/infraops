-- CreateEnum
CREATE TYPE "CredentialStatus" AS ENUM ('ACTIVE', 'ROTATED', 'REVOKED');

-- AlterTable
ALTER TABLE "server_credentials" ADD COLUMN     "assetGroupId" UUID,
ADD COLUMN     "createdByUserId" UUID,
ADD COLUMN     "fingerprint" VARCHAR(128),
ADD COLUMN     "isManaged" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "keyAlgorithm" VARCHAR(30),
ADD COLUMN     "publicKey" TEXT,
ADD COLUMN     "revokedAt" TIMESTAMPTZ,
ADD COLUMN     "rotatedFromId" UUID,
ADD COLUMN     "status" "CredentialStatus" NOT NULL DEFAULT 'ACTIVE';

-- AlterTable
ALTER TABLE "servers" ADD COLUMN     "environment" VARCHAR(50),
ADD COLUMN     "sshHostFingerprint" VARCHAR(128),
ADD COLUMN     "sshHostKeyAlgorithm" VARCHAR(50);

-- CreateIndex
CREATE INDEX "server_credentials_status_idx" ON "server_credentials"("status");

-- CreateIndex
CREATE INDEX "server_credentials_fingerprint_idx" ON "server_credentials"("fingerprint");

-- AddForeignKey
ALTER TABLE "server_credentials" ADD CONSTRAINT "server_credentials_assetGroupId_fkey" FOREIGN KEY ("assetGroupId") REFERENCES "asset_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;
