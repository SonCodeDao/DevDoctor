# Contributing to DevDoctor

Use a supported Node.js 22 or 24 LTS patch release. Install locked dependencies with `npm ci --ignore-scripts`, create a topic branch, make focused changes, and run `npm test` before opening a pull request. Run `npm run test:smoke -- <profile>` with the required tools installed for changes affecting live diagnostics. The runtime dependencies provide XML/TOML parsing and SemVer/PEP 440 evaluation. Justify any new dependency and include lockfile updates.

For diagnostic changes, add tests for successful checks, missing tools, invalid configuration and inconclusive results where relevant. Keep diagnostics read-only, use fixed command arguments, and avoid placing user input in shell commands. Preserve the JSON report structure where practical.

In your pull request, describe the problem, implementation, test results and any platform-specific limitations. Disclose significant AI assistance and review generated changes for correctness, security and maintainability.

For bugs, include the DevDoctor version, operating system, Node.js version, reproduction steps and sanitized output. Never attach credentials, private paths or other sensitive data.
