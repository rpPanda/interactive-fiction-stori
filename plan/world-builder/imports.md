# Bringing material in

All sources begin private. **The creator is responsible for confirming the rights to upload, process and share the material for the intended use.** A file format, a catalogue entry or a declaration alone cannot establish permission. Keep existing guards in place; governance tooling is outside this plan.

## Intake

1. Choose a new draft or an existing world and timeline. Label material as manuscript, published edition, draft chapter, series volume, research, outline, personal note or visual reference. Show a separate status per file. A partial failure leaves successful previews intact.
2. Identify title, original creator, edition, translator where relevant, source location, date and intended use. Show detected values as editable suggestions. Keep private filenames out of public credits. Detect exact duplicates before processing and offer reuse, replacement edition or skip.
3. Confirm the appropriate basis per source: **I created it**, **I have permission**, **Public domain for my intended use**. Explain the difference between private analysis and publication. An author's own work may have licensed rights away. Recheck the scope when adding a use, replacing a source or publishing.
4. Preview divisions, excluded matter, text order and uncertain areas. Split, join, retitle, reorder, exclude or restore. Maintain stable references to the original and corrected extraction. Never silently omit a failure.
5. Choose **Organise manually** or **Analyse with AI**. Manual processing is deterministic parsing and author-directed organisation. No provider calls, including metadata guessing, embeddings, image processing or background tasks. For AI name providers, what leaves the system, retention policy, scope, cost and cap. If policy is unresolved, block that external use for real authors.
6. Start jobs with per-file checkpoints. Return to a portrait, source-linked questions and any incomplete work. Cancel remaining work, replace a failed file or resume without repeating accepted stages.

Suggested declaration: “Only bring in work you created, have permission to use, or may lawfully use for this purpose. You are responsible for checking the rights to the text, edition, translation and images, including any permission needed to share stories based on them.” Keep provider consent separate. For publication list unresolved sources and link to each remedy.

## Format acceptance

| Input | Preserve and inspect | Recovery |
|---|---|---|
| Paste / TXT | Unicode, paragraphs, author-entered breaks, original text | Correct encoding or split manually |
| Markdown | Heading hierarchy and text order; never render arbitrary embedded HTML | Fall back to plain text |
| DOCX | Heading styles, body order, notes and ambiguous tracked changes flagged | Preview revisions; request flattened file when necessary |
| EPUB | Spine order, chapter titles, linked notes, front and back matter | Explain unreadable or protected editions; request an authorised readable copy |
| Text PDF | Page anchors, extracted order, columns, repeated headers and broken words | Flag missing pages, inspect side by side, replace or paste; no OCR |
| Multiple files | Individual status, source identity, grouping, precedence, chronology | Retry one, continue with explicitly selected subset |

Use deterministic document structure first. Keep the current TXT/Markdown parser and budget preview paths where possible. Validate actual type, size, decompressed limits, page counts and resource use before processing. No remote embeds, macros or active markup. Treat content as untrusted data across extraction and model calls. Approved fixtures only; no private passages in telemetry.

## Editions and disagreements

Order of authority, order of publication, internal chronology and order of revelation are independent. Let authors rank sources and mark reference-only material. A final manuscript can outrank an old outline while a prequel happens earlier. A ranking proposes a preferred reading; show competing passages, existing author decisions and downstream effects before changing approved truth. Use [Notebook resolutions](notebook.md). Retain explicit decisions through reprocessing.

For replacement show changed chapters and dependent facts, assets, openings and tests. Reuse unmodified verified work only when its inputs and interpretation dependencies still match. Changed context invalidates downstream conclusions even when a passage is unchanged. Reattach moved evidence only where identity is clear. Keep unresolved originals, corrections and prior version pins. On removal explain dependencies, stop future use and apply current access policy before serving cached results.

## Public-domain catalogue

Start with a small reviewed set of specific editions, for example eligible English editions of *Pride and Prejudice* and *The Adventures of Sherlock Holmes*. Search title and author; show translator, edition, source, attribution, jurisdiction information, review date and a link to applicable terms. Candidate sources: Project Gutenberg and Standard Ebooks. Verify acquisition, redistribution, branding and processing terms before enabling each source. No arbitrary URL importer or automatic assumption of worldwide public-domain status.

The operator approves entries and checks updated terms. The author chooses volumes or stories and confirms their use. Preserve a precise edition reference and content fingerprint. A changed edition requires a new preview. An unavailable entry explains why and permits an authorised local file. Expand coverage only after testing the same provenance, withdrawal, privacy and quality gates. The catalogue of source books stays distinct from published ifstori worlds.
