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
    page is left. Parts of an upload that lost its connection are kept for Retry. After uploads the
    page reads its file list alone (`/buckets/[bucket]/listing`), never all its data: a page load
    that fails would replace the page, and the files to retry with it. A list that cannot be read,
    or takes over 10 seconds, leaves the uploads as they are and offers to try again. Files added
    meanwhile are uploaded at once.
  - A small upload whose answer was lost is sent again and finds a file of that name. The page
    cannot tell whether the first try stored it, so it says "Not confirmed" and shows the new list.
  - An abort that fails is sent again for about 12 seconds, as long as the page stays open, also
    after going to another page of the console. The link that can abort is not kept in the browser.
    So closing the page without a connection leaves the parts of the upload in storage.
    `tenant0` can stop such an upload from the bucket's delete page once it is 13 hours old and the
    bucket holds no files. `live` can neither list nor stop one.
- `live` uses `LiveFiles`. The API signs one storage link per request (`objects.presign` and
  `objects.presign_write`) after it has checked the workspace, bucket and role. The console uses
  the link at once and never sends it to the browser.
  - Links are fetched by a Dynamic Worker of their own (`outboundSource`), so they stay out of the
    console's traces, and the Worker that holds the service bindings has no way out to the network.
  - The key that seals upload links is derived per workspace.
  - Files are never replaced: uploads and copies are sent with `If-None-Match: *`.
  - Storage answers the last step of a multipart upload, sent again, from its first result, whatever
    the name holds by then. So after a lost answer, also for the automatic retries, the console says
    "Uploaded" or "File copied" only once storage confirms that the file of that very upload is in
    its place. It asks with a delete held to that upload (`WhileCopied`), of a new random key at the
    version of all zeros. That is a valid version, so only a file with both that key and that version
    could be deleted. Storage would give that version only at time zero. Otherwise the page says
    "Not confirmed" and to keep the original. That is no proof that the file is gone: storage that
    was rebuilt forgets the upload, while the file can be there unchanged.
  - Storage has no server-side copy for these links. A copy, move or rename streams through the
    console and counts as one download and one upload.
  - A copy or move gets the content type of its original, letter for letter, and none if that has
    none.
  - A move has a confirmation page (`/buckets/[bucket]/move`). It names the stored headers that a
    copy cannot carry. Its sealed token covers the file, its version and the new place; `startCopy`
    starts no move without it.
- Every delete, in both modes and also the one that ends a move, names one stored version of each
  file (`Generation`, the id that storage sends with GET and HEAD). Storage checks it in the step
  that deletes. A file stored again has a new version, even with the same bytes, so it is kept. The
  console never deletes by ETag or by name alone.
  - A move always copies through a multipart upload, also for a small or empty file. Every part must
    come from the confirmed version. The delete then also names that upload (`WhileCopied`): storage
    deletes the original only while the file which that upload stored is at the new place.
  - Asking again is safe. The original already gone and the copy in place means "File moved".
    `DestinationChanged` means that this step deleted nothing, and no more than that. The copy may
    have been replaced or deleted, or storage was rebuilt and forgot the upload. An earlier try may
    have deleted the original. The page links both places and asks the reader to look.
  - Once an answer of the last step was lost, the original may be gone. No text may then say that it
    is still there, or that nothing was moved: the reader could delete the only copy. The same holds
    where storage does not say what it did. A file at the old name is then no proof: it can be another
    file. The page links both places, in new tabs, and asks to delete neither.
  - Going back to such a move finds its copy and refuses with `409`. No text about a taken name may
    advise to delete the stored file. The page links both files and asks for another name.
  - `WhileCopied` works only if the key that signs the delete can read the new place's bucket.
  - This needs a storage release with these fields. Older storage sends no version, so the pages
    refuse a delete or move with `501` before anything happens; it also refuses the fields. While
    old and new endpoints are mixed, a move can stop or end as not confirmed, but deletes nothing it
    should not. Uploads, downloads and copies work on both.
  - Links and confirmations made by a console from before this change are refused. Reload the page.
  - The API's list has no versions, so in `live` the confirmation reads each file (two calls each).
    That keeps a delete to 10 files there; versions in the list would lift it.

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
