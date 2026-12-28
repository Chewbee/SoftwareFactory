// Copie les gardes d'un projet dans les réglages utilisateur (~/.claude/settings.json).
// Une session cloud à plusieurs dépôts ne charge pas .claude/settings.json du projet.
// Ne reprend que ce qui RESTREINT : permissions.deny, permissions.ask et hooks PreToolUse.
//   node scripts/installer-gardes.mjs <dossier-projet> [<dossier-projet>…]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ajouter = (liste, nouveaux) => [
  ...new Map([...liste, ...nouveaux].map((v) => [JSON.stringify(v), v])).values(),
];
const citer = (v) => `'${v.replaceAll("'", `'\\''`)}'`;

// Un script absent (autre branche, projet hors session) ne doit ni bloquer l'outil
// (onFailure: block) ni se taire : message visible et sortie 0.
function envelopper(commande, dossier) {
  // Deux écritures : tout le chemin entre guillemets, ou la variable seule entre guillemets.
  const chemin =
    /"\$\{?CLAUDE_PROJECT_DIR\}?\/([^"]+)"|\$\{?CLAUDE_PROJECT_DIR\}?"?\/([^"'\s;]+)/g;
  const scripts = [...commande.matchAll(chemin)]
    .map((m) => m[1] ?? m[2])
    // Seuls les scripts : un journal absent ne doit pas désactiver la garde.
    .filter((f) => /\.(mjs|cjs|js|sh|py|ps1)$/.test(f))
    .map((f) => path.posix.join(dossier, f));
  const gardes = scripts.map((f) => {
    const message = JSON.stringify({ systemMessage: `garde inactive, script absent : ${f}` });
    return `[ -f ${citer(f)} ] || { echo ${citer(message)}; exit 0; }; `;
  });
  return `export CLAUDE_PROJECT_DIR=${citer(dossier)}; ${gardes.join("")}${commande}`;
}

export function fusionner(utilisateur, projet, dossier) {
  const prefixe = `export CLAUDE_PROJECT_DIR=${citer(dossier)}; `;
  const gardes = (projet.hooks?.PreToolUse ?? []).map((bloc) => ({
    ...bloc,
    hooks: bloc.hooks.map((h) => {
      if (h.type !== "command" || typeof h.command !== "string" || h.args !== undefined) {
        throw new Error(`hook non copiable (type ${h.type}, args interdits) : ${JSON.stringify(h)}`);
      }
      return { ...h, command: envelopper(h.command, dossier) };
    }),
  }));
  // Une relance remplace les blocs déjà copiés pour ce projet.
  const autres = (utilisateur.hooks?.PreToolUse ?? []).filter(
    (bloc) => !bloc.hooks.some((h) => h.command?.startsWith(prefixe)),
  );
  const permissions = { ...utilisateur.permissions };
  for (const cle of ["deny", "ask"]) {
    const liste = ajouter(permissions[cle] ?? [], projet.permissions?.[cle] ?? []);
    if (liste.length > 0) permissions[cle] = liste;
  }
  return {
    ...utilisateur,
    permissions,
    hooks: { ...utilisateur.hooks, PreToolUse: [...autres, ...gardes] },
  };
}

export function installer(dossiers, cible) {
  if (dossiers.length === 0) {
    throw new Error("usage : node scripts/installer-gardes.mjs <dossier-projet>…");
  }
  let reglages = fs.existsSync(cible) ? JSON.parse(fs.readFileSync(cible, "utf8")) : {};
  for (const d of dossiers) {
    const absolu = path.resolve(d);
    const source = path.join(absolu, ".claude", "settings.json");
    // Lecture non gardée : un projet sans réglages est une erreur, pas un no-op.
    reglages = fusionner(reglages, JSON.parse(fs.readFileSync(source, "utf8")), absolu);
  }
  fs.mkdirSync(path.dirname(cible), { recursive: true });
  fs.writeFileSync(cible, `${JSON.stringify(reglages, null, 2)}\n`);
  return reglages;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cible = path.join(os.homedir(), ".claude", "settings.json");
  const r = installer(process.argv.slice(2), cible);
  console.log(
    `${cible} : ${r.permissions.deny?.length ?? 0} refus, ${r.hooks.PreToolUse.length} blocs PreToolUse`,
  );
}
