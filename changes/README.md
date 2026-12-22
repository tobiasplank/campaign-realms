# Change entries

Every pull request that changes a part of the application adds one file `changes/<YYYYMMDD>-<slug>.json`. The version numbers are computed from these files in the order in which they reach `main`; nobody writes a number by hand.

```json
{
  "parts": { "encounters": "minor", "realtime": "patch" },
  "summary": "Pause a fight when the session ends",
  "note": "20261228-pause-fights"
}
```

| Field | Meaning |
|---|---|
| `parts` | Every part the change touches (`src/lib/versions/parts.ts`) with its step |
| `summary` | One English sentence: what changes for the user |
| `note` | Optional: the release note in `src/data/releases/` |
| `minClient` | Optional, `true` with a major step: open pages of older versions must not write any more |
| `reason` | Required when a step is `none`: why nobody notices |
| `rollback`, `rollbackReason` | Optional, `false` with a reason: no older release may run again after this migration |
| `stage` | Only when the beta or the release starts: `beta` or `release` |

| Step | When |
|---|---|
| `major` | Open pages must not write any more, or stored data is migrated |
| `minor` | Members can do something new |
| `patch` | Fix, polish, speed |
| `none` | Nothing noticeable: refactoring |

Changes to shared files only (texts, scripts, tests, workflows) need no entry. An entry on `main` is counted and never edited; correct it with a new one.

`pnpm versions` shows the numbers, `pnpm versions --check` runs the pull request check.
