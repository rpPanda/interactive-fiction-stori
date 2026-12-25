"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { carry, showing } from "@/lib/carry";
import { formatNumber } from "@/lib/catalogue";
import { spineWidth } from "@/lib/cloth";
import { calm } from "@/lib/motion";
import styles from "./BoundBook.module.css";
import { bandStyle, Cover, type CoverTitle } from "./Cover";
import { Spine } from "./Spine";

/** Where the book rests: a little of its spine showing. */
const FRONT = 28;
const BACK = 208;
const TILT = -6;
/** How long it takes to come round to its spine. */
const SPINE_ON = 520;
const limit = (n: number) => Math.max(-32, Math.min(32, n));

/** The smallest type the back is set in, in pixels; a line still too long for the board then ends in an ellipsis. */
const SMALLEST = 12;

/** Sets the words as large as the space left to them allows, from the size their style gives down to the smallest. */
function fit(words: HTMLElement) {
  words.style.fontSize = "";
  words.style.webkitLineClamp = "";
  // One pixel of give: glyphs reach a little past a tight line.
  const over = () => words.scrollHeight > words.clientHeight + 2 || words.scrollWidth > words.clientWidth;
  for (let size = Math.floor(parseFloat(getComputedStyle(words).fontSize)); size >= SMALLEST && over(); size--) words.style.fontSize = `${size}px`;
  if (over()) words.style.webkitLineClamp = String(Math.max(1, Math.floor(words.clientHeight / parseFloat(getComputedStyle(words).lineHeight))));
}

type Props = {
  title: CoverTitle;
  number?: number | null;
  /** The name on the cover and the back; none for a copy printed for nobody in particular. */
  printedFor?: string;
  chapters: number;
  /** How it ended, for the back; the title's question stands there until that is known. */
  ending?: string;
  /** The date it was finished, in words. */
  finishedOn?: string | null;
  /** The book has just been taken off the shelf, so it comes round from its spine. */
  enter?: boolean;
  /** Goes to the shelf it stands on. The book turns to its spine first, and the spine is carried there. */
  shelve?: { id: string; go: () => void };
};

/** A finished book as an object: cover, spine, page edges and back. It turns under a drag, the arrow keys and the button beneath it. */
export function BoundBook({ title: t, number, printedFor, chapters, ending, finishedOn, enter = false, shelve }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const spine = useRef<HTMLDivElement>(null);
  const pose = useRef({ x: TILT, y: FRONT });
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  const words = useRef<HTMLParagraphElement>(null);
  const speed = useRef(0);
  const leaving = useRef(false);
  const frame = useRef(0);
  const [back, setBack] = useState(false);

  function draw() {
    if (box.current) box.current.style.transform = `rotateX(${pose.current.x}deg) rotateY(${pose.current.y}deg)`;
    setBack(Math.cos((pose.current.y * Math.PI) / 180) < 0);
  }

  useEffect(() => {
    if (enter && !calm()) {
      box.current?.animate([{ transform: "translateY(-1.5rem) rotateY(90deg)" }, { transform: `rotateX(${TILT}deg) rotateY(${FRONT}deg)` }], { duration: 800, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
    }
    return () => cancelAnimationFrame(frame.current);
  }, [enter]);

  const said = ending || t.question;
  useEffect(() => {
    const el = words.current;
    if (!el?.parentElement) return;
    const watch = new ResizeObserver(() => fit(el));
    watch.observe(el.parentElement);
    return () => watch.disconnect();
  }, [said]);

  function coast() {
    speed.current *= 0.93;
    pose.current.y += speed.current;
    draw();
    if (Math.abs(speed.current) > 0.05 && !drag.current) frame.current = requestAnimationFrame(coast);
  }

  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    cancelAnimationFrame(frame.current);
    speed.current = 0;
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
    if (box.current) box.current.dataset.held = "";
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== e.pointerId) return;
    speed.current = (e.clientX - drag.current.x) * 0.5;
    pose.current.y += speed.current;
    if (e.pointerType === "mouse") pose.current.x = limit(pose.current.x - (e.clientY - drag.current.y) * 0.3);
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    draw();
  }

  function up() {
    if (!drag.current) return;
    drag.current = null;
    if (!calm()) frame.current = requestAnimationFrame(coast);
  }

  function turn(x: number, y: number) {
    cancelAnimationFrame(frame.current);
    if (box.current) delete box.current.dataset.held;
    pose.current = { x: limit(x), y };
    draw();
  }

  function key(e: KeyboardEvent) {
    const step = { ArrowLeft: [0, -20], ArrowRight: [0, 20], ArrowUp: [8, 0], ArrowDown: [-8, 0] }[e.key];
    if (!step) return;
    e.preventDefault();
    turn(pose.current.x + step[0], pose.current.y + step[1]);
  }

  /** The nearest turn that shows the other side, so the book never spins back through where it has been. */
  function turnOver() {
    const rest = back ? FRONT : BACK;
    turn(TILT, rest + 360 * Math.ceil((pose.current.y - rest) / 360));
  }

  function toShelf(event: MouseEvent) {
    if (!shelve || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || calm()) return;
    event.preventDefault();
    if (leaving.current) return;
    leaving.current = true;
    const { id, go } = shelve;
    turn(0, 90 + 360 * Math.round((pose.current.y - 90) / 360));
    window.setTimeout(() => {
      leaving.current = false;
      if (spine.current)
        carry(spine.current, "/books", () => showing(`[data-shelved="${CSS.escape(id)}"]`), (slot) => {
          const place = slot.closest("li");
          if (place) place.style.animation = "none";
          slot.scrollIntoView({ block: "center" });
        });
      go();
    }, SPINE_ON);
  }

  return (
    <div className={styles.book} style={{ "--thick": spineWidth(chapters) } as CSSProperties}>
      <div className={styles.scene} role="group" tabIndex={0} aria-label={`${t.title}, the bound book. The arrow keys turn it.`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
        <div className={styles.shade} aria-hidden="true" />
        <div className={styles.box} ref={box} style={{ transform: `rotateX(${TILT}deg) rotateY(${FRONT}deg)` }}>
          <div className={styles.front} aria-hidden={back}>
            <Cover title={t} number={number} printedFor={printedFor} heading="p" sizes="14rem" />
          </div>
          <div className={styles.back} style={bandStyle(t)} aria-hidden={!back}>
            <p ref={words}>{said}</p>
            <small>
              ifstori{number ? ` · ${formatNumber(number)}` : ""}
              <br />
              One copy{printedFor ? `, printed for ${printedFor}` : ""}.{finishedOn ? <span> Finished {finishedOn}.</span> : null}
            </small>
          </div>
          <div className={styles.spine} aria-hidden="true" ref={spine}>
            <Spine title={t} number={number} />
          </div>
          <div className={styles.edge} aria-hidden="true" />
          <div className={styles.head} aria-hidden="true" />
          <div className={styles.foot} aria-hidden="true" />
        </div>
      </div>
      <div className={styles.acts}>
        <button type="button" className="textlink" onClick={turnOver}>
          Turn it over
        </button>
        {shelve ? (
          <Link href="/books" className="textlink" onClick={toShelf}>
            Put it on your shelf
          </Link>
        ) : null}
      </div>
    </div>
  );
}
