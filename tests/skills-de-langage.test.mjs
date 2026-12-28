// #44 : les agents qui écrivent ou relisent du Rust citent, dans leur corps, les
// skills de langage à charger. Ces skills viennent du poste ou du projet, sans
// préfixe : le frontmatter `skills:` ne les accepte pas
// (tests/agents-skills-preload.test.mjs).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const AGENTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "agents");

// Attendu écrit en dur : agent → [condition, skill] dans l'ordre de l'issue #44.
const ECRIT = [
  ["Avant d'écrire du Rust", "rust-best-practices"],
  ["`src-tauri/`", "tauri-v2"],
];
const RELIT = [["Sur tout diff Rust", "rust-review"]];
const ATTENDU = {
  "implementeur.md": ECRIT,
  "executant-basic.md": ECRIT,
  "relecteur.md": RELIT,
  "relecteur-basic.md": RELIT,
};

for (const [nom, citations] of Object.entries(ATTENDU)) {
  test(`${nom} : charge les skills de langage Rust, sans repli silencieux`, () => {
    const texte = fs.readFileSync(path.join(AGENTS, nom), "utf8").replace(/\r\n/g, "\n");
    const [, entete, corps] = texte.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    const section = corps.match(/^## Skills de langage\n([\s\S]*?)(?=^## |(?![\s\S]))/m)?.[1];
    assert.ok(section, "section « ## Skills de langage » absente du corps");
    const puces = section.split(/^- /m).map((p) => p.replace(/\s+/g, " "));
    for (const [condition, skill] of citations) {
      assert.ok(
        puces.some((p) => p.includes(condition) && p.includes(`charge \`${skill}\``)),
        `aucune puce ne dit « ${condition} … charge \`${skill}\` »`,
      );
      assert.ok(!entete.includes(skill), `${skill} ne va pas dans le frontmatter`);
    }
    assert.match(section.replace(/\s+/g, " "), /n'est pas installée, signale-le dans ton rapport/);
    // Sans l'outil Skill, la citation est inapplicable (`tools:` absent = tous).
    const outils = entete.match(/^tools:(.*)$/m)?.[1];
    if (outils !== undefined) assert.match(outils, /\bSkill\b/);
  });
}
