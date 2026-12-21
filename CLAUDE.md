# Spokify

## Releasing X.Y.Z

1. Bump the version in `static/manifest.json` and `package.json`, and add a `## X.Y.Z` entry to `CHANGELOG.md`.
2. Run `npm test` and `npm run e2e` (after `npm run build`); release only when both pass.
3. Commit as `X.Y.Z: <summary>`, create an annotated tag `vX.Y.Z`, and push both.
4. `npm run package` (store and source zips in `release/`; it wipes `release/` first), then `npm run build` and zip `dist/` as `release/spokify-X.Y.Z.zip` (this one keeps the manifest `key`, so updates keep downloaded voices).
5. Create the GitHub release with all three zips attached: `release/spokify-X.Y.Z.zip`, `release/spokify-X.Y.Z-store.zip` and `release/spokify-X.Y.Z-source.zip` (every release since 0.14 carries all three):
   - **Tag `vX.Y.Z`, title `Spokify X.Y.Z`.** Always pass the title (`gh release create vX.Y.Z --title "Spokify X.Y.Z" …`); without it GitHub uses the bare version.
   - Notes: the changelog entry, a `Tested:` line, and the install/update instructions.
   - Check that `gh release list -L 3` shows the title matching the earlier releases.
