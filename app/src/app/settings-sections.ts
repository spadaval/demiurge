/** Role links open that row in Models, including links from the editor and Talk. */
export const SETTINGS_SECTIONS = [
  { id: "models", label: "Models" },
  { id: "file", label: "World File" },
] as const;

export const ROLE_SECTIONS = {
  writing: "prose",
  defaults: "agent",
  ideas: "ideas",
} as const;
export type SettingsSection =
  | (typeof SETTINGS_SECTIONS)[number]["id"]
  | keyof typeof ROLE_SECTIONS;

export const isSettingsSection = (value: unknown): value is SettingsSection =>
  SETTINGS_SECTIONS.some((section) => section.id === value) ||
  (typeof value === "string" && Object.hasOwn(ROLE_SECTIONS, value));
