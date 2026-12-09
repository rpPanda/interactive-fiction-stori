import { toEdition } from "../edition/to-edition";

export const instant = false;

export default function Page({ params }: PageProps<"/t/[slug]/note">) {
  return toEdition(params);
}
