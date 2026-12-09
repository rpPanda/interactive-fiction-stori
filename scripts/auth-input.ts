// Shared by the auth scripts. A password is never an argument: it comes from AUTH_PASSWORD, or is typed at a hidden prompt.
import { createInterface } from "node:readline";

function ask(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
    const write = (rl as unknown as { _writeToOutput: (text: string) => void })._writeToOutput.bind(rl);
    let asked = false;
    (rl as unknown as { _writeToOutput: (text: string) => void })._writeToOutput = (text) => {
      if (!asked) {
        asked = true;
        write(text);
      }
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stderr.write("\n");
      resolve(answer);
    });
  });
}

export async function readPassword(): Promise<string> {
  const fromEnv = process.env.AUTH_PASSWORD;
  if (fromEnv) return fromEnv;
  if (!process.stdin.isTTY) throw new Error("Set AUTH_PASSWORD, or run this in a terminal to be asked for the password.");
  const first = await ask("Password: ");
  const second = await ask("Again: ");
  if (first !== second) throw new Error("The two passwords differ.");
  return first;
}
