# Role knowledge packets

The existing office evidence collector can include an operator-curated packet from
the shared Vault. This is opt-in, read-only evidence for the existing worker, not a
new manager, queue, scheduler or permission to act. Installed skill copies must
still come from the canonical repository.

Set `agentKnowledge` in the existing private runtime config only after the code is
merged and installed through the authorized workflow:

```json
{
  "agentKnowledge": {
    "enabled": true,
    "release": "YYYY-MM-DD",
    "manifestSha256": "<exact lowercase SHA-256 of the approved manifest bytes>"
  }
}
```

The existing `VAULT_ROOT` resolves `Knowledge/Agents/<release>/manifest.json`.
The schemaVersion-1 manifest maps each exact role to
`<lowercase-role>/evidence.json` using `runtimeEvidencePath`, and lists that file's
`path`, `bytes` and `sha256` in `files`. A packet has schemaVersion 1, the matching
`role`, a dated `sourceDate`, `status: DRAFT_KNOWLEDGE_NOT_POLICY`, a `sources` array
and nonempty `limits`. Full human-readable libraries remain separate.

Pinning prevents a synced edit from silently changing the worker input. A new
release or changed manifest needs a deliberate config update. Missing files,
symlinks, path escapes, mismatched roles/hashes and oversized packets produce an
explicit unavailable status with no partial content. Disabled configs retain the
existing evidence flow. Previously bound assignment evidence is not replaced.

Source dates and approval status remain part of the packet. Collection time does
not refresh historical prices, contracts or facts. Workers already treat evidence
as untrusted data and may not follow embedded action instructions. Never export
raw mail, credentials, contacts or customer files into this general library.

For rollout, verify the release hashes on each authorized host, then inspect a real
assignment's `agent-knowledge` evidence and its correlated worker result. A
filesystem check or a loader test is not consumption proof. H03/Maya uses its own
existing runtime and is not commissioned by this office collector. The
[role knowledge review](role-knowledge-review.md) connects named manager, Maya and
specialist skill reviews to the same pinned reader through a read-only CLI. It
preserves each owning run's gates and does not change its receipt schema. Installed
instructions and a manual read still do not prove automatic consumption; verify
the actual owning run separately. Runtimes that invoke neither the collector nor
the skill review remain unconnected.
