import { ReferencePos, applyConnectivity } from "../adapters/reference.js";
import type { DrillReport } from "../contracts/report.js";
import type { Scenario } from "../contracts/scenario.js";
import { ledgerKey } from "../core/ledger.js";
import { reconcile } from "../core/reconcile.js";
import { observeUntilStable } from "../core/stability.js";

/**
 * Run one reference-adapter drill entirely in memory (no filesystem, no Node-only APIs),
 * so the same engine runs in the CLI, in tests and in the browser demo.
 */
export function runReferenceDrill(scenario: Scenario): { report: DrillReport; virtualElapsedMs: number } {
  const pos = new ReferencePos();
  pos.reset(scenario);
  applyConnectivity(pos, scenario);
  const observed = observeUntilStable({
    poll: () => pos.poll(),
    same: (left, right) => ledgerKey(left) === ledgerKey(right),
    advance: () => undefined,
    deadlineMs: scenario.recoveryDeadlineMs,
    stabilityWindowMs: scenario.stabilityWindowMs,
    stepMs: 100
  });
  return { report: reconcile(scenario, observed), virtualElapsedMs: observed.elapsedMs };
}
