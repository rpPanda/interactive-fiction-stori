import { Suspense, type ReactElement } from "react";

export type Load = () => Promise<{ default: (props: never) => unknown }>;

/** Calls a page the way Next does: the default export, then what sits inside its Suspense. Returns every string it would show. */
export async function show(load: Load, props: Record<string, unknown>, maxDepth = 12): Promise<string> {
  const page = (await load()).default as (props: unknown) => unknown;
  const strings: string[] = [];
  const pending: Promise<unknown>[] = [];
  const walk = (node: unknown, depth = 0): void => {
    if (depth > maxDepth || node === null || node === undefined) return;
    if (typeof node === "string") strings.push(node);
    else if (Array.isArray(node)) node.forEach((n) => walk(n, depth + 1));
    else if (typeof node === "object" && "props" in node) {
      const element = node as ReactElement<Record<string, unknown>>;
      if (element.type === Suspense) pending.push(callChild(element.props.children));
      for (const [key, value] of Object.entries(element.props)) if (key !== "fallback") walk(value, depth + 1);
    } else if (typeof node === "object") Object.values(node).forEach((v) => walk(v, depth + 1));
  };
  const callChild = async (child: unknown) => {
    const element = child as ReactElement<Record<string, unknown>>;
    if (typeof element?.type === "function") walk(await (element.type as (p: unknown) => unknown)(element.props), 1);
  };
  walk(await page(props));
  await Promise.all(pending);
  return strings.join("\n");
}
