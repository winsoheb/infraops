# InfraOps Database Documentation

## 1. Overview
The InfraOps storage architecture is built on PostgreSQL 16 utilizing Prisma ORM. All primary keys are UUIDs (`@db.Uuid`) and all temporal timestamps utilize timezone-aware formats (`@db.Timestamptz`).

---

## 2. Entity-Relationship Model

```mermaid
erDiagram
    Role ||--o{ User : "has many"
    Role ||--o{ RolePermission : "contains"
    Permission ||--o{ RolePermission : "assigned to"
    User ||--o{ AuditLog : "records"
    
    Asset ||--o{ AssetGroupMember : "belongs to"
    AssetGroup ||--o{ AssetGroupMember : "groups"
    Asset ||--o| Server : "specialized as"
    Asset ||--o{ DiscoveryJob : "origin of"
    Asset ||--o{ AuditLog : "target of"
    
    ServerCredential ||--o{ Server : "authenticates"
```

---

## 3. Data Dictionary

### 3.1 `users`
Stores system operators, administrators, and automated service accounts.
- `id` (UUID, PK): Unique user identifier.
- `email` (VarChar 255, Unique): Login address.
- `passwordHash` (VarChar 255): Argon2/Bcrypt hashed password.
- `firstName`, `lastName` (VarChar 100): User's legal names.
- `isActive` (Boolean): Access toggle.
- `roleId` (UUID, FK -> `roles.id`): Assigned RBAC role.
- `createdAt`, `updatedAt` (Timestamptz): Timestamps.

### 3.2 `roles` & `permissions`
Granular Role-Based Access Control.
- `roles`: `id`, `name` (e.g. `SUPER_ADMIN`, `OPERATOR`), `description`.
- `permissions`: `id`, `name` (e.g. `servers:read`, `servers:write`, `discovery:execute`).
- `role_permissions`: Join table linking `roleId` and `permissionId`.

### 3.3 `assets`
Polymorphic infrastructure base entity.
- `id` (UUID, PK): Unique asset identifier.
- `name` (VarChar 255): Display name.
- `type` (Enum): `SERVER`, `CLOUD_INSTANCE`, `PROXMOX_VM`, `DESKTOP`, `DOCKER_CONTAINER`, `WEBSITE`.
- `status` (Enum): `ONLINE`, `OFFLINE`, `DEGRADED`, `MAINTENANCE`, `UNKNOWN`.
- `ipAddress` (VarChar 45): Primary IPv4 or IPv6 address.
- `macAddress` (VarChar 17): Hardware MAC address.
- `location` (VarChar 100): Datacenter or office physical location.
- `tags` (String Array): Categorization tags.

### 3.4 `servers`
Extended server attributes for bare-metal and virtual machine assets.
- `id` (UUID, PK): Unique server record.
- `assetId` (UUID, FK -> `assets.id`, Unique): 1-to-1 relationship with `assets`.
- `hostname` (VarChar 255): FQDN or hostname.
- `osType` (VarChar 50): OS family (`Ubuntu`, `Debian`, `RHEL`, `Windows`).
- `osVersion`, `kernelVersion` (VarChar 100): Detailed OS kernel versions.
- `cpuCores` (Int): Core count.
- `ramTotalMb` (BigInt): Total physical/virtual RAM in megabytes.
- `diskTotalGb` (Float): Total disk capacity in gigabytes.
- `sshPort` (Int, Default 22): Configured remote port.
- `credentialId` (UUID, FK -> `server_credentials.id`): Bound credential.
- `lastDiscoveredAt` (Timestamptz): Timestamp of most recent discovery run.

### 3.5 `server_credentials`
Stores encrypted credentials for remote access.
- `id` (UUID, PK): Unique credential identifier.
- `name` (VarChar 100): Reference label.
- `authType` (Enum): `PASSWORD`, `SSH_KEY`, `CERTIFICATE`.
- `username` (VarChar 100): Remote SSH/system username.
- `encryptedSecret` (Text): AES-256-GCM encrypted password or private key.
- `keyPassphrase` (Text, Optional): Encrypted private key passphrase.

### 3.6 `discovery_jobs`
Audit trail and execution state of background discovery operations.
- `id` (UUID, PK): Unique job identifier.
- `targetRange` (VarChar 255): Target CIDR or hostname (e.g. `10.0.0.0/24`).
- `status` (Enum): `PENDING`, `QUEUED`, `RUNNING`, `COMPLETED`, `FAILED`, `CANCELLED`.
- `triggeredBy` (VarChar 100): Initiating user or automated cron.
- `resultSummary` (Text): Structured summary of discovered entities.
- `errorDetails` (Text): Diagnostics in case of failure.
- `startedAt`, `completedAt` (Timestamptz): Job duration tracking.

### 3.7 `audit_logs`
Immutable compliance log.
- `id` (UUID, PK): Unique audit event ID.
- `userId` (UUID, FK -> `users.id`): Performing actor.
- `action` (VarChar 100): Action code (e.g., `SERVER_CREATE`, `JOB_TRIGGER`).
- `resourceType` (VarChar 100): Target resource type.
- `resourceId` (VarChar 100): Affected entity ID.
- `details` (Text / JSON): Change payload or operational parameters.
- `ipAddress` (VarChar 45): Originating client IP.
- `createdAt` (Timestamptz): Immutable timestamp.

---

## 4. Database Migrations Workflow

### Applying Migrations inside Docker
```bash
docker-compose exec backend npx prisma migrate dev --name <migration_name> --schema=../prisma/schema.prisma
```

### Generating Prisma Client
```bash
docker-compose exec backend npx prisma generate --schema=../prisma/schema.prisma
```
