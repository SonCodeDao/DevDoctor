# Changelog

## 0.3.0 — Unreleased

- Check the Java compiler (`javac`) and require a full JDK when `JAVA_HOME` is configured.
- Compare the Java runtime, compiler, and Maven-reported Java major versions, including legacy Java 8 version strings.
- Check the optional `MAVEN_HOME` installation root and the selected project's Maven wrapper files without executing wrappers or downloading dependencies.
- Recommend the project wrapper when system Maven fails and the expected wrapper files exist.
- Add `all`, `auto`, `java` and `node` scan profiles so unrelated tool checks can be skipped while preserving the default full scan.
- Analyze direct compiler requirements in a local Maven POM, including simple property references and Spring Boot parent projects, and warn when the reported JDK major version is older.
- Add a pinned XML parser with a lockfile, bounded reads and DTD rejection; install dependencies in CI before testing.
- Add regression tests for mismatches, incomplete configurations, legacy versions, command failures, and both Windows and POSIX wrapper layouts.

The existing JSON report structure is preserved. Additional check IDs affect summary counts and may generate additional warnings. The `JAVA_HOME` check now requires the JDK compiler in addition to the runtime.

## 0.2.0 — Released 2026-12-18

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
