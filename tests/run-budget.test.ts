import { describe, expect, it } from "vitest";
import { BuildBudget, BuildHalt, RunBudget } from "@/src/llm/budget";

const above = (capUsd: number) => new BuildBudget({ check: async () => ({ spentUsd: 0, capUsd, stopped: false }) });

describe("a run's budget", () => {
  it("holds every call to its worst case by default, as a builder stage's cap is", async () => {
    const run = new RunBudget(0.3);
    const first = await run.admit(0.2);
    await expect(run.admit(0.2)).rejects.toBeInstanceOf(BuildHalt);
    first();
  });

  describe("that admits per call (an agent's run)", () => {
    it("reserves a call's worst case only while it is in flight and counts what it cost after, so the cap is spent by cost", async () => {
      const run = new RunBudget(0.5, undefined, { perCall: true });
      // Each call may cost $0.40 at most and costs $0.0625: held to its worst case, only the first two would go out (the third needs $0.4 of what is left of $0.5 after $0.125);
      // here eight go out, which is $0.5, and the run is at its cap.
      let admitted = 0;
      for (;;) {
        let release: () => void;
        try {
          release = await run.admit(0.4);
        } catch (e) {
          expect(e).toBeInstanceOf(BuildHalt);
          break;
        }
        admitted += 1;
        run.note(0.0625);
        release();
      }
      expect(admitted).toBe(8);
      expect(run.halt).toMatchObject({ reason: "cap" });
    });

    it("never lets a run pass its cap by more than the worst case of one call, whatever calls are in flight", async () => {
      const cap = 0.3;
      const worst = 0.2;
      const run = new RunBudget(cap, undefined, { perCall: true });
      // Two calls are in flight with $0.2 each: the second was admitted with $0.2 in flight, which is under the cap; the third finds $0.4 and is refused.
      const first = await run.admit(worst);
      const second = await run.admit(worst);
      await expect(run.admit(worst)).rejects.toBeInstanceOf(BuildHalt);
      // If both cost their worst case the run has spent $0.4: the cap and the one call admitted last.
      run.note(worst);
      run.note(worst);
      first();
      second();
      expect(0.4).toBeLessThanOrEqual(cap + worst);
      // What is spent keeps it shut: a halted budget refuses every later call.
      await expect(run.admit(0.01)).rejects.toBeInstanceOf(BuildHalt);
    });

    it("still holds the budget above it to each call's worst case, which a build's or a reader's cap needs", async () => {
      const build = above(0.25);
      const run = new RunBudget(0.3, build, { perCall: true });
      const first = await run.admit(0.2);
      // The run itself would admit a second call; the build above would pass its cap, so it is the build that refuses, and the run's own reservation is let go.
      await expect(run.admit(0.2)).rejects.toBeInstanceOf(BuildHalt);
      expect(run.halt).toBeNull();
      expect(build.halt).toMatchObject({ reason: "cap" });
      first();
    });
  });
});
