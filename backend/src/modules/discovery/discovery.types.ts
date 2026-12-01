import { z } from "zod";

export const DISCOVERY_QUEUE_NAME = "infraops-discovery";

export const DISCOVERY_TYPES = [
  "FULL_INVENTORY",
  "FULL",
  "QUICK",
  "OS_INFO",
  "NETWORK",
  "SERVICES",
] as const;

export type DiscoveryType = (typeof DISCOVERY_TYPES)[number];

export const createDiscoveryJobSchema = z.object({
  assetId: z
    .string({ required_error: "assetId is required" })
    .trim()
    .min(1, "assetId cannot be empty"),
  discoveryType: z.enum(DISCOVERY_TYPES, {
    errorMap: () => ({
      message: `discoveryType must be one of: ${DISCOVERY_TYPES.join(", ")}`,
    }),
  }),
  requestedBy: z
    .string({ required_error: "requestedBy is required" })
    .trim()
    .min(1, "requestedBy cannot be empty"),
});

export type CreateDiscoveryJobInput = z.infer<typeof createDiscoveryJobSchema>;

export type DiscoveryJobPayload = CreateDiscoveryJobInput;

export interface DiscoveryJobResult {
  jobId: string;
  assetId: string;
  discoveryType: DiscoveryType;
  requestedBy: string;
  status: "PENDING_IMPLEMENTATION";
  startedAt: string;
  completedAt: string;
  durationMs: number;
  message: string;
}

export interface QueuedDiscoveryJobData {
  jobId: string;
  status: string;
}

export interface DiscoveryJobStatusData {
  jobId: string;
  assetId: string;
  discoveryType: DiscoveryType;
  requestedBy: string;
  status: string;
  progress: number | object | string | boolean;
  createdAt: string;
  completedAt: string | null;
  errorMessage: string | null;
  result: DiscoveryJobResult | null;
}
