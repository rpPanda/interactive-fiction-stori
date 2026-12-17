# ifstori

**Every book an edition of one.**

ifstori is an interactive-fiction app built around reading, not gaming. Readers choose a world and a story, then make choices as the chapters unfold. Later chapters remember those choices, and every story is planned to reach an ending.

Authors can build worlds from books, review the people, places, events, and facts found in them, and trace world details back to their source passages. Stories use those worlds as a consistent setting without changing them.

## What’s here

- A web reader for chapter-by-chapter stories with consequential choices.
- A world-building workflow grounded in source books and passage citations.
- A story engine that plans the arc and checks choices and continuity before they become part of a story.
- Reader-supplied model keys, with encrypted storage, for supported providers.

## Run locally

You’ll need Node.js and Docker.

```sh
npm ci
npm run db:up
npm run db:migrate
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The local database defaults to the Postgres instance in `docker-compose.yml` (`localhost:54391`); set `DATABASE_URL` if you use another local database.

The database starts empty. Model-powered features need a provider key in your local environment (for example, `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`). Don’t commit local environment files or credentials. Authoring and production setup have additional requirements; see the docs below.

## Useful commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Generate route types and run TypeScript |
| `npm test` | Run the Vitest suite |
| `npm run build` | Build the app |

CI runs the same checks on every pull request and on pushes to `main` ([`.github/workflows/checks.yml`](.github/workflows/checks.yml)), with no secrets and no cloud database. To reproduce them locally on Node.js 24, run `npm ci` and `npm run db:up`, then `npm run lint`, `npm run typecheck`, `npm run db:migrate`, `OPENAI_API_KEY=placeholder-not-a-key npm test` (a dummy key: tests never call the network) and `npm run build`, in that order. CI migrates a new, empty database, so for the migration step set `DATABASE_URL` to a new database on the same server.

## Documentation

- [Architecture](docs/ARCHITECTURE.md) — how books, worlds, and stories fit together.
- [Extending the product](docs/EXTENDING.md) — how genre packs work, a practical extension path, and the work each kind of change takes.
- [Evaluation methods and results](eval/golden/README.md) — golden-set design, paid-run safeguards, caveats, and checked-in results. The [prose benchmark verdict](eval/prose-bench/verdict-2026-12-09.md) records the blind comparison used to choose the chapter-writing model.
- [Deployment](docs/DEPLOY.md) — production infrastructure and deployment.
- [Product notes](PRODUCT.md) — product principles and positioning.
