# Visual checkpoints
1. Open docs/directions.html locally. Compare Lunar, Eclipse and Equinox at identical content. Each column has Today, prompt, answer, Library and detail. These static studies use synthetic data. Record the owner's selection before building the interactive prototype.
2. Use the approved [interactive prototype](docs/prototype.html) and [review motion](MOTION.md) for implementation. Verify the production equivalents with long text, empty results, offline, pending and error states.
3. Before release review physical iPhone, Android and desktop layouts, keyboard and screen reader flow, zoom, reduced motion, safe areas, focus, contrast and 44px minimum touch areas. Obtain final polish approval.

Use literary serif faces for words and passages, sans for controls. Keep orbit artwork decorative and out of reading text. Show one dominant next step. Use labels alongside colour. Support light, dark and system modes for the selected direction. Keep the desktop reading column bounded and use extra width for navigation and related context.

Approved direction for checkpoint 1 — Equinox light and Eclipse dark. Follow the system preference initially and offer manual selection.

## Checkpoint 2 implementation reference
Open [prototype.html](docs/prototype.html) locally. The moon or sun toggles themes. Settings restores system mode, simulates sync conditions and resets the sample set. Try a batch, undo a rating, search for bank, change its meaning, then practise it. The preview stores sample changes in browser storage where supported. Scheduling, network and historical metrics are simulated. Review interactions and motion are approved.

Both themes use the same geometry and typography. Use 6px corners for fields, buttons, standard cards and quotes. The desktop review sheet uses 12px corners. Keep the avatar circular. Theme changes affect colour and backgrounds only.
Inset dropdown carets 14px from the right edge and reserve 42px for the indicator and its spacing.

## Responsive navigation
From 960px, reserve 220px for persistent navigation, source-book filters and account controls. Pair the review goal with recent words, then show a bookshelf and activity history. Library search and the selected meaning share one screen. Preserve filters when returning from practice. Keep review text bounded. At 761–959px retain horizontal navigation. At 760px and below prioritise the review action, bottom navigation and single-screen word details.

## Review gestures
Only mobile uses a full-card reveal target. In the desktop layout the card surface is inert. Use Reveal meaning or Space. The hint has an independent hit area. Only the answer body accepts horizontal swipes. Left means Still learning (FSRS Again), right means Got it (FSRS Good). Highlight the matching button at threshold and commit on release. Preserve vertical scrolling, pinch zoom, undo and keyboard access.

Use a separate disclosure row with a book icon, source title and chevron for context. Protect its edges from accidental reveals. On phones keep tap-to-reveal. Above 760px anchor the word in the same place on both faces, with a segmented progress indicator. Space or Reveal meaning opens the answer. Left and right arrows map to the two visible ratings. Let long content expand the card rather than clipping it.
On mobile, align the context row and expanded passage with the review column. Left-align the text and display the source once.
Desktop cards size to their contents. Leave 32px between the recall question and the context divider. Keep the word anchored as content expands.
