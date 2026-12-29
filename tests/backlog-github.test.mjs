// Une seule méthode pour GitHub Issues : `gh api` en REST. Les sessions cloud
// refusent GraphQL, donc aussi `gh issue`, `gh pr` et `gh label`.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const lire = (f) => fs.readFileSync(path.join(RACINE, f), "utf8");
const markdown = (d) =>
  fs.readdirSync(path.join(RACINE, d), { recursive: true })
    .filter((f) => f.endsWith(".md"))
    .map((f) => path.join(d, f));

const SUIVIS = ["docs/issue-tracker.md", "docs/triage-labels.md", ...markdown("skills"), ...markdown("agents")];

test("aucune commande GraphQL dans les docs de backlog, les skills et les agents", () => {
  const interdit = /\bgh (issue|pr|label) (create|view|list|comment|edit|close|reopen|merge)\b|\bgh api graphql -/;
  const fautes = SUIVIS.flatMap((f) =>
    lire(f).split("\n").flatMap((l, i) => (interdit.test(l) ? [`${f}:${i + 1}: ${l.trim()}`] : [])),
  );
  assert.deepEqual(fautes, []);
});

test("la méthode couvre lecture et mise à jour d'une issue", () => {
  const doc = lire("docs/issue-tracker.md");
  const base = "repos/{owner}/{repo}/issues";
  for (const attendu of [
    `gh api "${base}/N"`,
    `gh api "${base}/N/comments?per_page=100&page=1"`,
    `gh api -X POST "${base}"`,
    `gh api -X POST "${base}/N/comments" -F body=@`,
    `gh api -X POST "${base}/N/labels"`,
    `gh api -X DELETE "${base}/N/labels/`,
    `gh api -X PATCH "${base}/N"`,
  ]) {
    assert.ok(doc.includes(attendu), `commande absente : ${attendu}`);
  }
});

test("les routines et le triage renvoient à la méthode unique", () => {
  for (const f of ["skills/routine-feature/SKILL.md", "skills/routine-bug-fix/SKILL.md", "docs/triage-labels.md"]) {
    assert.match(lire(f), /issue-tracker/, f);
  }
});

const balayage = (f) => {
  const bloc = lire(f).match(/^ *balayer\(\) \{.*\n[\s\S]*?^ *\}$/m);
  assert.ok(bloc, `fonction balayer absente de ${f}`);
  return bloc[0];
};

// Faux `gh` : page 1 pleine (100 entrées), page 2 partielle ou en erreur.
function lancer(page2) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "balayer-"));
  try {
    fs.writeFileSync(
      path.join(dir, "gh"),
      `#!/bin/sh\ncase "$2" in\n*'&page=1') printf '100\\nun\\n' ;;\n*'&page=2') ${page2} ;;\n*) exit 9 ;;\nesac\n`,
      { mode: 0o755 },
    );
    return spawnSync("bash", ["-c", `${balayage("docs/issue-tracker.md")}\nbalayer "" .`], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${dir}${path.delimiter}${process.env.PATH}` },
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("balayer parcourt toutes les pages", () => {
  const r = lancer("printf '1\\ndeux\\n'");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "un\ndeux\n");
});

test("balayer échoue bruyamment si une page échoue", () => {
  const r = lancer("exit 1");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /échec page 2/);
});

test("la routine feature porte la même fonction de balayage", () => {
  const nu = (t) => t.replace(/^\s+/gm, "");
  assert.equal(nu(balayage("skills/routine-feature/SKILL.md")), nu(balayage("docs/issue-tracker.md")));
});
