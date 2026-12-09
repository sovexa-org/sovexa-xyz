# Animation plans

Written by the `improve-animations` audit of 2026-12-08 against commit `09f16f2`.
Each plan is self-contained: an executor with no context from the audit can
follow it.

| # | Plan | Severity | Status |
| --- | --- | --- | --- |
| 001 | [Idle repaint gate](001-idle-repaint-gate.md) | MEDIUM | DONE |
| 002 | [Dialog close continuity](002-dialog-close-continuity.md) | MEDIUM | DONE |
| 003 | [Timing tokens](003-timing-tokens.md) | LOW | DONE |

## Recommended order

1. **003 first.** It is the smallest diff and gives 001 and 002 their named
   durations (`TIMING.DIALOG_OPEN`, `TIMING.DIALOG_CLOSE`, …), so those plans
   can quote the names instead of re-introducing literals.
2. **001** next: pure runtime change, invisible output, verified by paint rate.
3. **002** last: it touches the same painter lines 003 just renamed.

## Dependencies

- 001 and 002 both reference `TIMING.*` only if 003 has landed; each plan also
  lists the literal fallback, so they can run independently.
- 001 and 002 touch different functions (`tick` vs `paintDialog`) and can run
  in parallel after 003.
