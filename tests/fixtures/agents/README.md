# Agent replay fixtures

Each file is the model calls of one agent run, keyed by request hash (`src/agents/replay.ts`), so a test runs the real agent over recorded answers and pays for nothing. A request the fixture does not hold fails the test, and so does a recorded call the run never makes.

- `casting-happy.json`, `showrunner-happy.json`: authored by scripting a mock model once (no real run recorded them). A change to an agent's instructions, a tool, the genre skill or the test world changes the requests; author them again with `AUTHOR_FIXTURES=1 npx vitest run tests/casting-agent.test.ts tests/showrunner.test.ts` and commit the files.
- A fixture from a real run is recorded with `npm run record-agent -- --agent casting --world "<name>" --max-usd 0.3 --out <file>`, which refuses to start without a cap. Recording never runs in vitest. A real run's answers may quote the world's book text: record only from a world whose text may be committed.
