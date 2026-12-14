# Dependencies, SBOM and vulnerability handling

## Check for known vulnerabilities

```bash
docker compose run --rm --no-deps tools npm audit --omit=dev --audit-level=high
```

CI runs the same check on every push and pull request and fails on High or Critical findings in
production dependencies.

Two transitive packages are pinned to patched versions through `overrides` in `package.json` (`postcss`
inside `next`, `uuid` inside `exceljs`). Remove an override once the parent package ships the fix itself.

## Generate an SBOM

No SBOM is committed and CI does not produce one yet. To generate a CycloneDX file for a release:

```bash
docker compose run --rm --no-deps tools npx --yes @cyclonedx/cyclonedx-npm --omit dev --output-file sbom.cdx.json
```

`sbom.cdx.json` is git-ignored; attach it to the release.

## Third-party assets

- `assets/fonts/DejaVuSans*.ttf`: used for Arabic and mixed-script PDF text. Licence text is in
  `assets/fonts/DEJAVU-LICENSE.txt`.

## Not implemented

Image scanning, release signing and automated SBOM publication. Licence review of dependencies for
distribution: `[OWNER TO PROVIDE: licence policy]`.
