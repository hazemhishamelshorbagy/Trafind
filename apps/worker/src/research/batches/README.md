# Discovery batches

Each `<id>.json` here is a batch of generated strategy hypotheses, written by
`pnpm discover plan`. Committing it registers and counts every hypothesis in it
(`research/candidates.ts`) before any of them runs. Never edit a batch after it
has run: the study lock refuses it. See `docs/research-framework.md`.
