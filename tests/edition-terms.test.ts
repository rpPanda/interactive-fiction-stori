import { describe, expect, it } from "vitest";
import { isCanon, OFFERED_CANONS } from "@/app/t/[slug]/edition/terms";

describe("the terms Your edition offers", () => {
  it("offers only the two closeness options the engine plans today, and refuses the third", () => {
    expect(OFFERED_CANONS).toEqual(["keep", "depart"]);
    expect(isCanon("depart")).toBe(true);
    expect(isCanon("after")).toBe(false);
  });
});
