---
description: Fugu model router — per-stage model assignments, or escalation protocol when stuck
---

Invoke the `advisor` skill. If arguments were given, treat them as context:
"stuck" or a problem description → run Mode 2 (escalation: `./ff5 advise --stuck`,
then consult the fable-advisor agent with the failure context). A slice id →
run Mode 1 (`./ff5 advise --slice-id <id>`) and apply the assignment table.
No arguments → Mode 1 for the active slice, or print the table (`./ff5 advise`).

ARGUMENTS: $ARGUMENTS
