# Issue tracker : GitHub

Les issues du dépôt courant vivent sur GitHub. Il y a **une seule méthode** pour
les lire et les mettre à jour, en session cloud comme sur le PC : `gh api`,
API REST.

Cette page couvre GitHub. Avec le pilotage Linear, les fonctionnalités vivent
dans Linear et les bugs sur GitHub (section « Pilotage Linear »).

N'utilise pas `gh issue`, `gh label`, `gh pr` ni `gh api graphql` : ils passent
par GraphQL, que les sessions cloud refusent (HTTP 403).

## Préparer

- Lance les commandes depuis un clone du projet, dans un shell bash (Git Bash
  sous Windows).
- `gh` remplit `{owner}` et `{repo}` à partir du clone. Écris-les tels quels.
  Avec plusieurs remotes, ou hors d'un clone, pose `GH_REPO=owner/repo`.
- Sur le PC, authentifie `gh` une fois : `gh auth login`.
- Si `gh` manque, dis-le. Les outils MCP GitHub servent alors de secours.

Remplace `N` par le numéro de l'issue.

## Lire

```bash
# Une issue : titre, corps, état, labels
gh api "repos/{owner}/{repo}/issues/N"

# Ses commentaires, à lire aussi ; page suivante tant qu'une page en rend 100
gh api "repos/{owner}/{repo}/issues/N/comments?per_page=100&page=1"

# Les labels qui existent dans le dépôt
gh api "repos/{owner}/{repo}/labels?per_page=100"
```

## Lister

`/issues` rend aussi les PR : la fonction les écarte. Elle parcourt toutes les
pages et échoue si une page échoue. N'utilise pas `--paginate`, qui peut
s'arrêter sans erreur après la première page.

```bash
balayer() {  # $1 = filtre de requête (peut être vide), $2 = filtre jq
  local p=1 page
  while :; do
    page=$(gh api "repos/{owner}/{repo}/issues?state=open&$1&sort=created&direction=asc&per_page=100&page=$p" \
      --jq "length, (.[] | select(.pull_request == null) | ${2:-.} | \"\\(.number)\t\\(.created_at)\t\\([.labels[].name] | join(\",\"))\t\\(.title)\")") \
      || { echo "échec page $p" >&2; return 1; }
    printf '%s\n' "$page" | tail -n +2
    [ "$(printf '%s\n' "$page" | head -n 1)" -lt 100 ] && return 0
    p=$((p+1))
  done
}

balayer "" .                  # toutes les issues ouvertes
balayer "labels=bug" .        # un label ; labels=a,b vaut a ET b
```

Dans un filtre de requête, encode l'espace en `%20` (`labels=help%20wanted`).

## Mettre à jour

Un texte de plusieurs lignes s'écrit dans un fichier, puis passe par
`-F body=@fichier`.

```bash
# Créer une issue
gh api -X POST "repos/{owner}/{repo}/issues" -f title='Titre' -F body=@corps.md -f "labels[]=bug"

# Commenter
gh api -X POST "repos/{owner}/{repo}/issues/N/comments" -F body=@commentaire.md

# Ajouter un label (vérifie d'abord qu'il existe : liste des labels)
gh api -X POST "repos/{owner}/{repo}/issues/N/labels" -f "labels[]=ready-for-agent"

# Retirer un label (nom encodé pour une URL : help%20wanted)
gh api -X DELETE "repos/{owner}/{repo}/issues/N/labels/needs-info"

# Fermer : state_reason vaut completed ou not_planned
gh api -X PATCH "repos/{owner}/{repo}/issues/N" -f state=closed -f state_reason=completed

# Rouvrir
gh api -X PATCH "repos/{owner}/{repo}/issues/N" -f state=open
```

Pour fermer avec une explication, commente d'abord, puis ferme.

## Quand une skill dit « publie sur le tracker »

Créer une issue GitHub du dépôt courant.

## Quand une skill dit « va chercher le ticket pertinent »

Lire l'issue **et** ses commentaires (section « Lire »).

## Pilotage Linear (si le projet l'a adopté)

Les features du projet peuvent vivre dans Linear (team du projet) avec
bugs sur GitHub et synchro bidirectionnelle des issues — conventions et
recette de reproduction : `docs/pilotage-github-linear.md` de
SoftwareFactory. Traçabilité git : identifiant `<TEAM>-N` en tête de
branche, mots magiques `Fixes <TEAM>-N` (fermante) / `Refs <TEAM>-N`
(liaison).

## PRs

Les PRs externes ne sont pas traitées par le dépilement — seules les
issues le sont.
