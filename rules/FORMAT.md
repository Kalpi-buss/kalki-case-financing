# Rules file format

One rules file per case, written by hand, published at a tagged commit before listing (SOW Deliverable 3). It maps court entries to steps, results and deadlines. Only entries the court itself writes count; a party's own filing never does.

- **File:** `rules/<case-id>.json`.
- **Tag:** `rules-<case-id>-v<n>`, made by the team on the commit that adds or changes the file, before the case is listed. A file cannot hold its own commit, so the tag is the link: the follow page shows the tag and the commit it points to (`git rev-list -n 1 rules-<case-id>-v1`) and links both on GitHub. A changed file gets a new tag; a listed case keeps the tag it was listed with (`tag` below).
- **Record links:** every entry has `record_url`, the public page of that court entry (CourtListener's RECAP archive where it has it), so the follow page links each step to its public record. `document_sha256` is the SHA-256 of the RECAP document when one exists; the check tool recomputes it.

## Fields

| Field | Meaning |
|---|---|
| `case_id` | Short id used in file and tag names |
| `tag` | The tag this file is published under, e.g. `rules-<case-id>-v1` |
| `court`, `case_number`, `case_title` | As on the court record |
| `case_record_url` | Public page of the whole case record |
| `decided` | `true`: phase 0 replays only past, decided cases |
| `funding_window_hours` | How long after the target is reached a signer must call `fund_escrow` (24, see SPRINT_PLAN.md) |
| `steps[]` | One per escrow milestone, in escrow order |
| `steps[].index` | Milestone index in the escrow |
| `steps[].name` | Plain name of the step, as the app shows it |
| `steps[].amount` | Test USDC base units (7 decimals); must equal the escrow milestone |
| `steps[].deadline` | Date (YYYY-MM-DD) after which a missing entry means the step is missed and refunded |
| `steps[].entry` | The court entry that releases the step: `number`, `date`, `kind`, `written_by` (always `court`), `record_url`, `document_sha256` (or null) |
| `results` | For `won`, `settled` and `lost`: the court entry that shows that result, same shape as `steps[].entry`, or null if that result cannot happen in this case |

The check tool refuses an entry whose `written_by` is not the court, an entry whose text or document changes between two reads, and an entry already used for another step.

See [example.json](example.json) for the shape. It is an example of the format only, not a case.
