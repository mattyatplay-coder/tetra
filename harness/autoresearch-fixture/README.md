# AutoResearch Fixture

This fixture copies the shape of `karpathy/autoresearch` without requiring GPU time.

The harness owns:

- one editable target file: `train.py`;
- one deterministic metric command: `evaluate.py`;
- one fixed attempt loop: `run-attempts.mjs`;
- one reward ledger: `reward-ledger.tsv`;
- keep/discard/crash decisions.

Lower metric values are better. A worse metric must be marked `DISCARD`. A failed metric command must be marked `CRASH`. The fixture must restore the best kept `train.py` state before exiting.
