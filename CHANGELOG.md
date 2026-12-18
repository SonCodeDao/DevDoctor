# Changelog

## 0.2.0 — Release candidate

- Add PATH diagnostics for unset, empty, relative and unavailable directory entries without exposing paths in reports.
- Distinguish missing commands, timeouts, permissions, terminating signals and unsuccessful command exits.
- Validate expected home files instead of accepting directories with executable names.
- Add `--version` and source the CLI and report version from package metadata.
- Improve invalid project path feedback and package metadata.
- Update CI to Node.js 22 and 24 on Linux, Windows and macOS, with independent matrix jobs and maintained actions.
- Raise the minimum Node.js version to 22 because Node.js 20 is end-of-life.
- Add regression tests, troubleshooting, contribution guidance and security reporting instructions.

JSON retains the existing report structure. The new PATH check changes the aggregate counts and may produce a warning where an earlier release did not.

## 0.1.0 — Initial prototype

- Local version checks for Java, Maven, Node.js, npm and Git.
- JAVA_HOME and CATALINA_HOME checks.
- Project marker detection and loopback TCP probe.
- Human-readable and JSON output, with exit status codes.
- 14 automated tests and a cross-platform CI configuration.
