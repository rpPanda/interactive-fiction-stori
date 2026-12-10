# Bring your own keys, model choice, monthly budget (design, 9 December 2026)

Status: built on main. The keys, presets, limits and reader keys for covers and embeddings are as [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) describes under "Providers, models, keys and the budget". Not built: the items under "Later" in [plan/book-engine/00-overview.md](book-engine/00-overview.md#later).

Owner's request: "post deploy make it $10 a month, also add option to bring your own keys, and choose the model as well,
support openai and anthropic and opencode! dropdown for keys maybe! ... For image generation too".

Rule for every change: **with no setting made, local behaviour is unchanged** (same models, same requests, same limits).

## Terms

- **Site key**: the server's own `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `LLM_PRIMARY_*` env keys. Their spend is held to the
  site budget.
- **Reader key** (BYOK): a key a reader or author saved on `/settings`. Spend on it is theirs; the site budget does not apply.
- **Key owner**: the reader id whose key paid for a call (`model_call.key_owner`); null means the site key paid. Also on
  `story`, `story_plan_pool` and `build_job`.
- **Causing reader** (`reader_id`, same four tables): the reader whose action caused the work, whoever paid. Null for work with
  no reader (shelf refills). Who pays and who caused are separate: the site's per-reader daily share counts `reader_id`
  where `key_owner` is null.
- **Reader id**: the id the login work's `currentReader()` returns (an anonymous id or a signed-in user's id). This work
  adds no cookie of its own; until that seam is on main it is a stub in `src/identity/reader.ts` with the agreed shape
  (`currentReader`, `readerFlags`; flags: `isOwner`, `canBuildOnSiteKeys`).
- **Role**: what a model does for the app. `strong` (story planner, builder strong stages), `prose` (chapter writer),
  `small` (spoiler checks, choice wording, titles, memory, grading, builder small stages).

## Providers (fixed list, fixed URLs: never a user-supplied URL)

