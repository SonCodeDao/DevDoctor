# Security policy

Security fixes are prioritized for the latest supported published release and current development version.

Report security vulnerabilities privately using [GitHub private vulnerability reporting](https://github.com/SonCodeDao/devdoctor/security/advisories/new) if enabled. If it is unavailable, contact the maintainer through the repository without publicly disclosing vulnerability details until a private channel is established.

Include the affected version, reproduction steps, expected impact and relevant sanitized evidence. Do not include credentials, tokens or personal information.

DevDoctor executes installed tools using the local environment, reads bounded project manifests, and performs loopback TCP and local Docker IPC probes. Remote Docker endpoints are skipped. Run it in trusted working directories with trusted PATH entries. Review reports before sharing them.

Repairs are opt-in and require an explicit interactive confirmation after a preview. The initial automated repair creates a new project-local Python environment only; it will not overwrite an existing environment or automatically remove a partial environment after a failure. Preview mode does not modify the project. Bulk repair is preview-only. No credentials, security settings or system-wide environment variables are modified.

Runtime repair files are also opt-in and created exclusively. They contain local paths and should not be shared or committed. Only explicit repaired verification or native command execution applies them to child process environments. Review local repair files before using them in an untrusted project.
