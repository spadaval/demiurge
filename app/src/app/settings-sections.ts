/** The Settings sheet's sections, in the order it shows them (`DESIGN.md`, Settings). */
export const SETTINGS_SECTIONS = [
  { id: "models", label: "Providers" },
  { id: "writing", label: "Writing" },
  { id: "defaults", label: "Agent & Talk" },
  { id: "ideas", label: "Brainstorm" },
  { id: "file", label: "World File" },
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]["id"];

export const isSettingsSection = (value: unknown): value is SettingsSection =>
  SETTINGS_SECTIONS.some((section) => section.id === value);
