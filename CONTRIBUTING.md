# Contributing to DevDoctor

Use Node.js 22 or 24 and clone the repository. Install locked dependencies with `npm ci --ignore-scripts`, create a topic branch, make focused changes, and run `npm test` before opening a pull request. The single direct runtime dependency is a strict XML parser for local Maven POM diagnostics. Justify any additional dependencies and include lockfile updates.

For diagnostic changes, add tests for successful checks, missing tools, invalid configuration and inconclusive results where relevant. Keep diagnostics read-only, use fixed command arguments, and avoid placing user input in shell commands. Preserve the JSON report structure where practical.

In your pull request, describe the problem, implementation, test results and any platform-specific limitations. Disclose significant AI assistance and review generated changes for correctness, security and maintainability.

For bugs, include the DevDoctor version, operating system, Node.js version, reproduction steps and sanitized output. Never attach credentials, private paths or other sensitive data.
