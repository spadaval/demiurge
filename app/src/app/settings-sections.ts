/** Role links open that row in Models, including links from the editor and Talk. */
export const SETTINGS_SECTIONS = [
  { id: "models", label: "Models" },
  /** Who is signed in, every world and where it lives, and the files. */
  { id: "worlds", label: "Worlds" },
] as const;

export const ROLE_SECTIONS = {
  writing: "prose",
  defaults: "agent",
  ideas: "ideas",
} as const;
/** What Worlds was made from. Saved links and sign-ins still name them. */
const OLD_SECTIONS = ["file", "sync", "account"] as const;
/** What `/settings?section=` can name. */
export type SettingsSection =
  | (typeof SETTINGS_SECTIONS)[number]["id"]
  | keyof typeof ROLE_SECTIONS
  | (typeof OLD_SECTIONS)[number];

export const isSettingsSection = (value: unknown): value is SettingsSection =>
  SETTINGS_SECTIONS.some((section) => section.id === value) ||
  OLD_SECTIONS.some((section) => section === value) ||
  (typeof value === "string" && Object.hasOwn(ROLE_SECTIONS, value));

/** The section of the index that shows what the address names. */
export const shownSection = (section: SettingsSection) =>
  section === "worlds" || OLD_SECTIONS.some((old) => old === section)
    ? "worlds"
    : "models";
