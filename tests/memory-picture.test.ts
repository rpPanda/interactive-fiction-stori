import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  MemoryPicture,
  memoryPictureState,
  type MemoryPictureData,
  type MemoryPictureReservation,
} from "@/app/t/[slug]/read/MemoryPicture";

const css = readFileSync(path.resolve("app/t/[slug]/read/memory-picture.module.css"), "utf8");

function blockOf(source: string, selector: string) {
  const start = source.indexOf(selector);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  const open = source.indexOf("{", start);
  let depth = 0;

  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    if (source[i] === "}" && --depth === 0) return source.slice(open + 1, i);
  }
  throw new Error(`${selector} is not closed`);
}

const picture: MemoryPictureData = {
  src: "/fixtures/archive.webp",
  alt: "Rain-dark windows above the archive entrance.",
  placeName: "The Archive",
  width: 1536,
  height: 1024,
};

const reservation: MemoryPictureReservation = {
  placeName: "The Archive",
  width: 600,
  height: 900,
};

const render = (props: Parameters<typeof MemoryPicture>[0]) => renderToStaticMarkup(createElement(MemoryPicture, props));

describe("MemoryPicture", () => {
  it("uses picture dimensions and the reserved ratio for arrived art", () => {
    const html = render({ picture, reserve: reservation });

    expect(html).toContain('data-variant="plate"');
    expect(html).toContain('src="/fixtures/archive.webp"');
    expect(html).toContain('alt="Rain-dark windows above the archive entrance."');
    expect(html).toContain('width="1536"');
    expect(html).toContain('height="1024"');
    expect(html).toContain("aspect-ratio:600 / 900");
    expect(html).toContain("<figcaption");
    expect(html).toContain(">The Archive</figcaption>");
    expect(html).not.toContain("<button");
  });

  it("uses the picture's own dimensions without a reservation", () => {
    const html = render({ picture });

    expect(html).toContain('width="1536"');
    expect(html).toContain('height="1024"');
    expect(html).not.toContain("aspect-ratio");
  });

  it("keeps an invisible, dimensioned slot when late art is expected", () => {
    const html = render({ picture: null, reserve: reservation });

    expect(html).toContain('data-variant="plate"');
    expect(html).toContain('style="aspect-ratio:600 / 900"');
    expect(html).toContain('aria-hidden="true">The Archive</figcaption>');
    expect(html).not.toContain("<img");
  });

  it("collapses a failed picture and ignores a stale failure for different art", () => {
    expect(memoryPictureState(picture.src, { src: picture.src, status: "failed" })).toBe("failed");
    expect(memoryPictureState("/new-picture.webp", { src: picture.src, status: "failed" })).toBe("loading");
    expect(memoryPictureState(null, null)).toBe("loading");
    expect(memoryPictureState(picture.src, { src: picture.src, status: "ready" })).toBe("ready");
  });

  it("keeps the ruled frame and night treatment on the image", () => {
    const image = blockOf(css, ".image");
    expect(image).toContain("object-fit: cover");

    const ruled = blockOf(css, ':global([data-frame="ruled"]) .image');
    expect(ruled).toContain("padding: 5px");
    expect(ruled).toContain("border: 2px solid var(--rule)");

    const night = blockOf(css, ':global([data-dark]) .image');
    expect(night).toContain("mix-blend-mode: var(--night-plate-blend)");
    expect(night).toContain("filter: brightness(0.74) contrast(0.95)");
  });

  it("renders nothing for missing art without a reservation or when interior pictures are off", () => {
    expect(render({ picture: null })).toBe("");
    expect(render({ picture, off: true })).toBe("");
    expect(render({ picture: null, reserve: reservation, off: true })).toBe("");
  });

  it("renders a noninteractive thumbnail with descriptive alt and no duplicate caption", () => {
    const html = render({ picture, variant: "thumbnail" });

    expect(html).toContain('data-variant="thumbnail"');
    expect(html).toContain('alt="Rain-dark windows above the archive entrance."');
    expect(html).not.toContain("<figcaption");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<a ");
  });
});
