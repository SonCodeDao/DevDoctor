# DevDoctor

**Know what's wrong with your development environment before you start debugging your application.**

DevDoctor is a small, local CLI for diagnosing common development setup issues. It is designed for students and developers working with Java, Maven, Node.js and Git. It runs without third-party runtime dependencies and does not automatically change your system configuration.

## Quick start

Requires Node.js 20 or later. Run from a trusted terminal and trusted project directory.

```sh
node src/cli.js scan
node src/cli.js scan --port 3000
node src/cli.js scan --project ./my-project --json
```

Optional local installation (after extracting the source):

```sh
npm install -g .
devdoctor scan
```

The package has not been published to npm. No remote install command is currently supported.

## What it checks

| Check | What it verifies |
| --- | --- |
| Java, Maven, Node.js, npm, Git | Whether a fixed version command runs successfully |
| JAVA_HOME | Whether a Java executable exists under the configured installation root |
| CATALINA_HOME | Whether a Tomcat startup script exists under the configured root |
| Project markers | Presence of Maven, Gradle, Node.js, wrapper and Git markers |
| TCP port | Whether a listener is reachable over IPv4 or IPv6 loopback |

Statuses: `PASS`, `WARN`, `INFO`. Warnings include suggested actions. Missing optional tools may be normal for your project. Exit codes: `0` completed without warnings, `1` completed with warnings, `2` invalid input or execution error.

### Example output (illustrative)

```text
DevDoctor 0.1.0 | win32
PASS  java            java version "21"
WARN  mvn             Not found on PATH
      → Install Maven or use the project Maven wrapper if available.
PASS  node            v22.16.0
PASS  npm             10.9.2
PASS  git             git version 2.47.3
INFO  JAVA_HOME       Not set
INFO  CATALINA_HOME   Not set
INFO  project         pom.xml, .git
WARN  tcp:8080        Local TCP listener detected
      → Check whether another service is using this port before starting your app.
```

## Development

```sh
npm test
```

The built-in Node.js test runner covers missing commands, timeouts, environment paths, project detection, TCP probes, summary counts and CLI input validation. The included GitHub Actions workflow is configured for Linux, Windows and macOS with Node.js 20 and 22; it has not yet run on GitHub.

## Privacy and limits

DevDoctor does not send diagnostics to a server, install dependencies, or automatically fix your environment. It runs installed version commands using the local command lookup mechanism; use only with trusted executables, PATH and working directories. The TCP probe connects only to loopback and may appear in local service logs. Reports may contain information printed by local tools; review them before sharing publicly.

A closed loopback port is not proof that the port can be bound on every interface. Project markers do not verify dependency or Java/Tomcat version compatibility. Tomcat detection is limited to CATALINA_HOME; it does not scan the entire drive. Windows and macOS support are intended but have not been verified in this release.

## Roadmap

- Project-aware JDK and Maven compatibility checks
- Tomcat discovery and servlet namespace compatibility analysis
- Optional bilingual diagnostic explanations
- Windows and macOS verification before stable release

## License

MIT. See [LICENSE](LICENSE).
