import { redisConnection } from "../../config/redis.js";
import { buildDemoDataset, type DemoDataset } from "./demo.seed.js";

const DEMO_TTL_SECONDS = 24 * 60 * 60;

function demoKey(sessionId: string): string {
  return `demo:dataset:${sessionId}`;
}

export async function initDemoDataset(sessionId: string): Promise<DemoDataset> {
  const dataset = buildDemoDataset(sessionId);
  await redisConnection.set(
    demoKey(sessionId),
    JSON.stringify(dataset),
    "EX",
    DEMO_TTL_SECONDS
  );
  return dataset;
}

export async function getDemoDataset(sessionId: string): Promise<DemoDataset | null> {
  const raw = await redisConnection.get(demoKey(sessionId));
  if (!raw) return null;
  return JSON.parse(raw) as DemoDataset;
}

export async function saveDemoDataset(dataset: DemoDataset): Promise<void> {
  await redisConnection.set(
    demoKey(dataset.sessionId),
    JSON.stringify(dataset),
    "EX",
    DEMO_TTL_SECONDS
  );
}

export async function deleteDemoDataset(sessionId: string): Promise<void> {
  await redisConnection.del(demoKey(sessionId));
}
