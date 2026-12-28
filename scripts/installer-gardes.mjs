// Copie les gardes d'un projet dans les réglages utilisateur (~/.claude/settings.json).
// Une session cloud à plusieurs dépôts ne charge pas .claude/settings.json du projet.
// Ne reprend que ce qui RESTREINT : permissions.deny et hooks PreToolUse.
//   node scripts/installer-gardes.mjs <dossier-projet> [<dossier-projet>…]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ajouter = (liste, nouveaux) => [
  ...new Map([...liste, ...nouveaux].map((v) => [JSON.stringify(v), v])).values(),
];

export function fusionner(utilisateur, projet, dossier) {
  const cite = `'${dossier.replaceAll("'", `'\\''`)}'`;
  const gardes = (projet.hooks?.PreToolUse ?? []).map((bloc) => ({
    ...bloc,
    hooks: bloc.hooks.map((h) => ({
      ...h,
      command: `export CLAUDE_PROJECT_DIR=${cite}; ${h.command}`,
    })),
  }));
  return {
    ...utilisateur,
    permissions: {
      ...utilisateur.permissions,
      deny: ajouter(utilisateur.permissions?.deny ?? [], projet.permissions?.deny ?? []),
    },
    hooks: {
      ...utilisateur.hooks,
      PreToolUse: ajouter(utilisateur.hooks?.PreToolUse ?? [], gardes),
    },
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
    `${cible} : ${r.permissions.deny.length} refus, ${r.hooks.PreToolUse.length} blocs PreToolUse`,
  );
}
