# DevDoctor

[![CI](https://github.com/SonCodeDao/devdoctor/actions/workflows/ci.yml/badge.svg)](https://github.com/SonCodeDao/devdoctor/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

DevDoctor is a local developer diagnostics CLI. It detects project technologies, checks the installed tools and declared project requirements, and explains findings before you spend time debugging application code. It works with Java/Maven, Node.js, Python, Docker, Git and local TCP ports.

## Quick start

Requires Node.js 22.11 or newer in the 22.x LTS line, or Node.js 24.10 or later. Node.js 22 and 24 are the CI targets. Run from a trusted terminal and trusted project directory.

```sh
git clone https://github.com/SonCodeDao/devdoctor.git
cd devdoctor
npm ci --ignore-scripts
node src/cli.js scan
node src/cli.js scan --port 3000 --port 8080
node src/cli.js scan --project ./my-project --json
node src/cli.js scan --profile auto --project ./my-project
```

Optional local installation (after extracting the source):

```sh
npm install -g .
devdoctor --version
devdoctor scan
```

For a published version, download the package archive from [GitHub Releases](https://github.com/SonCodeDao/devdoctor/releases). For example, install v0.3.0 with `npm install -g ./devdoctor-local-0.3.0.tgz`. The package is not published to the npm registry.

## Scan profiles

| Profile | Checks |
| --- | --- |
| `auto` (default) | Scan every detected ecosystem. If no supported markers are present, run general checks. Gradle-only projects skip Maven checks. |
| `general` | Shared environment diagnostics only |
| `all` | Run every specialty, useful for checking a development workstation. Missing unrelated tools can generate warnings. |
| `java` | Java, Maven and Tomcat environment and selected project checks |
| `node` | Node.js and selected package manager, versions, engine requirements and lockfiles |
| `python` | Python 3, interpreter-specific pip, virtual environment, project requirements and common package managers |
| `docker` | Docker CLI, Compose, local Engine and project markers |
| `dotnet` | Installed SDK inventory and SDK selected in the project directory |
| `gradle` | Java toolchain and local Gradle wrapper completeness and declared distribution |
| `database` | Local listener checks on PostgreSQL, MySQL, Redis and SQL Server standard ports |

Every profile includes Git, PATH, project markers and loopback TCP probes. `--port` can be repeated; the default is 8080. Use `--verbose` to display informational hints as well as warnings.

```sh
devdoctor scan --project ./spring-app --port 8080
devdoctor scan --profile java --project ./spring-app --json
devdoctor scan --profile node --project ./web-app --port 3000 --port 5173
devdoctor scan --profile python --project ./api --verbose
devdoctor scan --profile docker --project ./deployment --json
devdoctor scan --profile all
devdoctor scan --profile dotnet --project ./dotnet-app
devdoctor scan --profile gradle --project ./gradle-app
devdoctor scan --profile database --database postgres
```

## What it checks

| Check | What it verifies |
| --- | --- |
| Git | Version command, effective commit identity and basic email format in a selected repository root (values remain private) |
| PATH | Whether entries are absolute, nonempty, and accessible directories, with one-based problem positions |
| Java, javac and Maven | Whether fixed version commands run successfully |
| JAVA_HOME | Whether the configured JDK contains both the Java runtime and compiler files for your platform |
| MAVEN_HOME | Whether the optional Maven installation directory contains the expected platform script |
| Java toolchain | Whether `java` and `javac` report the same major version |
| Maven Java | Whether the Java runtime reported by `mvn -version` has the same major version as `java -version` |
| Maven wrapper | Whether the selected project contains the platform wrapper script and its configuration file |
| Maven project Java | Whether the Maven runtime or PATH compiler meets a numeric Java requirement declared directly in the selected POM |
| CATALINA_HOME | Whether a Tomcat startup script exists under the configured root |
| Node.js | Runtime version against `engines.node`, `.nvmrc` and `.node-version` |
| Node package manager | npm, pnpm, Yarn or Bun selection, exact `packageManager` version, `engines.npm` and conflicting lockfiles |
| Python | Python 3 interpreter, its own pip and active virtual/Conda environment; uv, Poetry or Pipenv when detected |
| Python project | PEP 440 `[project].requires-python` in `pyproject.toml` and numeric `.python-version` |
| Docker | CLI and Compose versions, selected local Unix socket or Windows named pipe Engine ping |
| Project markers | Presence of supported Java, Node.js, Python, Docker and Git project files |
| TCP ports | Whether a listener is reachable over IPv4 or IPv6 loopback on each requested port |

Statuses: `PASS`, `WARN`, `INFO`. Warnings include suggested actions. Missing optional tools may be normal for your project. Exit codes: `0` completed without warnings, `1` completed with warnings, `2` invalid input or execution error.

### Example output (illustrative excerpt)

```text
DevDoctor 1.0.0 | win32 | java, node
PASS  java               java version "21"
PASS  javac              javac 21.0.5
PASS  node               v22.16.0
PASS  git                git version 2.47.3
WARN  maven-java         java 21; Maven Java 17 (different major versions)
      → Check JAVA_HOME and Maven runtime selection; different JDKs may be intentional.
WARN  maven-project-java pom.xml declares Java 21 (maven.compiler.release); Maven Java 17 is older
      → Select a JDK 21 or newer through JAVA_HOME, PATH or Maven toolchains; verify the project's effective configuration.
PASS  node-engine        node 22.16.0 satisfies engines.node (>=22)
WARN  tcp:8080           Local TCP listener detected
      → Check whether another service is using this port before starting your app.
```

### Troubleshooting

- **A version command fails:** run the same command in your terminal. Check installation, PATH and execution permissions. On Windows, Maven and npm are invoked through the command interpreter because they may be batch wrappers.
- **PATH warns:** review the one-based positions reported for stale or empty entries, use absolute paths and reopen the terminal after updating the environment. DevDoctor does not print PATH contents.
- **Git identity warns:** configure the intended Git name and email in the selected repository. Reports indicate missing fields without exposing the values.
- **JAVA_HOME, MAVEN_HOME or CATALINA_HOME warns:** verify that the variable points to the installation root and the expected files exist. `JAVA_HOME` should point to a full JDK containing both `java` and `javac`.
- **Java and Maven versions differ:** compare `java -version`, `javac -version` and `mvn -version`. Verify your intended JDK and check PATH and JAVA_HOME. Different major versions may be intentional; matching versions only indicate a consistent major version.
- **Maven project Java warns:** select a JDK that meets the compiler requirement declared in `pom.xml`. The check recognizes `maven.compiler.release`, `source` and `target` properties, direct Maven Compiler Plugin configuration, and `java.version` for projects using the Spring Boot starter parent. Simple local property references are resolved. Maven toolchains may intentionally use a different compiler.
- **Maven wrapper warns:** restore the platform script (`mvnw` or `mvnw.cmd`) and `.mvn/wrapper/maven-wrapper.properties` from the trusted project repository. DevDoctor checks file presence without running the wrapper. See the [Apache Maven Wrapper documentation](https://maven.apache.org/tools/wrapper/).
- **Node runtime or package manager warns:** select the version required by `package.json` and the version file. Review conflicting lockfiles before changing or installing dependencies.
- **Python requirement or environment warns:** compare the selected interpreter with `pyproject.toml`, activate the intended `.venv` or Conda environment, and use that interpreter's pip or the detected project package manager.
- **Docker Engine warns:** start the local Engine or Docker Desktop, verify the selected context and check supported socket permissions. Remote Docker contexts are reported as inconclusive without connection attempts.
- **A port is occupied:** inspect the service listening locally before choosing a different port or stopping that service.
- **JSON automation:** `devdoctor scan --json --port 3000` emits `version`, `platform`, `profiles`, `checks` and `summary`. Treat exit code 1 as a completed scan with warnings. Consumers should handle additional check IDs and use `--profile all` to request the full inventory explicitly.

## Migrating from 0.3.0

The default profile is now `auto`, which selects relevant specialties based on project markers and falls back to general checks. Use `devdoctor scan --profile all` for a complete inventory. JSON retains `version`, `platform`, `checks` and `summary` and adds `profiles`. The supported Node.js baseline is now 22.11 in the 22.x line or 24.10 and later.

## Troubleshoot and repair

### Project-local runtime repairs (1.2.0)

```sh
devdoctor fix JAVA_HOME --jdk /path/to/jdk --project ./app --dry-run
devdoctor fix JAVA_HOME --jdk /path/to/jdk --project ./app
devdoctor fix node-engine --node-home /path/to/node/bin --project ./web --dry-run
devdoctor fix PATH --project ./app --dry-run
devdoctor verify --repaired --profile java --project ./app
devdoctor run --project ./app -- java -version
```

The Java repair validates the chosen runtime and compiler and checks direct Maven requirements. If `--jdk` is omitted, DevDoctor attempts to discover the currently selected JDK. The Node repair requires the directory containing an installed Node executable and checks declared project engine and numeric version constraints. PATH repair removes only empty and exact duplicate entries in the child environment; unavailable and relative paths require manual review.

After confirmation, each repair creates a new `.devdoctor-java.json`, `.devdoctor-node.json` or `.devdoctor-path.json` in the selected project. Existing repair files are never overwritten. `verify --repaired` and `run` apply them only to child processes. `run` launches native executables without a shell; Windows batch wrappers are not supported by this command. Existing shell sessions and system settings remain unchanged. Repair files contain local installation paths; keep them out of version control. Delete the corresponding repair file to undo the selection. Normal scans do not load repair files.

Use the check ID printed in the scan (case-sensitive).

```sh
devdoctor scan --profile python --project ./api
devdoctor explain python-venv --profile python --project ./api
devdoctor fix python-venv --dry-run --project ./api
devdoctor fix python-venv --project ./api
devdoctor verify --profile python --project ./api
devdoctor fix --all --dry-run --project ./api
```

| Issue | Repair | Verification and recovery |
| --- | --- | --- |
| `python-venv` (missing project-local environment) | Create a new `.venv` using a compatible detected base Python 3 interpreter after typing `yes` interactively. No pre-existing file, symlink or directory is overwritten. Requires project write access. | Verify the actual environment prefix, `pyvenv.cfg`, and bundled pip. Activate it in your shell, then run `verify`. Inspect and remove only the newly created environment if recovery is required. |
| PATH, JAVA_HOME, runtime conflicts, Git identity, Docker, Gradle, database and other checks | Manual explanation and suggested action; automated modification unavailable. | Re-run the relevant profile after following trusted setup instructions. |

Dry-run displays the intended directory and command without creating it. Bulk repair is preview-only. Noninteractive execution cannot confirm repairs. The virtual environment operation bootstraps bundled pip locally (no project dependencies or downloaded scripts are executed). Failed repairs can leave a new or incomplete `.venv`; the tool reports recovery guidance and does not automatically remove files.

Database probes connect only to loopback. A reachable listener cannot establish that it is the expected database, authenticate, or execute queries. Use `--database postgres` (or `mysql`, `redis`, `sqlserver`) to warn about an explicitly required standard port. Gradle wrapper checks do not run scripts, load JARs, or download distributions. .NET uses SDK selection in the specified directory without running builds.

## Development

```sh
npm ci --ignore-scripts
npm test
npm run test:smoke -- node
npm run benchmark
```

The built-in Node.js test runner covers successful checks, missing commands, timeouts, malformed project files, incompatible versions, virtual environments, remote Docker contexts, local IPC/TCP probes, and CLI input validation. CI runs on pull requests, pushes to `main`, and manual dispatch, avoiding duplicate branch and pull request runs. It exercises real Node.js, Python and Java/Maven smoke scenarios on Linux, Windows and macOS, and the real Docker scenario on Linux. Run a matching smoke profile locally when the necessary tools are installed (`npm run test:smoke -- java python docker`). Consult workflow runs for actual results.

See [CONTRIBUTING.md](CONTRIBUTING.md) for development guidelines and [SECURITY.md](SECURITY.md) for vulnerability reporting.

## Privacy and limits

DevDoctor runs read-only diagnostics using trusted local executables, PATH and project directories. It reads local project manifests with bounded file sizes, invokes version and metadata checks, and performs loopback TCP or local Docker IPC probes. Package manager version checks disable supported network and project-selection behaviors. DevDoctor does not install project dependencies, launch project scripts, send diagnostics to a server, or automatically fix your environment. Review output before sharing it.

- Local manifest reads are limited to 256 KiB UTF-8. Maven analysis rejects DTDs and checks direct POM declarations. Effective POMs, inherited profiles, toolchains and dependency compatibility remain outside its scope.
- Node checks compare standard SemVer declarations and numeric version files. Project-specific manager shims, workspaces and named aliases may need separate verification. Python compares standard PEP 440 project requirements and numeric version pins; Poetry-specific constraints and multi-version pins are not resolved.
- Docker Engine checks use local Unix sockets or local Windows named pipes. Remote SSH and TCP contexts are skipped. Compose files are detected without parsing or running them.
- Home and wrapper checks verify expected files. Tomcat detection relies on `CATALINA_HOME`. A closed loopback port does not guarantee availability on other interfaces or identify the owning process.

## Roadmap

- Tomcat discovery and servlet namespace compatibility analysis
- Deeper .NET requirements, Gradle compatibility and database protocol checks
- Deeper workspace and lockfile consistency diagnostics
- Optional bilingual diagnostic explanations

## License

MIT. See [LICENSE](LICENSE).
