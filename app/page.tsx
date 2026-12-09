import { Colophon } from "@/components/Colophon";
import fm from "@/components/FrontMatter.module.css";
import { Masthead } from "@/components/Masthead";
import { YourBooksLink } from "@/components/YourBooksLink";

export default function TonightsTitles() {
  return (
    <>
      <Masthead aside={<YourBooksLink />}>
        <h1>Tonight’s titles</h1>
      </Masthead>
      <main className={fm.column}>
        <p className={fm.lede}>No stories are ready tonight. Come back soon.</p>
      </main>
      <Colophon />
    </>
  );
}
