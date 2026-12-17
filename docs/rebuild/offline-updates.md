# Offline updates

A new release can take over while a writer is editing. New tabs and refreshes get the latest installed release. An open page keeps running its original code and can still load features such as History offline.

## Install a complete release

After Vite builds the site, `app/scripts/offline.ts` hashes the worker source and the names and contents of the shell files. It puts the same digest in the page's `demiurge-build` meta tag and in `sw.js`. The hash excludes the stamp itself so running the script twice gives the same result.

The worker downloads the listed files into `demiurge-shell-v2-<digest>` without credentials or redirects. It checks the page's stamp against its own digest in case the deployment changed during installation. A failed download or cache write leaves the working release active. Only after all writes succeed does it add the completion marker and call `skipWaiting()`.

## Keep older tabs working

On activation the worker claims open pages and announces the active digest. It serves the current shell for app navigations, including the demo and import query strings. For a missing file under `assets/`, it looks for that exact URL in older complete releases, including the original `demiurge-shell-<digest>` caches. API calls, cross-origin requests, non-GET requests and requests with authorization or Cloudflare Access credentials bypass the cache.

The worker asks open pages for their build stamps when it activates and when pages check in or leave. It keeps the current release and any release still in use. It defers cleanup if another worker is installing or waiting, or a new window appeared during the check. If an older or frozen page cannot answer, all complete releases stay available until a later check. This also works after the browser restarts the worker.

## Update one tab

The app checks on startup, on returning to the tab and when connectivity returns. A page compares its own stamp with the controlling worker's digest, so first installation needs no prompt. Pages from before this change lack the notice and can pick up the new code on refresh.

**Later** hides the notice for that release. **Reload this tab** checks for active generation, unfinished drafts and edits still saving, flushes workspace saves, then checks again before reloading the current URL. If anything blocks the reload, the notice explains what needs attention. Other tabs stay open.

Direct story edits can be waiting for a read or an earlier command before they write anything. The story and Talk services track these edits from submission until completion, even after the writer leaves the sheet. An update attempt during that time leaves the tab open. The writer can try again once the edit finishes.
