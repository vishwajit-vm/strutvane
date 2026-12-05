# Security Policy

## Reporting a vulnerability

**Please do not open public issues, discussions or pull requests for security problems.**

Report vulnerabilities privately through **GitHub private vulnerability reporting**:

- in the repository of the affected package, open the **Security** tab and choose **Report a vulnerability** (for example [strutvane-framework](https://github.com/vishwajit-vm/strutvane-framework/security/advisories/new) or [strutvane-auth](https://github.com/vishwajit-vm/strutvane-auth/security/advisories/new));
- if you are not sure which package is affected, report it on [this hub repository](https://github.com/vishwajit-vm/strutvane/security/advisories/new).

Please include the package and version, what an attacker can do, and the steps or a proof of concept to reproduce it. The report stays private between you and the maintainers until a fix is released.

We aim to:
- acknowledge your report within **48 hours**
- give an initial assessment within **5 business days**
- release a fix for high or critical issues within **14 days** where feasible, with coordinated disclosure, a GitHub security advisory and credit (unless you prefer not to be named)

## Supported versions

Strutvane is in early **0.x** (see [STATE.md](STATE.md) for what is live). Before 1.0, security fixes ship as a new version on npm `latest`; they are not backported to older versions.

| Version | Supported with security fixes |
|---|---|
| The newest version of each package on npm `latest` (for example `@strutvane/framework` 0.2.x, and 0.3.x once it is released) | Yes |
| Older 0.x versions, including every `-next.N` pre-release | No: upgrade to the newest version |
| `0.0.0-reserved.*` | No: name placeholders with no code |

Once accepted, ADR-0020 (proposed) adds security fixes for the previous 0.x line for 6 months, and after 1.0 Laravel's policy: bug fixes for 18 months and security fixes for 24 months per major version ([v2 blueprint §8](docs/18-v2-blueprint.md#8-releases-and-versioning-proposed-adr-0020-like-laravel)). This table will be updated then.
