// Chaque agent de l'usine lit les règles de rôle que le noyau du projet désigne.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const AGENTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "agents");

for (const nom of fs.readdirSync(AGENTS).filter((f) => f.endsWith(".md"))) {
  test(`${nom} : lit les fichiers de son rôle avant d'agir`, () => {
    const texte = fs.readFileSync(path.join(AGENTS, nom), "utf8");
    assert.match(texte, /## Règles de ton rôle/);
    assert.match(texte, /lis-les en entier avant d'agir/);
  });
}
