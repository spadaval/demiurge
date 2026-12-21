import { afterEach, expect, test } from "bun:test";
import assert from "node:assert/strict";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { seedCounts } from "~/manuscript/fixtures/counts";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { downloadMarkdown, ManuscriptDownload } from "./manuscript-download";
import { createAppServices } from "./services";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
const keyValue = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
};
function gate() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const failure = {
  kind: "failure",
  operation: "load",
  message: "Unavailable",
  cause: null,
} as const;
async function render(reader = false) {
  const base = createMemoryStorage();
  await seedCounts(base);
  let writes = 0,
    failRead = false,
    held = false;
  const started = gate(),
    release = gate();
  const storage: StorageAdapter = {
    ...base,
    documents: {
      ...base.documents,
      save: (record) => {
        writes++;
        return base.documents.save(record);
      },
    },
    batch: (batch) => {
      writes++;
      return base.batch(batch);
    },
    readWriting: () => {
      if (failRead) return errAsync(failure);
      if (!held) return base.readWriting();
      held = false;
      return ResultAsync.fromSafePromise(
        (async () => {
          const result = await base.readWriting();
          started.resolve();
          await release.promise;
          return result;
        })(),
      ).andThen((r) => r);
    },
  };
  const connected = { ...storage, close() {} };
  const workspace = createWorkspace({
    worldId: "download",
    connection: createStorageConnection(connected, () => okAsync(connected)),
    tabStore: keyValue(),
    readOnly: reader,
    schedule: () => () => {},
  });
  const services = await createAppServices({
    workspace,
    keyValue: keyValue(),
    layerSource: createLayerSource(),
    environment: {
      role: reader ? "reader" : "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: "Salt / Light",
    },
    fetch: async () => {
      throw Error("No external calls permitted");
    },
  });
  const view = document.createElement("div");
  document.body.append(view);
  const root = createRoot(view);
  let mounted = true;
  const unmount = () => {
    if (mounted) {
      act(() => root.unmount());
      mounted = false;
    }
  };
  const urls: Blob[] = [],
    revoked: string[] = [],
    clicks: { name: string; href: string }[] = [];
  const originalCreate = URL.createObjectURL,
    originalRevoke = URL.revokeObjectURL,
    originalClick = HTMLAnchorElement.prototype.click;
  const releases = new Map<string, ReturnType<typeof gate>>();
  const released = () =>
    Promise.all([...releases.values()].map((event) => event.promise));
  URL.createObjectURL = (blob) => {
    assert(blob instanceof Blob);
    urls.push(blob);
    const url = `blob:download-${urls.length}`;
    releases.set(url, gate());
    return url;
  };
  URL.revokeObjectURL = (url) => {
    revoked.push(url);
    releases.get(url)?.resolve();
  };
  HTMLAnchorElement.prototype.click = function () {
    clicks.push({ name: this.download, href: this.href });
  };
  cleanups.push(async () => {
    release.resolve();
    unmount();
    services.writing.dispose();
    for (const id of workspace.loaded.get()) workspace.session(id)?.dispose();
    view.remove();
    // Wait for the actual browser resource release before restoring globals.
    await released();
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    HTMLAnchorElement.prototype.click = originalClick;
  });
  await act(async () =>
    root.render(
      <AppProviders services={services}>
        <ManuscriptDownload />
      </AppProviders>,
    ),
  );
  const button = view.querySelector("button");
  assert(button);
  const click = async () =>
    act(async () => {
      button.click();
    });
  return {
    view,
    button,
    click,
    services,
    workspace,
    urls,
    clicks,
    revoked,
    released,
    unmount,
    started,
    release,
    writes: () => writes,
    hold: () => {
      held = true;
    },
    fail: (value: boolean) => {
      failRead = value;
    },
  };
}
async function settle() {
  await act(async () => {
    for (let i = 0; i < 30; i++) await Promise.resolve();
  });
}

for (const reader of [false, true]) {
  test(`${reader ? "reader" : "writer"}: accessible download, preparation feedback, repeated activation, filename and cleanup`, async () => {
    const f = await render(reader);
    f.button.focus();
    expect(f.button.type).toBe("button");
    expect(f.button.textContent).toContain("Download manuscript");
    expect(f.view.textContent).toContain("Markdown manuscript cannot restore");
    expect(f.view.textContent).toContain("JSON backup");
    const before = f.writes();
    f.hold();
    await f.click();
    await f.started.promise;
    expect(f.button.getAttribute("aria-disabled")).toBe("true");
    expect(f.view.textContent).toContain(
      reader ? "Preparing saved" : "Saving and checking",
    );
    await f.click();
    expect(f.clicks).toHaveLength(0);
    expect(document.activeElement).toBe(f.button);
    await act(async () => f.release.resolve());
    await settle();
    expect(f.clicks).toEqual([
      { name: "Salt - Light.md", href: "blob:download-1" },
    ]);
    expect(f.urls[0]?.type).toBe("text/markdown;charset=utf-8");
    expect(await f.urls[0]?.text()).toContain("# The Salt Light");
    expect(await f.urls[0]?.text()).not.toContain("PRIVATE");
    expect(f.view.textContent).toContain(
      "Handed Salt - Light.md to your browser",
    );
    expect(f.view.textContent).toContain("Skipped 1 planned");
    expect(document.activeElement).toBe(f.button);
    expect(document.querySelector("a[download]")).toBeNull();
    await f.released();
    expect(f.revoked).toEqual(["blob:download-1"]);
    expect(f.writes()).toBe(before);
    await act(async () => f.services.home.name.set("New name"));
    await f.click();
    await settle();
    expect(f.clicks[1]?.name).toBe("New name.md");
  });
}

test("failed read explains retry and a fresh explicit attempt downloads", async () => {
  const f = await render();
  f.fail(true);
  await f.click();
  await settle();
  expect(f.clicks).toHaveLength(0);
  expect(f.view.querySelector('[role="alert"]')?.textContent).toContain(
    "Refresh, then download again",
  );
  expect(f.button.getAttribute("aria-disabled")).toBe("false");
  f.fail(false);
  await f.click();
  await settle();
  expect(f.clicks).toHaveLength(1);
});

test("leaving World home cancels a held attempt with no late browser handoff", async () => {
  const f = await render();
  f.hold();
  await f.click();
  await f.started.promise;
  f.unmount();
  f.release.resolve();
  await settle();
  expect(f.urls).toHaveLength(0);
  expect(f.clicks).toHaveLength(0);
});

test("browser handoff failure removes the anchor and revokes the URL", async () => {
  const f = await render();
  HTMLAnchorElement.prototype.click = () => {
    throw Error("Browser refused");
  };
  expect(downloadMarkdown("test.md", "# Test\n").isErr()).toBe(true);
  expect(document.querySelector("a[download]")).toBeNull();
  await f.released();
  expect(f.revoked).toEqual(["blob:download-1"]);
  await f.click();
  await settle();
  expect(f.view.querySelector('[role="alert"]')?.textContent).toContain(
    "browser could not start",
  );
});
