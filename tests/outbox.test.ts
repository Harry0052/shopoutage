import { describe, expect, it } from "vitest";
import { IdempotentReceiver, Outbox } from "../src/index.ts";

/** Small deterministic PRNG so shuffles are repeatable (no Math.random). */
function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

describe("idempotent delivery", () => {
  const intents = Array.from({ length: 40 }, (_, i) => `intent-${i + 1}`);

  function converge(stream: string[]): Map<string, number> {
    const ledger = new Map<string, number>();
    const receiver = new IdempotentReceiver();
    for (const id of stream) {
      receiver.receive(id, () => ledger.set(id, (ledger.get(id) ?? 0) + 1));
    }
    return ledger;
  }

  it("converges to one application per intent under duplicate and out-of-order replay", () => {
    const reference = converge(intents);
    for (const seed of [1, 7, 42, 2026]) {
      const random = lcg(seed);
      // at-least-once: every intent delivered 1-4 times, then shuffled
      const stream = intents.flatMap((id) => Array(1 + Math.floor(random() * 4)).fill(id) as string[]);
      for (let i = stream.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        [stream[i], stream[j]] = [stream[j] as string, stream[i] as string];
      }
      expect(stream.length).toBeGreaterThan(intents.length);
      const ledger = converge(stream);
      expect([...ledger.entries()].sort()).toEqual([...reference.entries()].sort());
      expect([...ledger.values()].every((count) => count === 1)).toBe(true);
    }
  });
});

describe("outbox", () => {
  it("applies backpressure when full and ignores re-enqueued ids", () => {
    const box = new Outbox({ capacity: 2, maxAttempts: 3 });
    expect(box.enqueue("a")).toBe("accepted");
    expect(box.enqueue("b")).toBe("accepted");
    expect(box.enqueue("c")).toBe("rejected-full");
    expect(box.enqueue("a")).toBe("duplicate");
    box.pump(() => undefined);
    expect(box.enqueue("c")).toBe("accepted");
    expect(box.size).toBe(2);
  });

  it("retries, then dead-letters a message that keeps failing, without blocking others", () => {
    const box = new Outbox({ capacity: 4, maxAttempts: 3 });
    box.enqueue("bad");
    box.enqueue("good");
    const attempts: string[] = [];
    while (
      box.pump((id) => {
        attempts.push(id);
        if (id === "bad") throw new Error("link down");
      })
    );
    expect(box.delivered).toEqual(["good"]);
    expect(box.deadLetters).toEqual([{ intentId: "bad", attempts: 3, reason: "link down" }]);
    expect(attempts.filter((id) => id === "bad")).toHaveLength(3);
  });

  it("rejects invalid options", () => {
    expect(() => new Outbox({ capacity: 0, maxAttempts: 1 })).toThrow(RangeError);
  });
});
