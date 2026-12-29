// Une version figée garde chaque poste sur sa copie en cache : Claude Code ne
// remplace le plugin que si la version calculée change. Sans champ `version`,
// il prend le SHA du commit, donc chaque fusion dans `dev` se diffuse.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const lire = (f) => JSON.parse(fs.readFileSync(new URL(`../.claude-plugin/${f}`, import.meta.url), "utf8"));

test("le plugin softwarefactory ne fige aucune version", () => {
  assert.equal(lire("plugin.json").version, undefined);
  const entree = lire("marketplace.json").plugins.find((p) => p.name === "softwarefactory");
  assert.ok(entree, "entrée softwarefactory absente de marketplace.json");
  assert.equal(entree.version, undefined);
});
