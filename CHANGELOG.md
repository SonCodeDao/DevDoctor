# Changelog

## 1.2.0 — Unreleased

- Add confirmed project-local JDK, Node.js and conservative PATH repairs with exclusive creation of configuration files.
- Add `verify --repaired` and native-command `run` to apply a repair in a child environment without modifying system settings.
- Check Java runtime/compiler agreement and direct Maven requirements; check Node engines and numeric project version pins before creating a repair.

## 1.1.0 — Released 2026-12-18

- Add .NET SDK selection, Gradle wrapper checks, and local database listener diagnostics.
- Add `explain`, `fix --dry-run` and `verify`; offer a confirmed project-local Python virtual environment creation and post-creation verification.
- Require interactive consent, reserve only a new `.venv` path, and provide explicit recovery guidance on failure. Bulk repair remains preview-only.
- Add reproducible simulated benchmark cases and remediation safety tests.

## 1.0.0 — Released 2026-12-18

- Add focused Python and Docker diagnostic profiles and a general environment profile.
- Default to automatic multi-ecosystem project detection, with general checks for unknown projects; retain explicit `all` for a full inventory.
- Add Node.js/npm engine, package manager, lockfile and numeric version-file checks using SemVer.
- Check Python 3 and interpreter-specific pip, virtual or Conda environment selection, standard PEP 440 project requirements and common package managers.
- Check Docker CLI and Compose, and verify local Engine connectivity with a read-only IPC ping. Skip remote Docker endpoints.
- Add Git commit identity checks without exposing configured values, identify problematic PATH entry positions, and support multiple `--port` options and `--verbose`.
- Add `profiles` to the JSON report while retaining the existing fields and exit codes.
- Add live smoke tests and CI validation with real Python, Java/Maven, Node.js and Linux Docker tooling; run CI on pull requests, main branch pushes and manual dispatch to avoid duplicate feature-branch runs.
- Pin parsers and version evaluators for standard project configuration formats. Require Node.js 22.11+ in the 22.x line or Node.js 24.10+.

For the previous default full inventory behavior, pass `--profile all` explicitly. Automation can inspect the new `profiles` array to identify what was selected.

## 0.3.0 — Released 2026-12-18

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
