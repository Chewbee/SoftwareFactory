# tableau-adonnante

Panneau (`/tableau`) : issues, file CI, runners vus actifs et PR de Chewbee/Adonnante.
Il lit GitHub avec `gh` (connecté au préalable), sans appel de modèle, toutes les 10 minutes.
Un panneau s'affiche dans le terminal, l'onglet Code de l'app de bureau et VS Code ; pas sur iPad.

    claude plugin marketplace add Chewbee/SoftwareFactory   # une seule fois, si absente
    claude plugin marketplace update softwarefactory-marketplace
    claude plugin install tableau-adonnante@softwarefactory-marketplace

Mettre à jour un mod déjà installé, puis ouvrir une nouvelle session :

    claude plugin marketplace update softwarefactory-marketplace
    claude plugin update tableau-adonnante@softwarefactory-marketplace
