// Format etat-job partagé avec les consommateurs (softwarefactory#34) : le
// module est copié à l'octet chez eux, il doit donc rester seul et complet.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import * as coeur from "./etat-job-core.mjs";
import * as format from "./etat-job-format.mjs";

const PARTAGES = [
  "DEPOT",
  "DEPOT_DEFAUT",
  "ErreurEtatJob",
  "corpsCommentaire",
  "lienSuivant",
  "lireCorpsCommentaire",
  "lireDepot",
  "marqueurEtat",
  "validerInstantane",
];

test("format : aucune dépendance, ni import ni réexport d'un autre module", () => {
  const source = fs.readFileSync(new URL("./etat-job-format.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(source, /^\s*import\b|\bimport\s*\(|\brequire\s*\(|\bfrom\s+["']/m);
});

test("format : le cœur réexporte les mêmes objets, sans seconde copie", () => {
  for (const nom of PARTAGES) {
    assert.ok(format[nom] !== undefined, `${nom} absent du format`);
    assert.equal(coeur[nom], format[nom], nom);
  }
});

test("format : un corps publié se relit à l'identique", () => {
  const instantane = {
    version: 1,
    seq: 1,
    branche: "feat/34-format",
    issue: 34,
    session: "cloud:x",
    maj: "2026-12-28T00:00:00.000Z",
    taches: [{ session: "s", id: "1", sujet: "t", statut: "pending", niveau: null, modele: null, porte: false }],
  };
  const corps = format.corpsCommentaire({ ...instantane, amorce: true });
  assert.deepEqual(format.lireCorpsCommentaire(corps, instantane.branche), instantane);
});
