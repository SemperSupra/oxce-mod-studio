# Local project files

The workshop opens Local project files with the current project ID. The page
can load the local working copy, import a folder, individual files, a verified
project package or ZIP, and apply files to the working copy after confirmation.
UTF-8 text up to 1 MiB can be edited. Other bytes are preserved. Download a ZIP
or project package to retain changes outside the browser. Applying files does
not delete other working-copy files.

The utility runs locally in the browser. It does not upload, execute, publish
or change the original installation. Browser memory is not durable storage.
Review and rebuild in Studio before playing changes. A working-copy link
requires the project ID and the same browser origin and storage.

Folder selection and raw-deflate ZIP support vary by browser. The offline Go
packer in `tools/local-project-packer` produces a ZIP with a SHA-256 manifest.
The browser verifies that manifest when opening the package. Generic ZIPs are
also supported. See the packer's README for local packing and extraction.

Browser packages are limited to 2,000 ZIP entries and 32 MiB of expanded file
data including any manifest. ZIP64, encryption, multi-volume archives and
special entries are unsupported. Browser ZIP downloads use stored entries.

Run `node --test rdte/runtime-host/test/portable-files.test.mjs` for the
synthetic archive checks. The browser workflow exercises desktop engines and
emulated touch viewports. Native mobile qualification remains separate.
