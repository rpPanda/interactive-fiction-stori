import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MemoryPicture, type MemoryPictureData, type MemoryPictureReservation } from "@/app/t/[slug]/read/MemoryPicture";

const picture: MemoryPictureData = {
  src: "/fixtures/archive.webp",
  alt: "Rain-dark windows above the archive entrance.",
  placeName: "The Archive",
  width: 1536,
  height: 1024,
};

const reservation: MemoryPictureReservation = {
  placeName: "The Archive",
  width: 1536,
  height: 1024,
};

const render = (props: Parameters<typeof MemoryPicture>[0]) => renderToStaticMarkup(createElement(MemoryPicture, props));

describe("MemoryPicture", () => {
  it("renders a plate with the data alt, intrinsic dimensions, and one place caption", () => {
    const html = render({ picture });

    expect(html).toContain('data-variant="plate"');
    expect(html).toContain('src="/fixtures/archive.webp"');
    expect(html).toContain('alt="Rain-dark windows above the archive entrance."');
    expect(html).toContain('width="1536"');
    expect(html).toContain('height="1024"');
    expect(html).toContain("<figcaption");
    expect(html).toContain(">The Archive</figcaption>");
    expect(html).not.toContain("<button");
  });

  it("keeps an invisible, dimensioned slot when late art is expected", () => {
    const html = render({ picture: null, reserve: reservation });

    expect(html).toContain('data-variant="plate"');
    expect(html).toContain('style="aspect-ratio:1536 / 1024"');
    expect(html).toContain('aria-hidden="true">The Archive</figcaption>');
    expect(html).not.toContain("<img");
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