| Provider id | Text transport | Base URL |
|---|---|---|
| `openai` | `@ai-sdk/openai-compatible` chat completions, exactly as the site does today | `https://api.openai.com/v1` |
| `anthropic` | `@ai-sdk/anthropic` (native: effort, caching) | `https://api.anthropic.com/v1` |
| `opencode` | OpenCode Console (pay-as-you-go, formerly Zen; OpenCode Go is not supported, because its terms limit it to OpenCode's own coding-agent traffic). GPT models: `@ai-sdk/openai` Responses at `https://opencode.ai/inference/openai/v1`; Claude models: `@ai-sdk/anthropic` at `https://opencode.ai/inference/anthropic/v1` with `authToken` (Bearer) | |

Model lists: OpenAI `GET /v1/models` (Bearer), Anthropic `GET /v1/models?limit=100` (`x-api-key`, `anthropic-version: 2023-06-01`),
OpenCode `GET https://opencode.ai/inference/v1/models` (public). The live list only hides pinned models the account cannot use;
it never adds a model: every offered model is pinned in `src/llm/catalog.ts` with a price in `src/llm/prices.ts`.

## Models and presets (models only; reasoning effort stays per call site, as calibrated today)

| Provider | Preset | strong | prose | small |
|---|---|---|---|---|
| openai | best | gpt-6.2-astra | gpt-6.2-sol | gpt-6-luna |
| openai | balanced (= today's site default) | gpt-6.1-terra | gpt-6.1-terra | gpt-6-luna |
| openai | thrifty | gpt-6.1-terra | gpt-6-luna | gpt-6-luna |
| anthropic | best | claude-opus-5-5 | claude-opus-5-5 | claude-haiku-5-5 |
| anthropic | balanced | claude-sonnet-5-5 | claude-sonnet-5-5 | claude-haiku-5-5 |
| anthropic | thrifty | claude-haiku-5-5 | claude-haiku-5-5 | claude-haiku-5-5 |
| opencode | best | gpt-6.2-astra | claude-opus-5-5 | gpt-6-luna |
| opencode | balanced | gpt-6.2-sol | gpt-6.2-sol | gpt-6-luna |
| opencode | thrifty | gpt-6-luna | gpt-6-luna | gpt-6-luna |

Advanced: a model per role from the provider's pinned list (openai: astra, sol, terra, luna; anthropic: fable-5-2, opus-5-5,
sonnet-5-5, haiku-5-5; opencode: the GPT ones except terra, which OpenCode does not serve, and the Claude ones).

Prices added (USD per million tokens, Standard tier, checked 9 December 2026):
gpt-6.2-astra 8 / 0.40 cached / 10 write / 40 out, above 272k 16 / 0.80 / 20 / 60; gpt-6.2-sol 2 / 0.10 / 2.5 / 10, above
272k 4 / 0.20 / 5 / 15; claude-fable-5-2 8 / 0.20 / 10 / 40; claude-opus-5-5 4 / 0.20 / 5 / 20; claude-sonnet-5-5
2 / 0.10 / 2.5 / 10 (exists). OpenCode sells these at the providers' prices, so one table serves both.

## Key handling (the main risk is a leaked key)

- **Storage**: table `reader_key`, one row per reader id. The key is encrypted with AES-256-GCM (Web Crypto, runs in Node and
  Workers), a random 12-byte IV per write, additional data `reader_id + "\n" + provider` (a ciphertext moved to another row
  or provider fails to open), and the master key from env `KEY_ENCRYPTION_KEY` (32 bytes, base64; a Worker secret in the
  cloud: `scripts/cloud/env.sh` generates it into `~/.config/ifstori/deploy.env` once, and `scripts/cloud/secrets.sh` sets it). `key_kid` stores the first 16 hex of SHA-256 of the master key, so a changed master key is detected and reported
  as "key needs to be entered again", never as a crash. Without `KEY_ENCRYPTION_KEY` the settings page says keys cannot be
  saved here, and nothing else changes.
- **Shown masked**: `key_hint` is computed at save time: the key's known prefix (`sk-`, `sk-ant-`, `oc_sk_`, ...) at most 7
  characters, then `…`, then the last 4. Never more than 4 trailing characters; keys under 12 characters are refused.
- **Never to the browser after saving**: the page and actions read only provider, hint, preset, models, cap and timestamps.
  The key input is `type=password`, `autocomplete=off`, and is not echoed back on a failed save.
- **Never logged, never in telemetry, never in model_call**: errors from providers pass through `redactSecrets(text, key)`
  (removes the exact key and any `sk-…`/`oc_sk_…`-looking token) before they are stored or thrown. Telemetry spans already
  record no inputs or outputs; headers are not recorded.
- **Used only server-side**: decrypted only inside `payerFor(db, ownerId).run(work)` (`src/keys/run.ts`, a `withKeyScope` AsyncLocalStorage scope), which the
  story service, builder runner and cover drawing enter from a stored `key_owner`. Queue messages carry ids only, never a
  key; the queue consumer resolves the owner from the database like any other run.
- **Key set after a build was started**: a build paused with "Add your own key in Settings to carry on" (site-paid, account not allowed on the site's keys) may be switched to the reader's key by carryOn/tryAgain, only when `key_owner` is null, the acting reader is the job's `reader_id`, and they have a readable key. Never from one key to another, never back to null.
- **Deletable**: a delete removes the row. Stories that named the reader then fall back to the site key, the site budget and the
  reader's daily share. Builds pause instead: a build never falls back to the site's keys. A key that cannot be opened
  (changed master key, damaged row) is treated the same.
- **Choosing**: a reader with a key who chooses sets `story.key_owner` to themselves in the choice's transaction, so the
  chapters written next are on their key.
- **Identity**: keys and `key_owner` columns are keyed to the reader id from `currentReader()`. A signed-in reader's key
  follows them to any browser; an anonymous reader's key stays with that browser and moves to the account on sign-in
  (the login work's merge calls `moveReaderKeys(trx, from, to)`).

## Spending

- **Site budget**: `STORY_MONTHLY_USD` (production: 10) counts every site-key call (`key_owner is null`) in the current UTC
  calendar month whose `model_call.site` equals env `SPEND_SITE` (production: `cloudflare`). Rows copied from the local
  database have `site` null and never count; no data is deleted. Locally `SPEND_SITE` is unset and nothing filters by it.
- **Daily limit**: `STORY_DAILY_USD` (24h, story stages, default 5) applies when `STORY_MONTHLY_USD` is unset; when the
  monthly is set the daily applies only if `STORY_DAILY_USD` is set too. Production sets only the monthly.
- **Reservations in the database**: site-paid work reserves its worst case before it starts, in `spend_reservation` under an
  advisory lock (a reservation expires after 30 minutes; a failed release is left to expire), so every Worker and queue consumer sees the others' reservations (the earlier per-process reservation could
  be passed by two consumers). Work on a reader's own key reserves nothing from the site.
- **Per-reader daily share**: `SITE_USER_DAILY_USD` (off unless set; production sets 0.50) caps what one reader may spend of the site's keys in 24
  hours (rows with their `reader_id`, `key_owner` null). Counted from spend, not reservations. It holds story work, asks and
  the covers they ask for. The owner (`isOwner`) is exempt, and builds are exempt.
- **Reader key spend** is the reader's own: shown to them as an estimate from our prices for the current UTC month, with an
  optional monthly cap enforced per call (the BuildBudget admission) while their work runs.
- **Builds**: the job's own cap always. When the site pays, also what is left of the month; the job then pauses with the
  month named as the reason. On a reader's key, only the job cap. Building on the site's keys is for the owner's account and
  an allowlist (`canBuildOnSiteKeys`).
- **Covers**: `PLATE_CAP_USD` and the month apply only when the site pays; on a reader's OpenAI key only their own cap.
- Per-story and per-book guards (retries per day, begins per hour, writers at once, build caps) stay as they are.

## Images and embeddings

- Covers go through `generateImage` with `@ai-sdk/openai` (gpt-image-2.5-flare, medium, 1024x1024), priced from
  `providerMetadata.openai.images[0]` text/image tokens and `usage.outputTokens`. A reader with an OpenAI key draws their
  asked titles' covers on it; Anthropic (no image models) and OpenCode readers' covers use the site default.
- Embeddings stay `text-embedding-3-small` (vector(1536) column; any other model, even at 1536 dims, needs a re-embed). A
  reader with an OpenAI key embeds on it (same model, same endpoint); everyone else on the site key. Embedding requests are
  admitted like other paid work: their ceiling is part of the reservation of the work that makes them.
