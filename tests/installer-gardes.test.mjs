import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fusionner, installer } from "../scripts/installer-gardes.mjs";

const projet = {
  permissions: { deny: ["Bash(*--no-verify*)"], allow: ["Everything"] },
  hooks: {
    PreToolUse: [
      { matcher: "Bash", hooks: [{ type: "command", command: 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/g.mjs"' }] },
    ],
    SessionStart: [{ hooks: [{ type: "command", command: "x" }] }],
  },
};

test("fusionner reprend les refus et les gardes PreToolUse, jamais les autorisations", () => {
  const s = fusionner({ model: "m", permissions: { deny: ["A"] } }, projet, "/r/A d");
  assert.equal(s.model, "m");
  assert.deepEqual(s.permissions, { deny: ["A", "Bash(*--no-verify*)"] });
  assert.equal(
    s.hooks.PreToolUse[0].hooks[0].command,
    `export CLAUDE_PROJECT_DIR='/r/A d'; node "$CLAUDE_PROJECT_DIR/.claude/hooks/g.mjs"`,
  );
  assert.equal(s.hooks.SessionStart, undefined);
});

test("fusionner deux fois ne duplique rien", () => {
  const une = fusionner({}, projet, "/r");
  assert.deepEqual(fusionner(une, projet, "/r"), une);
});

test("installer écrit le fichier utilisateur et échoue sans réglages de projet", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "gardes-"));
  try {
    const cible = path.join(d, "home", "settings.json");
    assert.throws(() => installer([d], cible), /settings\.json/);
    assert.equal(fs.existsSync(cible), false);
    fs.mkdirSync(path.join(d, ".claude"));
    fs.writeFileSync(path.join(d, ".claude", "settings.json"), JSON.stringify(projet));
    installer([d], cible);
    assert.equal(JSON.parse(fs.readFileSync(cible, "utf8")).permissions.deny.length, 1);
    assert.throws(() => installer([], cible), /usage/);
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
});
