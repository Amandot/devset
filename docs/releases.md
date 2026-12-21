# Maintainer release checklist

Only a maintainer publishes. Ordinary contributions do not need a version bump or access to credentials.

1. Check the release branch, changelog and CI results. Use a patch for compatible fixes, minor for compatible features and major for breaking changes. A registry version cannot be reused.
2. Check `npm view devset version`. On a release branch run `npm version patch --no-git-tag-version` or use the appropriate increment. Review package.json and both root version entries in package-lock.json together.
3. Run `npm ci`, `npm run check`, `npm run test:browser` and `npm pack --dry-run --ignore-scripts`. Inspect the file list for private data, local build artifacts and unintentional API changes.
4. Merge the reviewed release changes. Tag the exact commit as vX.Y.Z and publish a GitHub release only when ready. The release workflow verifies the tag, runs CI, builds one distribution artifact, and uses separate jobs for the registries. Manual dispatch is a real publish action. Supply the exact version and select both, npm or github.
5. Configure npm trusted publishing for Amandot/devset and publish.yml. For GitHub Packages, confirm the repository can write the existing @amandot/devset package under its package settings and Manage Actions access. A workflow permission alone does not grant access to an existing unlinked package. Avoid posting tokens or changing account-wide permissions.
6. Confirm the version on both registries and smoke-test the published CLI in a disposable checkout. Credit contributors and link the relevant pull requests.

## Partial failure

If npm already has the version, check that its source and integrity correspond to the release. Never reuse a version for different code. The workflow allows selecting only the failed registry on manual retries. Rerun against the same verified commit. For a GitHub Packages 403, check package ownership, repository linkage and Actions access before retrying. If a published version is broken, communicate the impact and release a new fix.
