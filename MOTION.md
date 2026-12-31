# Review motion

Approved for implementation. [Run the reference locally](docs/prototype.html) or inspect the [approved revision](https://github.com/LachlanMcCulloch/perigee/blob/cff27e6/docs/prototype.html). Use [DESIGN.md](DESIGN.md) for layout. Equinox and Eclipse share all timing and geometry.

## What the reader experiences

On phones through 760 CSS pixels, tap the prompt to reveal. Show context is an independent disclosure. A near miss must never reveal the answer. At 761px and above, use the Reveal meaning button or Space. Clicking the desktop card does nothing. Keep the word anchored while the content expands. The action row follows the content height.

Both buttons remain visible after reveal. Still learning maps to left and FSRS Again. Got it maps to right and FSRS Good. Accept the matching arrow keys on desktop. Ignore key repeat, modified shortcuts and keystrokes intended for focused controls. Free practice shares the visual behaviour and keeps its own learning semantics as defined in [PRD.md](PRD.md).

## Timing

Use `cubic-bezier(.2,.7,.3,1)` for card movement, card opacity and passage expansion. The prototype uses CSS transitions for the disclosure and Web Animations for cards. Distances are CSS pixels.

| Event | Duration | Behaviour |
|---|---:|---|
| Open or close context | 220 ms | Interpolate the passage grid row between 0fr and 1fr with a clipped inner wrapper. Fade text over 160 ms. Reverse smoothly on a second tap. |
| Disclosure details | 200 ms | Rotate the chevron 180°. Fade the artwork and toggle background over 160 ms. Use CSS ease. |
| Reveal | 180 ms | Fade from 0 to 1 and lift from 8px below. Animate mobile answer and actions, or desktop content after the word and actions. |
| Abandoned drag | 150 ms | Return from the current offset to zero without overshoot or a rating. |
| Rate | 200 ms | Fade the outgoing face to zero and translate left or right from its release position by 52% of card width, capped at 240px. |
| Next card or summary | 150 ms | Begin fading in 50 ms after rating. Finish with the outgoing face at 200 ms. |
| Undo | 200 ms | Restore the revealed answer from the side it exited, fading in over 12% of its width, capped at 64px. Keep it reachable for an immediate new swipe. |

## Gesture contract

1. Track one primary pointer on the revealed answer body. Exclude buttons, links, disclosures and form controls. Keep vertical scrolling and pinch zoom available.
2. Start translating after horizontal displacement exceeds 8px and dominates vertical movement. Follow 85% of horizontal travel, capped at 60% of answer width. Cancel a predominantly vertical gesture once vertical displacement exceeds 18px.
3. Highlight the corresponding button when horizontal distance reaches the larger of 60px and 18% of answer width, and is at least twice vertical distance. Clear that state on retreat. Re-evaluate on release. Only a qualifying release commits.
4. Cancel on pointer cancellation, lost capture, blur or an interrupted gesture. A cancelled gesture emits no review event. Prevent a follow-up click from rating twice or revealing the next word.

## State and accessibility

Apply the action once, immediately. Use the outgoing face only as an inert, pointer-transparent visual layer. Clean it up on completion, cancellation, navigation or a new action. The next card must accept input during the overlap. Never trigger persistence, scheduling, navigation or undo from an animation callback.

With `prefers-reduced-motion: reduce`, display the final state immediately, including disclosure changes. Disable drag travel and animated transitions. Retain the threshold highlight, keyboard controls, tap, swipe and undo. Cancel active effects when the preference changes. Keep the disclosure state accessible via `aria-expanded` and keep focus on live controls.

## Acceptance checks for the production UI

- At 390px, tap the hint and both protected edges. Expand the long “bank” passage, collapse, reveal, and test short, vertical and cancelled drags. Confirm zero accidental ratings.
- Swipe left, undo immediately and swipe right during the return. Check that only the replacement rating counts. Repeat with buttons and on the final card of a batch.
- At 761px and 1280px, click the card, then use Space and the arrow keys. Verify the card click is inert and the word stays anchored. Test rapid input, long definitions and both themes.
- Repeat with reduced motion and switch preferences mid-transition. Check that no inert face survives navigation. Verify on a physical iPhone before release.

Dashboard progress effects, theme transitions and celebrations remain outside this approval.
