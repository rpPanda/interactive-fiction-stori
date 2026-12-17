# Executing the roadmap: protocol for orchestrators

Read this once per phase, with [README.md](README.md) (the board) and the previous phase's handoff note. The board says what to build; this file says how the build is run. Nothing here widens what the cards allow.

## Branches and worktrees

- One branch per phase, each created from the one before: `roadmap/phase-0` from `main` (511a367), `roadmap/phase-1` from `roadmap/phase-0`, and so on. Nothing is pushed or merged to `main`; that is the owner's call.
- Worktrees live in `~/.local/share/opencode/worktree/086e12a83445aa629ad0ae9d586b75b45b207a47/` (the harness default for this repository). The phase's integration checkout is `rm-phase-N` on `roadmap/phase-N`. A card is built in `rm-pN-<id>` on `roadmap/pN-<id>`, created from the phase branch's current head.
- Create: `git worktree add -b roadmap/pN-<id> <path> roadmap/phase-N`, then `cp -cR node_modules <path>/node_modules` (an APFS clone, about 10 s; `npm ci` is slower).
- Never edit the main checkout (`/Users/ruddhipanda/explore/interactive-fiction`): it holds the owner's uncommitted `AGENTS.md`. Leave the dozens of older worktrees alone.
- After a card is reviewed: `git merge --no-ff` it into the phase branch inside `rm-phase-N`; prove it with `git merge-base --is-ancestor roadmap/pN-<id> roadmap/phase-N`; then `git worktree remove <path>` and `git branch -D roadmap/pN-<id>` (`-d` refuses because it compares with `main`). Never `--force`.

## Models

| Role | Model id | Notes |
|---|---|---|
| Orchestrator | `anthropic/claude-sonnet-5-5#xhigh` | one session per phase |
| Luna implementer | `openai/gpt-6-luna#max` | subagent type `implementer` |
| Haiku implementer | `anthropic/claude-haiku-5-5#max` | subagent type `implementer` |
| Reviewer of Luna's work | `anthropic/claude-opus-5-5` | subagent type `reviewer`, read-only, a fresh session per review so the model applies |
| Reviewer of Haiku's work | `openai/gpt-6.2-sol` | subagent type `reviewer`, read-only, a fresh session per review so the model applies |

All three `#max` and `#xhigh` variants are listed by `models.search`. Luna takes judgment-heavy cards (schema, security, `Reader.tsx` state, cross-module cost logic); Haiku takes well-bounded ones (docs, CI, scripts, copy, metadata). Every review uses a model family different from the writer's.

Changes to the roadmap documents themselves (this folder) are written on `anthropic/claude-opus-5-5` at its default reasoning level (not max) and reviewed on `openai/gpt-6.2-sol` at `high`, one review and at most one fix round, no repeat reviews (owner's rule, 17 December 2026).

## Running a wave

1. Check the board's **Requires** column. A card whose prerequisite needs a PM or operator decision is **gated**: prepare only what the card says an agent may prepare, and list the decision. Do not invent it.
2. Run independent cards in parallel, each in its own worktree. Cards that edit the same file (`Reader.tsx`, `proxy.ts`, `src/db/types.ts`, `package.json`, auth config) are serialised; the integration owner (you) is the only one who edits `package.json` and lockfiles, and implementers report the line instead.
3. Each brief names: the worktree and branch, the card to read (README execution contract, then the card), owned files, forbidden actions, database rules (tests make throwaway databases; never migrate the shared `eoo` database; scratch databases are dropped afterwards), checks to run (their own specs, typecheck, eslint on changed files; never the full suite), the commit message, a wall-clock cap, "stop and report after two failed attempts", and the handoff format.
4. Read every result. Agents report tersely, so open the diff yourself for anything touching a schema, an ownership check, `Reader.tsx` or a public route. A stop on a precondition is information: verify it in the code, then either unblock with evidence (resume the same session) or escalate.
5. Integrate, then run once on the phase branch: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`. Baseline before the roadmap: all green, 168 test files, 2153 tests passed, 6 skipped, about 90 s. A new red is the phase's, not the base's.
6. Launch the `reviewer` twice on `git diff <previous phase>...<this phase>` with the card texts, split by writer: Luna's cards on `anthropic/claude-opus-5-5`, Haiku's cards on `openai/gpt-6.2-sol`; pass the model on the subagent call. Fix critical and high findings by resuming the implementer, at most two rounds, then re-run the gates. Minor findings go in the handoff.

## Hard limits (every agent, every phase)

No push, merge to `main`, deploy, production or Cloudflare or Neon access, paid model call, real email, invitation, or change to a live budget. A stubbed or mocked run is not a live check and the report says so. Never silence a gate to get green. Browser checks that need provider keys run with `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY` against a scratch database, or are reported as not done.

## End of a phase

1. Commit any integration docs. 2. Create `rm-phase-(N+1)` on `roadmap/phase-(N+1)` from `roadmap/phase-N`. 3. Write a handoff note with the `handoff` skill (state, evidence, decisions, gated cards, next steps, traps) to the OpenCode temp directory, not into git. 4. Start the next orchestrator with `session.create` (`model` `anthropic/claude-sonnet-5-5`, `variant` `xhigh`, `directory` the new `rm-phase-(N+1)`, `prompt` "Read <note> and plan/roadmap/EXECUTION.md, then run Phase N+1"). 5. Remove the finished phase's integration worktree only after the next phase branch exists. The branch stays.
