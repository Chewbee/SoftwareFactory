// Format des marqueurs d'état etat-job (ADR-0191) : la seule source, partagée
// entre le hook de l'usine (etat-job-core.mjs la réexporte) et les lecteurs des
// projets consommateurs, qui en gardent une copie à l'octet près
// (Chewbee/Adonnante : scripts/etat-job-format.mjs, comparée en CI à un commit
// épinglé de l'usine). Module pur, sans aucun import : un import casserait la
// copie. Toute modification ici se reporte chez le consommateur (copie et
// commit épinglé).

// SF-37 : le dépôt GitHub de publication vient du projet consommateur, dans
// la variable d'environnement ETAT_JOB_DEPOT (« owner/repo ») — un
// consommateur publie l'état de SES tâches vers SON tracker. Absente ou
// vide : défaut Chewbee/Adonnante (la Phase B d'Adonnante). Mal formée :
// échec franc au chargement du hook, jamais de publication vers un dépôt
// deviné. Chaque hook est un processus frais : la lecture au chargement
// suffit, et DEPOT reste une constante pour tout le module.
export const DEPOT_DEFAUT = "Chewbee/Adonnante";

export function lireDepot(env = process.env) {
  const v = typeof env?.ETAT_JOB_DEPOT === "string" ? env.ETAT_JOB_DEPOT.trim() : "";
  if (v === "") return DEPOT_DEFAUT;
  if (!/^[\w.-]+\/[\w.-]+$/.test(v)) {
    throw new Error(`ETAT_JOB_DEPOT invalide : « ${v} » — attendu « owner/repo », par ex. Chewbee/Adonnante`);
  }
  return v;
}

export const DEPOT = lireDepot(process.env);
export const NIVEAUX = new Set(["mechanical", "standard", "frontier"]);
export const STATUTS = new Set(["pending", "in_progress", "completed"]);
const BLOC_ETAT = /```json\r?\n([\s\S]*?)\r?\n```/;

export class ErreurEtatJob extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ErreurEtatJob";
    this.code = code;
  }
}

export function estObjet(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function marqueurEtat(branche) {
  return `<!-- etat-job branche=${branche} -->`;
}

function estTache(t) {
  return (
    estObjet(t) &&
    typeof t.session === "string" &&
    typeof t.id === "string" &&
    typeof t.sujet === "string" &&
    STATUTS.has(t.statut) &&
    (t.niveau === null || NIVEAUX.has(t.niveau)) &&
    (t.modele === null || typeof t.modele === "string") &&
    typeof t.porte === "boolean"
  );
}

export function validerInstantane(v) {
  const ok =
    estObjet(v) &&
    v.version === 1 &&
    Number.isInteger(v.seq) &&
    v.seq >= 0 &&
    typeof v.branche === "string" &&
    Number.isInteger(v.issue) &&
    v.issue > 0 &&
    typeof v.session === "string" &&
    typeof v.maj === "string" &&
    (v.amorce === undefined || v.amorce === true) &&
    Array.isArray(v.taches) &&
    v.taches.every(estTache);
  if (!ok) throw new ErreurEtatJob("instantane-illisible", "instantané d'état illisible (version, champs ou tâches)");
  return v;
}

// amorce est un état local du publieur : il ne part jamais sur GitHub.
function versPublication(i) {
  return { version: i.version, seq: i.seq, branche: i.branche, issue: i.issue, session: i.session, maj: i.maj, taches: i.taches };
}

export function corpsCommentaire(instantane) {
  return `${marqueurEtat(instantane.branche)}\n\`\`\`json\n${JSON.stringify(versPublication(instantane))}\n\`\`\`\n`;
}

export function lireCorpsCommentaire(corps, branche) {
  if (typeof corps !== "string" || !corps.startsWith(marqueurEtat(branche))) {
    throw new ErreurEtatJob("marqueur-absent", `le corps ne commence pas par ${marqueurEtat(branche)}`);
  }
  const m = BLOC_ETAT.exec(corps);
  if (m === null) throw new ErreurEtatJob("instantane-illisible", "commentaire d'état sans bloc json");
  let lu;
  try {
    lu = JSON.parse(m[1]);
  } catch {
    throw new ErreurEtatJob("instantane-illisible", "commentaire d'état au JSON invalide");
  }
  const inst = validerInstantane(lu);
  if (inst.branche !== branche) throw new ErreurEtatJob("instantane-illisible", "branche du JSON différente du marqueur");
  return inst;
}

export function lienSuivant(lien) {
  if (lien === null) return null;
  for (const partie of lien.split(",")) {
    const m = /<([^>]+)>\s*;\s*rel="next"/.exec(partie);
    if (m !== null) return m[1];
  }
  return null;
}
