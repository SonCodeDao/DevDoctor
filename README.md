# DevDoctor

[![CI](https://github.com/SonCodeDao/devdoctor/actions/workflows/ci.yml/badge.svg)](https://github.com/SonCodeDao/devdoctor/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

DevDoctor is a local CLI for diagnosing development environment and project setup issues. It checks Java, Maven, Node.js and Git, compares Maven compiler requirements with the installed JDK, and provides actionable findings without automatically changing system configuration. It uses the `saxes` XML parser for bounded local POM analysis.

## Quick start

Requires Node.js 22 or later. Node.js 22 and 24 LTS are the CI targets. Run from a trusted terminal and trusted project directory.

```sh
git clone https://github.com/SonCodeDao/devdoctor.git
cd devdoctor
npm ci --ignore-scripts
node src/cli.js scan
node src/cli.js scan --port 3000
node src/cli.js scan --project ./my-project --json
node src/cli.js scan --profile auto --project ./my-project
```

Optional local installation (after extracting the source):

```sh
npm install -g .
devdoctor --version
devdoctor scan
```

For a published version, download the package archive from [GitHub Releases](https://github.com/SonCodeDao/devdoctor/releases). For example, install v0.2.0 with `npm install -g ./devdoctor-local-0.2.0.tgz`. The package is not published to the npm registry.

## Scan profiles

| Profile | Checks |
| --- | --- |
| `all` (default) | All available diagnostics |
| `auto` | Detect Java/Maven or Node.js project markers; scan both ecosystems for mixed or unrecognized projects. Gradle-only projects skip Maven checks. |
| `java` | Java, Maven and Tomcat environment and selected project checks |
| `node` | Node.js and npm checks |

Every profile includes Git, PATH, project markers and a loopback TCP probe.

```sh
devdoctor scan --profile auto --project ./spring-app --port 8080
devdoctor scan --profile java --project ./spring-app --json
devdoctor scan --profile node --project ./web-app --port 3000
```

## What it checks

| Check | What it verifies |
| --- | --- |
| Java, javac, Maven, Node.js, npm, Git | Whether a fixed version command runs successfully |
| PATH | Whether entries are absolute, nonempty, and accessible directories |
| JAVA_HOME | Whether the configured JDK contains both the Java runtime and compiler files for your platform |
| MAVEN_HOME | Whether the optional Maven installation directory contains the expected platform script |
| Java toolchain | Whether `java` and `javac` report the same major version |
| Maven Java | Whether the Java runtime reported by `mvn -version` has the same major version as `java -version` |
| Maven wrapper | Whether the selected project contains the platform wrapper script and its configuration file |
| Maven project Java | Whether the Maven runtime or PATH compiler meets a numeric Java requirement declared directly in the selected POM |
| CATALINA_HOME | Whether a Tomcat startup script exists under the configured root |
| Project markers | Presence of Maven, Gradle, Node.js, wrapper and Git markers |
| TCP port | Whether a listener is reachable over IPv4 or IPv6 loopback |

Statuses: `PASS`, `WARN`, `INFO`. Warnings include suggested actions. Missing optional tools may be normal for your project. Exit codes: `0` completed without warnings, `1` completed with warnings, `2` invalid input or execution error.

### Example output (illustrative)

```text
DevDoctor 0.3.0 | win32
PASS  java            java version "21"
PASS  javac           javac 21.0.5
PASS  mvn             Apache Maven 3.9.9
PASS  node            v22.16.0
PASS  npm             10.9.2
PASS  git             git version 2.47.3
PASS  PATH            12 entries; all are accessible directories
INFO  JAVA_HOME       Not set
PASS  java-toolchain  java 21; javac 21 (matching major versions)
INFO  MAVEN_HOME      Not set
WARN  maven-java      java 21; Maven Java 17 (different major versions)
      → Check JAVA_HOME and Maven runtime selection; different JDKs may be intentional.
PASS  maven-wrapper   Platform wrapper script and configuration file exist
WARN  maven-project-java pom.xml declares Java 21 (maven.compiler.release); Maven Java 17 is older
      → Select a JDK 21 or newer through JAVA_HOME, PATH or Maven toolchains; verify the project's effective configuration.
INFO  CATALINA_HOME   Not set
INFO  project         pom.xml, .git
WARN  tcp:8080        Local TCP listener detected
      → Check whether another service is using this port before starting your app.
```

### Troubleshooting

- **A version command fails:** run the same command in your terminal. Check installation, PATH and execution permissions. On Windows, Maven and npm are invoked through the command interpreter because they may be batch wrappers.
- **PATH warns:** remove stale or empty entries and use absolute paths. Reopen the terminal after updating the environment. DevDoctor reports counts without printing PATH contents.
- **JAVA_HOME, MAVEN_HOME or CATALINA_HOME warns:** verify that the variable points to the installation root and the expected files exist. `JAVA_HOME` should point to a full JDK containing both `java` and `javac`.
- **Java and Maven versions differ:** compare `java -version`, `javac -version` and `mvn -version`. Verify your intended JDK and check PATH and JAVA_HOME. Different major versions may be intentional; matching versions only indicate a consistent major version.
- **Maven project Java warns:** select a JDK that meets the compiler requirement declared in `pom.xml`. The check recognizes `maven.compiler.release`, `source` and `target` properties, direct Maven Compiler Plugin configuration, and `java.version` for projects using the Spring Boot starter parent. Simple local property references are resolved. Maven toolchains may intentionally use a different compiler.
- **Maven wrapper warns:** restore the platform script (`mvnw` or `mvnw.cmd`) and `.mvn/wrapper/maven-wrapper.properties` from the trusted project repository. DevDoctor checks file presence without running the wrapper. See the [Apache Maven Wrapper documentation](https://maven.apache.org/tools/wrapper/).
- **A port is occupied:** inspect the service listening locally before choosing a different port or stopping that service.
- **JSON automation:** `devdoctor scan --json --port 3000` emits a report with `version`, `platform`, `checks` and `summary`. Treat exit code 1 as a completed scan with warnings. Consumers should handle additional check IDs (for example, `java-toolchain` and `maven-java`).

## Development

```sh
npm ci --ignore-scripts
npm test
```

The built-in Node.js test runner covers missing commands, timeouts, environment paths, project detection, TCP probes, summary counts and CLI input validation. GitHub Actions runs independent jobs on Linux, Windows and macOS with Node.js 22 and 24. Consult the CI badge and workflow runs for actual results.

See [CONTRIBUTING.md](CONTRIBUTING.md) for development guidelines and [SECURITY.md](SECURITY.md) for vulnerability reporting.

## Privacy and limits

DevDoctor does not send diagnostics to a server, install project dependencies, or automatically fix your environment. It runs installed version commands using the local command lookup mechanism; use only with trusted executables, PATH and working directories. The TCP probe connects only to loopback and may appear in local service logs. Reports may contain information printed by local tools; review them before sharing publicly.

A closed loopback port does not guarantee availability on other network interfaces. Java version comparisons use reported major versions. POM analysis reads at most 256 KiB of local UTF-8 XML, rejects DTDs, and does not execute Maven or resolve external files. It checks direct declarations, not the effective POM, inherited properties, active profiles, plugin executions, toolchains, Java target support, or dependency compatibility. Unrecognized or failed version commands make comparisons inconclusive. Home checks and wrapper checks verify file presence without proving the files can execute or that the wrapper distribution is valid. Tomcat detection is limited to CATALINA_HOME. PATH checks do not verify ordering, directory permissions for every user, or executable identity.

## Roadmap

- Node.js project runtime and package manager requirements
- Tomcat discovery and servlet namespace compatibility analysis
- Python and container environment profiles
- Optional bilingual diagnostic explanations

## License

MIT. See [LICENSE](LICENSE).
