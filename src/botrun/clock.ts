// The time a bot reads by. Real runs use the wall clock; a dry run uses a virtual one that jumps to the next wake-up when
// every bot is asleep, so a story that takes a reader twenty minutes is walked in milliseconds, with its timings intact.
import type { Clock } from "./types";

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Time that only moves when everything is waiting for it. A sleep is a wake-up at a later virtual time; once the event
 * loop has nothing else to run, the earliest wake-up happens and time jumps to it. Work between sleeps takes no time.
 */
export class VirtualClock implements Clock {
  private time = 0;
  private order = 0;
  private timers: { at: number; order: number; wake: () => void }[] = [];
  private scheduled = false;

  now() {
    return this.time;
  }

  sleep(ms: number): Promise<void> {
    return new Promise((wake) => {
      this.timers.push({ at: this.time + Math.max(0, ms), order: this.order++, wake });
      this.schedule();
    });
  }

  private schedule() {
    if (this.scheduled) return;
    this.scheduled = true;
    setImmediate(() => {
      this.scheduled = false;
      const next = this.timers.sort((a, b) => a.at - b.at || a.order - b.order).shift();
      if (!next) return;
      this.time = Math.max(this.time, next.at);
      next.wake();
      if (this.timers.length) this.schedule();
    });
  }
}
