# Legion Learning Benchmarks

Baseline harness for measuring harness-level self-enhancement without model weight changes.

Run a suite:

```sh
cd packages/legion
bun run bench/learning/index.ts --list
bun run bench/learning/index.ts --model provider/model --mode cold --runs 1
bun run bench/learning/index.ts --model provider/model --mode warm --runs 3
```

Task files live in `tasks/` and reference isolated fixture repos in `fixtures/`.
The default `learn-repeat.json` suite contains three independent failing-test fixtures
(`ts-arithmetic`, `ts-strings`, `ts-config`). `--list` validates and prints the tasks without
invoking a model. Each run copies the fixture to a temporary workdir, isolates Legion
home/learning store/config/data via `HOME`, `USERPROFILE`, `KILO_TEST_HOME` and `XDG_*`,
invokes `legion run --format json`, then runs the task's `verify` commands. Results include
tool event counts and `learnedNodes` captured from the isolated learning store so cold vs.
warm retention is measurable. Warm runs reuse the same project workdir and learning home per
task family; cold runs use a fresh home and workdir per run.

Gate model runs against thresholds or a previous baseline:

```sh
bun run bench/learning/index.ts --model provider/model --mode warm --runs 3 \
  --min-pass-rate 0.67 --baseline bench/learning/baseline.json --tolerance 0.05 \
  --out bench/learning/baseline.json
```

A failing gate prints the reasons and exits non-zero.

## Deterministic offline gate

CI runs `bun run bench:learning:gate` (`bench/learning/gate.ts`). It needs no model or API key
and fails (non-zero exit, structured checks with `--json`) when:

- task files are malformed, duplicate ids, missing fixtures, or have no verify commands;
- any fixture's setup fails or its verify commands already pass before the agent runs;
- the persisted learning harness fails to keep a cold context empty, retrieve prior
  error/fix/preference insights in a warm session, hide pending artifacts until human CLI
  approval, inject approved artifacts, credit outcomes to retrieved nodes, or alter a repo
  file when a fix artifact is approved/proposed.
