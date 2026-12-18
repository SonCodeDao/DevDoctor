# DevDoctor

[![CI](https://github.com/SonCodeDao/devdoctor/actions/workflows/ci.yml/badge.svg)](https://github.com/SonCodeDao/devdoctor/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

DevDoctor is a small, local CLI for diagnosing common development setup issues. It is designed for students and developers working with Java, Maven, Node.js and Git. It runs without third-party runtime dependencies and does not automatically change your system configuration.

## Quick start

Requires Node.js 22 or later. Node.js 22 and 24 LTS are the CI targets. Run from a trusted terminal and trusted project directory.

```sh
git clone https://github.com/SonCodeDao/devdoctor.git
cd devdoctor
node src/cli.js scan
node src/cli.js scan --port 3000
node src/cli.js scan --project ./my-project --json
```

Optional local installation (after extracting the source):

```sh
npm install -g .
devdoctor --version
devdoctor scan
```

The package has not been published to npm. No remote install command is currently supported.

## What it checks

| Check | What it verifies |
| --- | --- |
| Java, Maven, Node.js, npm, Git | Whether a fixed version command runs successfully |
| PATH | Whether entries are absolute, nonempty, and accessible directories |
| JAVA_HOME | Whether a Java executable exists under the configured installation root |
| CATALINA_HOME | Whether a Tomcat startup script exists under the configured root |
| Project markers | Presence of Maven, Gradle, Node.js, wrapper and Git markers |
| TCP port | Whether a listener is reachable over IPv4 or IPv6 loopback |

Statuses: `PASS`, `WARN`, `INFO`. Warnings include suggested actions. Missing optional tools may be normal for your project. Exit codes: `0` completed without warnings, `1` completed with warnings, `2` invalid input or execution error.

### Example output (illustrative)

```text
DevDoctor 0.2.0 | win32
PASS  java            java version "21"
WARN  mvn             Not found on PATH
      → Install Maven or use the project Maven wrapper if available.
PASS  node            v22.16.0
PASS  npm             10.9.2
PASS  git             git version 2.47.3
PASS  PATH            12 entries; all are accessible directories
INFO  JAVA_HOME       Not set
INFO  CATALINA_HOME   Not set
INFO  project         pom.xml, .git
WARN  tcp:8080        Local TCP listener detected
      → Check whether another service is using this port before starting your app.
```

### Troubleshooting

- **A version command fails:** run the same command in your terminal. Check installation, PATH and execution permissions. On Windows, Maven and npm are invoked through the command interpreter because they may be batch wrappers.
- **PATH warns:** remove stale or empty entries and use absolute paths. Reopen the terminal after updating the environment. DevDoctor reports counts without printing PATH contents.
- **JAVA_HOME or CATALINA_HOME warns:** verify that the variable points to the installation root and the expected file exists.
- **A port is occupied:** inspect the service listening locally before choosing a different port or stopping that service.
- **JSON automation:** `devdoctor scan --json --port 3000` emits a report with `version`, `platform`, `checks` and `summary`. Treat exit code 1 as a completed scan with warnings. Consumers should handle additional check IDs, including `PATH` introduced in 0.2.0.

## Development

```sh
npm test
```

The built-in Node.js test runner covers missing commands, timeouts, environment paths, project detection, TCP probes, summary counts and CLI input validation. GitHub Actions runs independent jobs on Linux, Windows and macOS with Node.js 22 and 24. Consult the CI badge and workflow runs for actual results.

See [CONTRIBUTING.md](CONTRIBUTING.md) for development guidelines and [SECURITY.md](SECURITY.md) for vulnerability reporting.

## Privacy and limits

DevDoctor does not send diagnostics to a server, install dependencies, or automatically fix your environment. It runs installed version commands using the local command lookup mechanism; use only with trusted executables, PATH and working directories. The TCP probe connects only to loopback and may appear in local service logs. Reports may contain information printed by local tools; review them before sharing publicly.

A closed loopback port does not guarantee availability on other network interfaces. Project markers do not verify dependency or Java/Tomcat version compatibility. Home checks verify expected files without executing them. Tomcat detection is limited to CATALINA_HOME. PATH checks do not verify ordering, directory permissions for every user, or executable identity.

## Roadmap

- Project-aware JDK and Maven compatibility checks
- Tomcat discovery and servlet namespace compatibility analysis
- Optional bilingual diagnostic explanations
- Project-specific diagnostics and compatibility checks

## License

MIT. See [LICENSE](LICENSE).
