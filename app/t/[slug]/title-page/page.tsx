import { toEdition } from "../edition/to-edition";

export const instant = false;

export default function Page({ params }: PageProps<"/t/[slug]/title-page">) {
  return toEdition(params);
}
