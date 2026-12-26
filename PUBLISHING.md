# Preparing a release

Run these checks from the repository root with Node 24 or 26.

```sh
npm ci
npm run check
npm audit
npm pack --dry-run
```

Review the package version, changelog, repository URL and files listed by
`npm pack --dry-run`. Use `npm pack` to create a local tarball for testing in
another project. The package builds automatically during preparation.

The Test and lint workflow checks pushes to main and pull requests. To publish a
preview to pkg.pr.new, run the workflow manually on the intended branch with the
preview option enabled.

## Publishing to npm

The release scripts change the version, publish to npm, and push commits and
tags to the configured Git remote. Run them only after reviewing the intended
release. The version hook requires npm authentication and opens the changelog in
Vim.

- `npm run alpha` creates a prerelease and publishes with the `alpha` tag.
- `npm run release` increments the patch version and publishes with the default
  npm tag.

The version precheck regenerates component types using your configured Convex
development project. Verify the selected project with `npx convex deployments`
before running it.
