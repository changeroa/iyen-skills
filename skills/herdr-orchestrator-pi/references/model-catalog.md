# Model catalog (pi workers)

Read this when selecting or reassigning a worker. Explicit user model constraints and the runtime's actual capabilities win. Pass the choice to the worker as `-- --model <provider>/<model> --thinking <level>` and verify it through the worker's `$PI_PROVIDER/$PI_MODEL $PI_REASONING_LEVEL`.

## Observed models

Checked 2026-12-03 with pi 1.7.0 against the LiteLLM proxy (OpenAI-compatible, subscription-backed, no per-call billing) configured as provider `litellm` in `models.json`. The search-agent key used then exposed only:

| Model | pi thinking levels |
| --- | --- |
| `litellm/gpt-6-luna` | off, minimal, low, medium, high, xhigh (clamped by pi to the model) |

Run `pi --list-models` in the consuming environment for the current list; other keys may expose `gpt-6.1-sol` and `gpt-6-astra`. No prices or benchmark scores are asserted here.

## Assignment policy

Operator policy (from the Codex catalog, 2026-10-30), not a measured comparison. Prefer the cheapest suitable choice: Luna, then Sol, then Astra.

| Work | Preferred | Escalation |
| --- | --- | --- |
| Scoped lookup, summary, repetitive edits with directly checkable output | Luna / medium | Sol / medium if Luna is unavailable or core errors recur after context is supplied |
| Bounded implementation and tests with defined files and checks | Sol / medium | Sol / high for persistent reasoning trouble; Astra / medium for hard diagnosis or integration decisions |
| Ambiguous design, hard diagnosis, high-risk review, integration decisions | Astra / medium | Astra / high; if unavailable, Sol / high only when narrowing keeps the acceptance criteria |

If a preferred model is not exposed, choose the next suitable one that is and record why; if none fits, report the limitation. Never fall back to a global default silently. Repair tool errors and missing context before treating a failure as a reason to escalate. A reused worker's previous model is not automatically right for its next task.
