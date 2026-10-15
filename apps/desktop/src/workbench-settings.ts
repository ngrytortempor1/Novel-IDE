const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** Legacy or manually edited settings must not strand the welcome screen. */
export function normalizeWorkbenchSettings(raw: unknown): Record<string, any> {
  const settings: Record<string, any> = object(raw) ? { ...raw } : {};
  for (const key of [
    "sidebar",
    "bottom",
    "aiVisible",
    "wrap",
    "lineNumbers",
    "markdownTools",
    "split",
    "focusMode",
    "deskFocus",
  ])
    if (typeof settings[key] !== "boolean") delete settings[key];
  if (!["dark", "light"].includes(settings.theme)) delete settings.theme;
  if (
    ![
      "explorer",
      "search",
      "snippets",
      "export",
      "plugins",
      "settings",
      "research",
    ].includes(settings.panel)
  )
    delete settings.panel;
  if (
    typeof settings.fontSize === "number" &&
    Number.isFinite(settings.fontSize)
  )
    settings.fontSize = Math.max(
      10,
      Math.min(40, Math.round(settings.fontSize)),
    );
  else delete settings.fontSize;
  for (const key of ["active_project", "active", "secondary", "reference"])
    if (typeof settings[key] !== "string") delete settings[key];
  if (object(settings.keybindings)) {
    settings.keybindings = Object.fromEntries(
      Object.entries(settings.keybindings).filter(
        ([name, key]) =>
          [
            "save",
            "palette",
            "quick",
            "search",
            "sidebar",
            "bottom",
            "split",
            "export",
            "ai",
            "snippet",
            "focus",
            "help",
          ].includes(name) &&
          typeof key === "string" &&
          key.length > 0 &&
          key.length <= 64,
      ),
    );
  } else delete settings.keybindings;
  if (!object(settings.plugin_settings)) delete settings.plugin_settings;
  if (Array.isArray(settings.tabs))
    settings.tabs = settings.tabs.filter(
      (entry: unknown) =>
        typeof entry === "string" ||
        (object(entry) &&
          typeof entry.id === "string" &&
          typeof entry.project_id === "string"),
    );
  else delete settings.tabs;
  return settings;
}
