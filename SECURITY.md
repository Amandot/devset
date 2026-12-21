# Reporting a security concern

Please email [amanmprajapati@gmail.com](mailto:amanmprajapati@gmail.com?subject=DevSet%20security%20report) with the subject “DevSet security report”. Do not post sensitive details in public issues, discussions or pull requests.

Include the affected DevSet version or commit, platform, expected behavior, observed impact and a minimal reproduction using synthetic data. Remove tokens, usernames, private paths, environment values and registry credentials. Do not test on systems you do not control.

The maintainer will triage reports privately, coordinate a fix and agree on disclosure and credit with the reporter where possible. The latest stable npm version is the primary target for fixes. Older versions are considered case by case. No response deadline is guaranteed.

## Using DevSet responsibly

Review project files before approving setup. Package managers, wrappers, containers and service commands can execute repository code. Preview from a trusted checkout with `devset setup --dry-run`. The initial download by npx is separate. See [operating precautions](docs/security.md) for details.

For accidental credential exposure, revoke or rotate the credential through the provider before sharing a redacted report.
