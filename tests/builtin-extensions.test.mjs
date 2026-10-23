import { test } from "node:test";
import assert from "node:assert/strict";
import {
  builtinEntries,
  commandOwner,
  commandEnabled,
  panelEnabled,
  featureDefaults,
} from "../dist/builtin-extensions.mjs";
import { normalizeWorkbenchSettings } from "../dist/workbench-settings.mjs";

test("同梱拡張のIDとコマンドの所有者は一意で、各拡張を独立して切り替える", () => {
  assert.equal(
    new Set(builtinEntries.map(([, e]) => e.id)).size,
    builtinEntries.length,
  );
  const commands = builtinEntries.flatMap(([, e]) => e.commands);
  assert.equal(new Set(commands).size, commands.length);
  for (const [owner, extension] of builtinEntries) {
    const features = { ...featureDefaults, [owner]: false };
    for (const command of commands) {
      assert.equal(
        commandEnabled(command, features),
        !extension.commands.includes(command),
        `${owner}/${command}`,
      );
    }
    for (const panel of extension.panels)
      assert.equal(panelEnabled(panel, features), false);
    for (const core of ["save", "recover", "search", "help"])
      assert.equal(commandEnabled(core, features), true);
    assert.equal(panelEnabled("settings", features), true);
    assert.equal(panelEnabled("plugins", features), true);
  }
  assert.equal(commandOwner("aiAction:短くする"), "ai");
  assert.equal(commandOwner("story:matrix"), "planning");
  assert.equal(commandOwner("story:variants"), "writing");
  assert.equal(commandOwner("toString"), undefined);
});

test("従来の機能設定を引き継ぎ、無効な拡張のパネルを復元しない", () => {
  for (const [key, extension] of builtinEntries) {
    for (const panel of extension.panels) {
      const settings = normalizeWorkbenchSettings({
        features: { [key]: false },
        panel,
        plugin_settings: { own: 42 },
      });
      assert.equal(settings.panel, "settings");
      assert.equal(settings.features[key], false);
      assert.deepEqual(settings.plugin_settings, { own: 42 });
    }
  }
});
