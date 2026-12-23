/**
 * Merging one list two devices changed apart: paragraph order, scene order,
 * beats, alternatives.
 */

/** The items of `next` that moved among those it shares with `old`. */
function movedItems(old: readonly string[], next: readonly string[]) {
  const place = new Map(old.map((id, index) => [id, index]));
  const shared = next.filter((id) => place.has(id));
  // The longest run still in its old order stayed; the rest moved.
  const ends: number[] = [];
  const previous: number[] = [];
  const at = (index: number) => place.get(shared[index] as string) as number;
  for (let i = 0; i < shared.length; i++) {
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (at(ends[middle] as number) < at(i)) low = middle + 1;
      else high = middle;
    }
    previous[i] = low > 0 ? (ends[low - 1] as number) : -1;
    ends[low] = i;
  }
  const moved = new Set(shared);
  for (let i = ends.at(-1) ?? -1; i !== -1; i = previous[i] as number)
    moved.delete(shared[i] as string);
  return moved;
}

/**
 * The server's list with what this device did to it applied again. `members`
 * is what the result holds, each item once; the caller has settled which of
 * the items either side added, removed or took elsewhere those are. An item
 * both sides moved goes where this device put it.
 *
 * `members` must all be in `server` or `local`.
 */
export function mergeList(
  agreed: readonly string[],
  server: readonly string[],
  local: readonly string[],
  members: ReadonlySet<string>,
): string[] {
  const inAgreed = new Set(agreed);
  const inServer = new Set(server);
  const mine = [...new Set(local)];
  const inLocal = new Set(mine);
  const moved = movedItems(agreed, mine);
  // Both added these. They stay where the server has them unless the two
  // disagree on the order.
  const movedSince = movedItems(server, mine);
  const placed = new Set(
    mine.filter(
      (id) =>
        members.has(id) &&
        (moved.has(id) ||
          !inServer.has(id) ||
          (!inAgreed.has(id) && movedSince.has(id))),
    ),
  );
  const result = [...new Set(server)].filter(
    (id) => members.has(id) && !placed.has(id),
  );
  const inResult = new Set(result);
  const isTheirs = (id: string | undefined) =>
    id !== undefined && !inAgreed.has(id) && !inLocal.has(id);
  let before: string | null = null;
  for (const id of mine) {
    if (placed.has(id)) {
      let at = before === null ? 0 : result.indexOf(before) + 1;
      // What both added in one place: the server's first, then this device's.
      while (isTheirs(result[at])) at += 1;
      result.splice(at, 0, id);
      inResult.add(id);
    }
    if (inResult.has(id)) before = id;
  }
  return result;
}

/**
 * The items a merged list holds when nothing else decides: every addition and
 * every removal applies. `stays` can keep an item one side removed.
 */
export function mergedMembers(
  agreed: readonly string[],
  server: readonly string[],
  local: readonly string[],
  stays: (id: string, removedBy: "server" | "local") => boolean = () => false,
): Set<string> {
  const inAgreed = new Set(agreed);
  const inServer = new Set(server);
  const inLocal = new Set(local);
  return new Set(
    [...server, ...local].filter((id) => {
      if (inServer.has(id) && inLocal.has(id)) return true;
      return (
        !inAgreed.has(id) || stays(id, inServer.has(id) ? "local" : "server")
      );
    }),
  );
}
