# Design direction · The author's working pages

**Impeccable design brief, planning only.** Operate for the studio; Experience for a private scene; Read for a source passage. The imprint stays recognisable. World-specific expression belongs in the author's material, book previews and reader-facing pages. Do not replace the reader's visual system. At implementation reconcile the current [design system](../../DESIGN.md) and builder brief, then record approved changes for the builder alone.

## The defining interaction

A writer underlines a sentence, chooses **Make a world rule** and sees a reference beside the original words. Opening the reference reveals its history, people affected and a way to test it. Trying a choice prints the consequence on the world's own paper. Closing the preview returns to precisely those words. The author never has to copy a paragraph into a second tool.

## Desktop composition

Synthetic example, 1280px working viewport. Suggested dimensions are starting points for testing. One active editing surface at a time.

```text
ifstori   My worlds / The Crossing     Original ▾     Saved     Try as a reader
───────────────────────────────────────────────────────────────────────────────
Notebook    Atlas    Reader experience    Stories    Publishing         Find
───────────────────────────────────────────────────────────────────────────────
New note             The last ferry                       Interview      Close
                     ──────────────                       Collaborate ▾
Recent               Every crossing costs one memory.  1  Using this passage
  The last ferry                                          and 1 world rule
  Letters home       The ferryman has made the journey
  A winter flood     every night for thirty years.        Which memory would
                                                          he refuse to sell?
World index          Perhaps he has forgotten his son.
Sources                                                   Write an answer…
Visual library       1  World rule · View · Try            Keep as idea    Skip
History
```

Left index ~14rem collapses first; middle writing measure 58–72 characters with a narrow reference margin; right companion ~20rem, closed by default. On narrower screens let the companion replace the index before squeezing text. Closing either restores focus. The header carries world, branch, save state and preview; retain a visible return path from every deep link. One dominant action per task. All context actions also live in a labelled menu.

### Notebook

The blank page begins with a writable first line and quiet alternatives to bring in material. No placeholder world, template checklist or sample content inside a real draft. Keep the author’s line breaks. Show references on hover, focus or selection; avoid styling every detected name. A ruled margin number opens a detail. Editing a fact shows current and proposed wording together with **Apply**, **Keep both as accounts** where valid, and **Cancel**. History compares readable revisions, with an undo consequence preview.

### Interview

Open from selection, entity, contradiction or a deliberate general question. The top names the mode, what it can do and what will be sent. Present a single worthwhile question. Keep **Answer**, **Skip**, **Ask differently** and **Close** nearby. Expand evidence on demand. A proposal shows the exact addition, source, affected entries and decision controls. Long conversations collapse into dated sessions with links to decisions. Preserve an unanswered question without nudging on every visit.

### Atlas

```text
Places     Relationships     Time     Knowledge            As of: dusk ▾
Author view ▾     Layers ▾     Find a place                List view
────────────────────────────────────────────────────────────────────────
             [author's uploaded reference map]          Old quay
                  1                       2             2 accounts
                                                        3 appearances
   1 Old quay    2 Bell tower                           Open note
                                                        View evidence
```

The main area belongs to the artefact. Selection opens one inspector in place. Viewpoint and date persist between views and remain visible when they filter results. Show “Hidden by this viewpoint” only in author inspection, never to a reader. If no map exists, show the place index and **Upload a reference map**. Use a labelled list for every spatial interaction. See [Atlas](atlas.md).

### Other working pages

| Screen | Primary composition | Meaningful action and feedback |
|---|---|---|
| Import | Source list, selected document preview and chapter outline | Fix a split; preview updates before any paid work |
| Review | One consequential question above its supporting passages | Resolve, defer or preserve ambiguity; show the affected entries |
| Visual library | Large selected study, caption and related studies as a contact sheet | Compare draft and approved art at book size |
| Reader experience | Rule or invitation beside the reader's actual view | Toggle viewpoint; see which choice is allowed and why in author view |
| Testing | One origin, two outcomes, shared facts aligned | Follow a consequence back to its rule |
| Stories | Reading order beside chronology; standalone section | Reorder with buttons or drag, review links affected |
| Publishing | Actual public proof, version changes and blockers | Review precise audience and publish; return to specific fix |
| My worlds | Last authored line and resume action, then searchable list | Continue on this timeline; import status separate from reading |
| Explore worlds | Editorial selection and concise invitations on each world's paper | Search or sample a story, return to the same collection |

## Visual and interaction rules

- Start with the existing cool proof sheet `#ebece8`, ink `#111111`, restrained rules, square controls and Schibsted Grotesk. Use the existing label/body/title scale; large type names work, regular text carries decisions. Let artwork, a book cloth sample or an actual reading leaf provide atmosphere. The art never reduces legibility or changes control locations.
- Use words with shapes for knowledge state, source and selection. One line of contextual feedback, such as “Saved to Original” or “This suggestion uses an earlier draft.” Avoid colour-only status, persistent metrics, decorative progress, unsolicited confetti and fake processing.
- Motion follows cause: a selected passage reveals its reference; switching a viewpoint updates the visible evidence; the preview settles onto the world's paper. Keep focus stable and respect reduced motion, forced colours, zoom and reader comfort. No essential information depends on animation.
- Keyboard and touch: labelled headings, skip link, visible focus, escape and focus return, explicit buttons for dragging and selection gestures, generous touch targets (aim 44px), accessible save/error announcements without reading every keystroke. Test WCAG 2.2 AA as a proposed floor and preserve any stronger existing constraints.

## Mobile companion

```text
‹ Worlds     The Crossing      Original ▾
Notebook                      Saved
──────────────────────────────────────
The last ferry

Every crossing costs one memory.  [1]

1  World rule · Open
──────────────────────────────────────
Add idea     Find     Interview    More
```

Capture immediately. Selecting a reference opens a full-width sheet with a return label and preserved scroll/keyboard state. The Interview is a page with a pinned excerpt, an answer field above the keyboard and a way back. Atlas starts with a searchable list; map zoom, pin inspection, timeline stepping and linked edits work by touch. Offer precise placement through an accessible form. Direct complex bulk placement and large timeline comparisons to desktop with the draft preserved. Keep navigation clear of the keyboard and safe areas. No nested scrolling required to finish a decision.

## Design checkpoints

Before UI implementation inspect current authenticated desktop and phone surfaces, including a dense imported world. Compare existing tokens, reader kit previews and source-reader behaviour. Test the three compositions above with the same synthetic world, then an actual permitted book. Record where the writer loses their place or cannot explain what is private. For each implemented batch use the current Impeccable craft guidance, detector and web UI verification; one batched inspection and one correction check. These sketches are design intent, not browser evidence.
