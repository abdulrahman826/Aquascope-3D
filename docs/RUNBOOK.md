# Runbook

## Regenerate the primary package (needs the local Core checkout and its virtualenv; Core is not modified)

```
py -3.12 -I tools/extract-interim/extract.py export --inputs private/primary-leak.inputs.json --core-repo C:/Users/rehan/aquascope --core-python C:/Users/rehan/aquascope/backend/.venv/Scripts/python.exe --out packages/primary-leak --replace
py -3.12 -I tools/extract-interim/extract.py verify --package packages/primary-leak --registry registry/ROOTS.txt
```

`private/primary-leak.inputs.json` (git-ignored) holds the true spec and the nonce. Without it the same package cannot be
regenerated; a new `init` produces a new nonce, therefore new roots that must be re-registered in `registry/ROOTS.txt`.
`packages/*/reveal/` is git-ignored: real reveal files are never committed.

## Tests

```
npm run lint; npm run typecheck; npm test; npm run build; npm run test:e2e
py -3.12 -I tools/extract-interim/test_extract.py
npm run corpus   # regenerates the Python corpus, then checks the TypeScript implementation against it
```
