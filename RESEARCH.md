# Product research and scope

## Existing tools and lessons

| Tool | Existing strength | DevDoctor decision |
| --- | --- | --- |
| [Flutter Doctor](https://docs.flutter.dev/install/troubleshoot) | Flutter/Android-specific environment and license guidance | Keep uncertainty explicit and version-aware. [Issue #191487](https://github.com/flutter/flutter/issues/191487) illustrates a detection failure after an SDK CLI change. |
| [Expo Doctor](https://docs.expo.dev/develop/tools/) | Expo-specific dependency and project health checks | Prefer project declarations and known rules, with no external catalog dependency. [Issue #51826](https://github.com/expo/expo/issues/51826) documents a case involving unavailable recommended versions. |
| [Homebrew Doctor](https://docs.brew.sh/Manpage.html) | Environment-specific diagnostic warnings | Avoid presenting every possible warning as a confirmed cause of failure. |
| [npm doctor](https://docs.npmjs.com/cli/commands/npm-doctor/) | npm registry, permissions and cache health | Leave cache repair and registry checks to the specialist tool, with explicit local-only scope. |
| [Mise](https://mise.jdx.dev/troubleshooting.html) | Runtime installation, activation troubleshooting and environment setup | Recommend trusted runtime managers instead of automatically installing or replacing runtimes. |
| [Devbox](https://www.jetify.com/devbox) | Declarative, reproducible development environments | Diagnose existing projects without requiring migration to an environment manager. |

The opportunity is a consistent, cross-ecosystem workflow for identifying a likely environment problem, explaining the evidence, previewing a small repair and verifying it. This is a product hypothesis, not a claim of uniqueness or measured superiority.

## Audit and benchmark

Version 1.0.0 had 60 automated tests and six independently successful CI jobs. The historical Node.js 20 macOS cancellation was caused by hosted-runner capacity according to GitHub's check annotation. The current baseline uses Node.js 22/24 and verified live smoke tests. The working tree was clean before this iteration. Main limitations were static hints without an execution workflow, missing .NET/Gradle/database profiles, and no focused remediation fixture benchmark.

Run `npm run benchmark` for deterministic fixtures covering healthy and faulty checks, version conflict, port occupancy, and unsupported repair. It reports expected/actual outcomes and elapsed time. These fixtures use injected responses and therefore do not establish population-level accuracy or real-world remediation success. Remediation tests verify consent, mocked creation, failure and refusal to overwrite using temporary directories. No real system repair runs in CI.
