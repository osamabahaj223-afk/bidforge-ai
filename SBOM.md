# SBOM Generation & Vulnerability Management Procedure

## 1. Generating a CycloneDX / SPDX Software Bill of Materials
Run the following prior to every release candidate:

```bash
# Audit npm dependencies for known CVEs
npm audit --audit-level=high

# Generate CycloneDX SBOM JSON using npx (no global install required)
npx @cyclonedx/cyclonedx-npm --output-file sbom.cdx.json
```

## 2. Release Artifact Verification
- Attach `sbom.cdx.json` to the signed container/release artifact in CI.
- Resolve or formally document waivers for any Critical or High vulnerabilities before production deployment.
