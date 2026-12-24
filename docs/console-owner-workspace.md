# Console data mode `tenant0`: the owner's own workspace

`tenant0` is a data mode that serves the operator's own storage account (workspace 0) until
`live` can serve it. Then `tenant0` is deleted; the pages do not change.

## 1. Shape

- `live` requires the `ACCOUNT` and `API` service bindings and an `ASSERTION_KEY`. Both
  bindings name the Kofra API Worker's `Console` entry point, and the key is the same as that
  Worker's `ASSERTION_KEY`.
- Files go through `locals.files`, a `FileStore` interface. `StoredFiles` holds the rules both
  real modes share (upload links, parts, confirmed deletes). `Tenant0Files` adds what needs the
  owner's own key: connecting a bucket and stopping unfinished uploads.
  - `startUpload`: the storage service sends no CORS headers for the console, so a browser cannot
    PUT to it directly. The console hands out a URL on itself. The service never clears an
    unfinished multipart upload by itself, so the page aborts it when an upload is refused or the
    page is left. Parts of an upload that lost its connection are kept for Retry. While a file is
    left to retry, the page does not refresh its data: a refresh that fails would replace the page,
    and the files to retry with it. Before a refresh the page asks whether it still loads; files
    added meanwhile are uploaded at once.
  - Leaving the page without a connection cannot abort an upload, so its parts stay in storage.
    `tenant0` can stop such an upload from the bucket's delete page once it is 13 hours old and the
    bucket holds no files. `live` can neither list nor stop one.
- `live` uses `LiveFiles`. The API signs one storage link per request (`objects.presign` and
  `objects.presign_write`) after it has checked the workspace, bucket and role. The console uses
  the link at once and never sends it to the browser.
  - Links are fetched by a Dynamic Worker of their own (`outboundSource`), so they stay out of the
    console's traces, and the Worker that holds the service bindings has no way out to the network.
  - The key that seals upload links is derived per workspace.
  - Files are never replaced: uploads and copies are sent with `If-None-Match: *`.
  - Storage has no server-side copy for these links. A copy, move or rename streams through the
    console and counts as one download and one upload. A move deletes the original only after the
    copy is stored and the original's ETag is unchanged.
  - A move has a confirmation page (`/buckets/[bucket]/move`). It names the stored headers that a
    copy cannot carry. Its sealed token covers the file, its ETag, those headers and the new place;
    `startCopy` starts no move without it.
  - Every delete, also the one that ends a move, names the ETag of each file, and storage deletes
    only a file that still has it. This needs a storage release that takes an `ETag` per key in
    DeleteObjects; an older one answers `501` and nothing is deleted. The console never deletes
    without an ETag. Where storage does not say what it did, the page says so and asks for a reload.
  - The API's list has no ETags, so the confirmation reads each file (two calls each). That keeps
    a delete to 10 files here; ETags in the list would lift it.
  - An ETag follows the content. A file whose content changed is kept. One stored again with the
    same bytes can have the same ETag: it is then deleted, by a delete or at the end of a move, and
    its new headers are lost. The pages say so.
  - The console keeps no result of a finished move. If the answer to a small move is lost and the
    same bytes are stored at the old name before the retry, the retry deletes them. The copy at the
    new name stays.
  - A move does not hold its new copy. If another writer deletes the copy just before the console
    deletes the original, both are gone and the page says "File moved".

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
