import {
  COLLECTION_NAMES,
  type CollectionName,
  type CollectionRecords,
  type JsonValue,
  type WorldRecords,
} from "~/storage/types";
import { recordKey } from "./git";

type RecordValue = CollectionRecords[CollectionName];
function plain(node: JsonValue): string {
  if (!node || typeof node !== "object") return "";
  if (Array.isArray(node)) return node.map(plain).join("\n");
  if (typeof node.text === "string") return node.text;
  return Array.isArray(node.children) ? node.children.map(plain).join("") : "";
}
export function preview(value?: RecordValue) {
  if (!value) return "";
  if ("title" in value && "content" in value) return plain(value.content);
  return JSON.stringify("data" in value ? value.data : value, null, 2);
}
export interface Difference {
  collection: CollectionName;
  key: string;
  title: string;
  before: RecordValue | undefined;
  after: RecordValue | undefined;
}
export function compare(left: WorldRecords, right: WorldRecords) {
  const differences: Difference[] = [];
  const labels = new Map<string, string>();
  for (const { id, data } of [...left.storyRecords, ...right.storyRecords]) {
    if (!data || typeof data !== "object") continue;
    const title =
      "title" in data ? data.title : "name" in data ? data.name : undefined;
    if (typeof title !== "string") continue;
    labels.set(`storyRecords/${id}`, title);
    if ("documentId" in data && typeof data.documentId === "string")
      labels.set(`documents/${data.documentId}`, title);
  }
  // A story tree goes by its title, a node by what the writer asked for, and a
  // label by what it says.
  for (const { id, data } of [...left.treeRecords, ...right.treeRecords]) {
    if (!data || typeof data !== "object" || Array.isArray(data)) continue;
    const { title, label: named, direction, text } = data;
    const label = [title, named, direction, text].find(
      (value) => typeof value === "string" && value.trim() !== "",
    );
    if (typeof label === "string")
      labels.set(`treeRecords/${id}`, label.trim().slice(0, 80));
  }
  for (const collection of COLLECTION_NAMES) {
    const index = (side: WorldRecords) =>
      new Map<string, RecordValue>(
        side[collection].map((r) => [recordKey(r), r] as const),
      );
    const a = index(left),
      b = index(right);
    for (const key of new Set([...a.keys(), ...b.keys()])) {
      const before = a.get(key),
        after = b.get(key);
      if (JSON.stringify(before) === JSON.stringify(after)) continue;
      const item = after ?? before;
      if (!item) continue;
      const data = "data" in item ? item.data : null;
      const title =
        "title" in item
          ? item.title
          : data &&
              typeof data === "object" &&
              "name" in data &&
              typeof data.name === "string"
            ? data.name
            : key;
      differences.push({
        collection,
        key,
        title: labels.get(`${collection}/${key}`) ?? title,
        before,
        after,
      });
    }
  }
  return differences;
}
