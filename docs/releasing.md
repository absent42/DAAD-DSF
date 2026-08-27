# Releasing

Beta builds go out as GitHub prereleases. Nothing is published to the VS Code
marketplace yet; the manifest is ready for it, but the publish step is not
wired up and needs a personal access token first.

## Cutting a beta

Releases are made on the GitHub website, not with local tags.

1. Update `CHANGELOG.md`. The workflow copies the section whose heading is
   `## <version>` into the release notes, so the heading has to match
   `version` in `package.json` exactly.
2. Commit and push to `main`. The workflow that runs is the one in the
   commit the tag points at, so the tag has to be created after this push or
   it will run an older pipeline.
3. On the repository's Releases page, draft a new release. Create the tag
   there, in the form: `v0.1.0-beta.1`, targeting `main`. Leave the notes
   empty to get the generated ones, or write your own and they are kept.

Creating the release makes the tag at the same time, and the tag push
triggers the `Release` workflow. It lints, typechecks, tests, builds,
verifies the package contents, and attaches the `.vsix` to the release you
just made. If you left the notes blank it fills them in from the CHANGELOG
and adds install instructions for testers. It does not touch the pre-release
checkbox or notes you wrote yourself: those are your call, made in that form.

Beta counters live on the tag alone. `vsce` refuses a prerelease suffix in
the manifest, so `package.json` stays at `0.1.0` across `v0.1.0-beta.1`,
`-beta.2` and so on, and only the base version has to match the tag. The
`.vsix` is renamed after the tag, because otherwise every beta of one version
would be called `daad-dsf-0.1.0.vsix` and testers could not tell them apart.

Consider leaving the pre-release checkbox clear. GitHub treats the latest
release as the most recent non-prerelease one, so while every build is a beta
that checkbox leaves the repository with no latest release and hides the
download testers are being sent for. The tag name, the release title and
`"preview": true` in the manifest already say the build is a beta.

## Trying the pipeline without spending a tag

Run the `Release` workflow by hand from the Actions tab. It does everything
except publish, and leaves the `.vsix` as a build artifact. That holds even
if you pick a tag as the ref: only a tag push publishes, so a manual run
cannot create a release by accident.

Re-running a failed release job is safe. If the tag already has a release,
the job replaces the attached `.vsix` and rewrites the notes rather than
failing, so a run that died partway can simply be run again.

## Checking a package locally

```
npm run build
npm run check:package
```

This builds the real `.vsix` and reads the archive: no SVG assets, no source
maps, no working directories or sources, and every file the manifest
contributes actually present. The `.vscodeignore` assertions in the test suite
are text over a text file and cannot see what ships, which is how a package
once carried 4552 files past a green suite.

Marketplace metadata rules that can be checked without packaging - the SVG
restrictions, icon dimensions, category names, version format, engine match -
live in `test/marketplace.test.ts` and run with `npm test`.

`.vscodeignore` has one trap worth knowing: `vsce` applies every `!` negation
after the ignore patterns, whatever their order in the file. A `!dist/**` line
therefore re-includes everything the bundler emits, source maps included, and
no later rule can take them back out.

## Before the first marketplace publish

- Create the `Absent42` publisher in the Visual Studio Marketplace and
  generate an Azure DevOps personal access token with Marketplace: Manage.
- Store it as the `VSCE_PAT` repository secret and add a `vsce publish` step
  to `release.yml`, gated on an unsuffixed tag.
- Drop `"preview": true` from `package.json` when the extension reaches 1.0.0.
  `test/marketplace.test.ts` requires the flag below 1.0.0 and forbids it at
  or above, so the suite will remind you.
