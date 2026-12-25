import { expect, test } from "bun:test";
import { okAsync } from "neverthrow";
import { createMemoryStorage } from "~/storage/memory";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";
import { createAppRouter } from "./router";
import { tabOfPath } from "./tab-routes";
import { pinWorldUrl } from "./world-startup";

for (const [route, search, tab] of [
  ["/world?at=actor%3Amara", { at: "actor:mara" }, "sheet:world/actor:mara"],
  [
    "/talk?about=scene%3Aarrival",
    { about: "scene:arrival" },
    // An address from before the co-author's sidebar, which is no tab.
    null,
  ],
  ["/settings?section=file", { section: "file" }, null],
  ["/doc/arrival", {}, "arrival"],
  [
    "/folder?id=west%2F%CE%B1%20%25%23%3F%2B",
    { id: "west/α %#?+" },
    "sheet:folder/west/α %#?+",
  ],
  ["/folder?id=lost%3Amaps", { id: "lost:maps" }, "sheet:folder/lost:maps"],
] as const) {
  test(`world selection stays outside the tab route on load and Back: ${route}`, async () => {
    const previous = window.location.href;
    const url = new URL(`https://demiurge.test/write/#${route}`);
    const pinned = pinWorldUrl(url, "default");
    window.location.href = pinned;
    const storage = createMemoryStorage();
    const workspace = createWorkspace({
      worldId: "default",
      connection: createStorageConnection(storage, () => okAsync(storage)),
      tabStore: { getItem: () => null, setItem: () => {} },
      readOnly: false,
    });
    const nativeReplace = window.history.replaceState.bind(window.history);
    const router = createAppRouter(workspace);
    try {
      const initial = window.history.state;
      const checkRoute = async () => {
        await router.load();
        const location = router.state.location;
        expect(location.search).toEqual(search);
        expect(tabOfPath(location.pathname, location.search)).toBe(tab);
      };
      await checkRoute();
      router.history.push("/overview");
      router.history.flush();
      expect(window.location.href).toBe(
        "https://demiurge.test/write/?world=default#/overview",
      );

      // Simulate the browser restoring the previous entry before popstate.
      nativeReplace(initial, "", pinned);
      window.dispatchEvent(new PopStateEvent("popstate", { state: initial }));
      await checkRoute();
    } finally {
      router.history.destroy();
      workspace.connection.close();
      window.location.href = previous;
    }
  });
}
