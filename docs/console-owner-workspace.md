# Console data mode `tenant0`: the owner's own workspace

`tenant0` is a data mode that serves the operator's own storage account (workspace 0) until
`live` can serve it. Then `tenant0` is deleted; the pages do not change.

## 1. Shape

- `live` requires the `ACCOUNT` and `API` service bindings and an `ASSERTION_KEY`. Both
  bindings name the Kofra API Worker's `Console` entry point, and the key is the same as that
  Worker's `ASSERTION_KEY`.
- Everything the contract does not cover yet (object listing, uploads, object deletes,
  connecting a bucket) goes through `locals.files`, a `FileStore` interface. The future API
  will need the same operations; the interface is the list of what it must offer.
  - `startUpload`: the storage service sends no CORS headers, so a browser cannot PUT to it
    directly. The console hands out a URL on itself. The service never clears an unfinished
    multipart upload by itself, so the page aborts it when a part fails or the page is left.

## 2. Authentication (fail closed)

- The private deploy script refuses to deploy `DEV_AUTH` or `STORAGE_ORIGIN`.
- Static build files (public code, no data) are served by the platform without the hook;
  Access still guards them at the edge.

## 3. Secrets

| Name                               | Kind   | Use                                            |
| ---------------------------------- | ------ | ---------------------------------------------- |
| `ACCESS_AUD`, `ALLOWED_EMAILS`     | secret | Access application tag; comma-separated emails |
| `STORAGE_KEY_ID`, `STORAGE_SECRET` | secret | the console's own S3 key                       |
| `STORAGE_ADMIN_TOKEN`              | secret | admin bearer token (full admin)                |

Secrets are set with `wrangler secret put` reading stdin. None of them reaches a page, a
log line or an error message; the browser only ever talks to the console.
