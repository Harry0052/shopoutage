/**
 * Checkout outbox: bounded queue, at-least-once delivery, dead-letter path.
 * The consumer is idempotent by intent id, so replays and reordering converge.
 * Time is explicit (a tick counter), so behaviour is deterministic and testable.
 */
export interface OutboxMessage {
  intentId: string;
  attempts: number;
}

export type EnqueueResult = "accepted" | "duplicate" | "rejected-full";

export interface DeadLetter extends OutboxMessage {
  reason: string;
}

export interface OutboxOptions {
  capacity: number;
  maxAttempts: number;
}

export class Outbox {
  private readonly pending: OutboxMessage[] = [];
  private readonly known = new Set<string>();
  readonly deadLetters: DeadLetter[] = [];
  readonly delivered: string[] = [];

  constructor(private readonly options: OutboxOptions) {
    if (options.capacity < 1 || options.maxAttempts < 1) {
      throw new RangeError("capacity and maxAttempts must be at least 1");
    }
  }

  /** Backpressure: a full outbox refuses new work instead of growing. */
  enqueue(intentId: string): EnqueueResult {
    if (this.known.has(intentId)) {
      return "duplicate";
    }
    if (this.pending.length >= this.options.capacity) {
      return "rejected-full";
    }
    this.known.add(intentId);
    this.pending.push({ intentId, attempts: 0 });
    return "accepted";
  }

  get size(): number {
    return this.pending.length;
  }

  /**
   * Deliver the head message. `send` may throw (transport failure). A failed
   * message goes to the back of the queue until `maxAttempts`, then to the dead-letter list.
   * Returns false when the queue is empty.
   */
  pump(send: (intentId: string) => void): boolean {
    const message = this.pending.shift();
    if (!message) {
      return false;
    }
    message.attempts += 1;
    try {
      send(message.intentId);
      this.delivered.push(message.intentId);
    } catch (error) {
      if (message.attempts >= this.options.maxAttempts) {
        this.deadLetters.push({ ...message, reason: error instanceof Error ? error.message : String(error) });
      } else {
        this.pending.push(message);
      }
    }
    return true;
  }
}

/** Idempotent receiver: applies each intent id at most once however often it is delivered. */
export class IdempotentReceiver {
  private readonly applied = new Map<string, number>();
  readonly deliveries: string[] = [];

  receive(intentId: string, apply: () => void): "applied" | "ignored-duplicate" {
    this.deliveries.push(intentId);
    if (this.applied.has(intentId)) {
      return "ignored-duplicate";
    }
    apply();
    this.applied.set(intentId, this.deliveries.length);
    return "applied";
  }
}
