/** Structured logs, counters and trace-style run ids. No dependencies, browser safe. */
export type LogLevel = "info" | "warn" | "error";

export interface LogRecord {
  ts: string;
  level: LogLevel;
  runId: string;
  event: string;
  [field: string]: unknown;
}

/** 16 hex characters, stable for the same input. FNV-1a 64-bit over the input text. */
export function runIdFor(input: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(input)) {
    hash ^= BigInt(byte);
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, "0");
}

export class Telemetry {
  readonly records: LogRecord[] = [];
  private readonly counters = new Map<string, number>();

  constructor(
    readonly runId: string,
    private readonly now: () => string = () => new Date().toISOString()
  ) {}

  log(level: LogLevel, event: string, fields: Record<string, unknown> = {}): void {
    this.records.push({ ts: this.now(), level, runId: this.runId, event, ...fields });
  }

  inc(name: string, by = 1): void {
    this.counters.set(name, (this.counters.get(name) ?? 0) + by);
  }

  jsonLines(): string {
    return this.records.map((record) => JSON.stringify(record)).join("\n") + (this.records.length ? "\n" : "");
  }

  /** Prometheus text exposition format. */
  metricsText(): string {
    return [...this.counters.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([name, value]) => `# TYPE ${name} counter\n${name}{run_id="${this.runId}"} ${value}`)
      .join("\n")
      .concat("\n");
  }
}
