import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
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
  assert.match(s.hooks.PreToolUse[0].hooks[0].command, /^export CLAUDE_PROJECT_DIR='\/r\/A d'; \[ -f/);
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

test("script absent : sortie 0 avec message, même avec onFailure", () => {
  const s = fusionner({}, projet, "/nulle part");
  const r = spawnSync("bash", ["-c", s.hooks.PreToolUse[0].hooks[0].command], { encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.match(JSON.parse(r.stdout).systemMessage, /garde inactive.*g\.mjs/);
});

test("une commande modifiée remplace l'ancienne, les hooks non copiables échouent", () => {
  const une = fusionner({}, projet, "/r");
  const change = { hooks: { PreToolUse: [{ hooks: [{ type: "command", command: "true" }] }] } };
  assert.equal(fusionner(une, change, "/r").hooks.PreToolUse.length, 1);
  const http = { hooks: { PreToolUse: [{ hooks: [{ type: "http", url: "u" }] }] } };
  assert.throws(() => fusionner({}, http, "/r"), /non copiable/);
});

test("formes citées du chemin : script absent, sortie 0 avec message", () => {
  for (const commande of [
    'node "$CLAUDE_PROJECT_DIR"/.claude/hooks/g.mjs',
    'node "${CLAUDE_PROJECT_DIR}/mes gardes/g.mjs"',
  ]) {
    const p = { hooks: { PreToolUse: [{ hooks: [{ type: "command", command: commande }] }] } };
    const c = fusionner({}, p, "/nulle part").hooks.PreToolUse[0].hooks[0].command;
    const r = spawnSync("bash", ["-c", c], { encoding: "utf8" });
    assert.equal(r.status, 0, commande);
    assert.match(JSON.parse(r.stdout).systemMessage, /g\.mjs/, commande);
  }
});

test("un fichier de sortie absent ne désactive pas la garde", () => {
  const p = {
    hooks: { PreToolUse: [{ hooks: [{ type: "command", command: 'echo ok >> "$CLAUDE_PROJECT_DIR/j.log"' }] }] },
  };
  assert.doesNotMatch(fusionner({}, p, "/r").hooks.PreToolUse[0].hooks[0].command, /\[ -f/);
});

test("la commande marche sans aucun refus dans le projet ni chez l'utilisateur", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "gardes-"));
  try {
    fs.mkdirSync(path.join(d, ".claude"));
    fs.writeFileSync(path.join(d, ".claude", "settings.json"), "{}");
    const script = fileURLToPath(new URL("../scripts/installer-gardes.mjs", import.meta.url));
    const r = spawnSync(process.execPath, [script, d], {
      encoding: "utf8",
      env: { ...process.env, HOME: path.join(d, "home"), USERPROFILE: path.join(d, "home") },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /0 refus, 0 blocs/);
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
});
