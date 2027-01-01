# Evaluation runs

Each run of the harness writes a JSON file here.

**Kept in the repository:** `record` runs, which called the real model and cost money, and the three replays that `report.md` cites. The saved answers themselves are in `evaluation/cache*`, and `configs.json` holds the checksum and known failures of each named baseline.

**Not kept:** replays, rescores and self-checks. They use only the saved answers, so anyone can make them again for free. Older ones were removed from the repository in January 2027 and are still in its history.
