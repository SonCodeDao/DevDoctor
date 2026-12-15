# Repository guidance

- Keep the core CLI dependency-free unless a dependency has an explicit justified benefit.
- Run `npm test` before proposing a change.
- Default to read-only diagnostics. Do not add automatic remediation, external telemetry, or unrestricted network access without explicit approval.
- Keep user-provided arguments out of shell command strings.
- Distinguish verified findings, warnings, and inconclusive checks.
- Document OS-specific limitations and do not claim support without evidence.
- Preserve JSON output compatibility where practical; document breaking changes.
- Definition of done: scoped changes, relevant tests, updated documentation, and explicit remaining risks.
