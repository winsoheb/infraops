import type { SshExecutor } from "../../discovery/discovery.types.js";
import { discoverLinuxNetwork } from "../../discovery/linux/network.discovery.js";
import type { NetworkRateResult } from "../monitoring.types.js";

export interface NetworkMetricSample {
  interfaceName: string;
  rxBytes: number;
  txBytes: number;
  rxPackets: number | null;
  txPackets: number | null;
  rxErrors: number | null;
  txErrors: number | null;
}

/**
 * Computes RX/TX byte rates from two consecutive counter samples.
 * Handles 32/64-bit counter resets or interface restarts safely.
 */
export function calculateNetworkTrafficRates(params: {
  previousRxBytes: number;
  previousTxBytes: number;
  previousCapturedAt: Date;
  currentRxBytes: number;
  currentTxBytes: number;
  currentCapturedAt: Date;
}): NetworkRateResult {
  const elapsedSeconds =
    (params.currentCapturedAt.getTime() - params.previousCapturedAt.getTime()) /
    1000;

  if (elapsedSeconds <= 0) {
    return { rxBytesPerSec: null, txBytesPerSec: null, counterReset: false };
  }

  if (
    params.currentRxBytes < params.previousRxBytes ||
    params.currentTxBytes < params.previousTxBytes
  ) {
    return { rxBytesPerSec: null, txBytesPerSec: null, counterReset: true };
  }

  const rxRate =
    Math.round(
      ((params.currentRxBytes - params.previousRxBytes) / elapsedSeconds) * 100
    ) / 100;
  const txRate =
    Math.round(
      ((params.currentTxBytes - params.previousTxBytes) / elapsedSeconds) * 100
    ) / 100;

  return {
    rxBytesPerSec: rxRate,
    txBytesPerSec: txRate,
    counterReset: false,
  };
}

export async function collectNetworkMetrics(
  ssh: SshExecutor
): Promise<NetworkMetricSample[]> {
  const network = await discoverLinuxNetwork(ssh);

  return network.interfaces
    .filter((i) => i.interfaceName !== "lo")
    .map((i) => ({
      interfaceName: i.interfaceName,
      rxBytes: i.rxBytes ?? 0,
      txBytes: i.txBytes ?? 0,
      rxPackets: i.rxPackets,
      txPackets: i.txPackets,
      rxErrors: i.rxErrors,
      txErrors: i.txErrors,
    }));
}
