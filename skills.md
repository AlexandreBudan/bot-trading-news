# skills.md — contexte projet « Bot Trading News »

À lire avant toute modification, nouvelle dépendance ou refactorisation.

## Stack
- **Runtime** : Node.js ≥ 22.13, ESM (`"type": "module"`), TypeScript strict (`noUncheckedIndexedAccess`).
- **Discord** : discord.js v14, intent `Guilds` uniquement, commandes slash globales (pas de lecture de messages).
  Appli installable sur le compte (*User Install*) : usage principal en **MP**, le mode serveur reste disponible.
- **Stockage** : `node:sqlite` (SQLite intégré à Node, zéro dépendance native). Migrations via `PRAGMA user_version`.
- **Validation** : zod v4 (variables d'environnement, réponses d'API externes).
- **Flux** : `rss-parser` (parsing), `fetch` natif via `sources/http.ts` (timeout, erreurs typées, jamais d'URL/clé dans les erreurs).
- **API de news** (optionnelles, clé dans `.env`) : Finnhub, Massive (ex-Polygon), Marketaux, Alpha Vantage.
- **Tests** : `node:test` + `tsx`. **Déploiement** : Docker / docker compose (VPS Debian).
- Dépendances volontairement minimales : 3 en prod. Justifier tout ajout.

## Architecture (flux de données)
```
SourceProvider ──► SourceScheduler.due ──► NewsPoller ──► toNewsItem (classify + hash) ──► NewsRepository.insertIfNew
 (RSS, Google News,   (cadence/quota,        (cycle N s)                                          │ (nouvelles uniquement)
  4 API)               backoff)                                                                   ▼
                                    DiscordDispatcher ──► NotificationPolicy + planDispatch ──► MP (sendDm) ou salons Discord
Commandes slash ──► resolveScope ──► SubscriptionRepository / NewsRepository
```
- `domain/` : logique pure, sans I/O (classification, normalisation, types). Facile à tester.
- `sources/` : une classe par source, contrat `NewsSource` (`fetchLatest()` + `minIntervalMs` optionnel).
  Les API peuvent fournir `tickers` et `sentiment` ; le classifieur s'en sert (tickers → instruments,
  sentiment API en repli quand le titre est neutre → `biasSource = "provider"`).
- `services/sourceScheduler.ts` : cadence par source, backoff exponentiel (max 1 h), pause 1 h sur 429/402/quota ;
  expose l'état lu par `/statut`.
- `storage/` : seul endroit qui contient du SQL. Repositories = classes recevant la `DatabaseSync`.
- `services/` : orchestration (poller, dispatcher). `planDispatch` est pur → testé sans Discord.
- **Scope** (`storage/subscriptionRepository.ts`) : chaque abonnement est un serveur (`guild:<id>`) ou un
  utilisateur en MP (`dm:<userId>`). `resolveScope` : serveur où le bot est installé → serveur, sinon → perso.
  `/mp` agit toujours sur le scope perso.
- **Notifications** (`services/notificationPolicy.ts`, pur) : le dispatcher est appelé à chaque cycle et lit en base
  les news en attente depuis `last_*_sent_at` (ou `paused_until`). La date n'avance qu'après un envoi réussi.
  Réglages globaux par `.env` (`NOTIFY_*`), pause par utilisateur en base (`/pause`, `/reprendre`).
- `EXCLUDED_TITLE_KEYWORDS` filtre à la collecte : les titres exclus n'entrent pas en base.
- `discord/` : client, embeds, commandes. Dépendances injectées via `CommandContext`.

## Arborescence
```
src/
  index.ts                  point d'entrée (composition des dépendances, arrêt propre)
  config/env.ts             chargement .env + validation zod
  config/instruments.ts     catalogue US100, US500, FRA40… (mots-clés FR/EN, requêtes Google News)
  domain/                   types, classifier, text (normalisation/regex), newsFactory
  sources/                  http, sentiment, rssSource, finnhub/massive/marketaux/alphaVantage, catalog
  storage/                  db (migrations), news/subscription/appState repositories
  services/                 newsPoller, sourceScheduler, dispatcher, notificationPolicy
  discord/                  client, embeds, dm (envoi MP), commands/{mp,pause,indices,config,news,briefing,statut,aide}
scripts/check-sources.ts    diagnostic réseau des sources
tests/                      tests unitaires
```

## Conventions
- Fichiers `camelCase.ts`, classes `PascalCase`, constantes `UPPER_SNAKE_CASE`.
- Imports relatifs avec extension `.js` (exigé par NodeNext).
- Textes visibles par l'utilisateur et commandes en **français** ; identifiants de code en anglais.
- Commentaires : le *pourquoi*, pas le *comment*. JSDoc sur les fonctions/interfaces partagées.
- Erreurs : une source ou un envoi Discord en échec est loggué et n'interrompt jamais le cycle.
- Permissions : pas de `setDefaultMemberPermissions` (effet non documenté en MP) → `ensureCanManage()` dans le code.
- Réponses d'API : toujours validées par un schéma zod (`.default()` sur les champs non garantis).
- Tests de sources : `fetch` est simulé (`tests/apiSources.test.ts`), aucun appel réseau dans `npm test`.
- SQL : paramètres liés (`?`) uniquement ; les noms de colonnes dynamiques passent par une liste blanche.
- Migrations : ne jamais modifier une migration livrée, en ajouter une nouvelle dans `MIGRATIONS`.
- Ajouter une commande : partir de `baseCommand()` (contextes MP + serveur), créer `discord/commands/x.ts`
  (export `SlashCommand`) puis l'ajouter à `commands/index.ts`. Les options serveur seulement doivent refuser le scope `dm`.
- Limites Discord : passer par `packEmbeds` (10 embeds / 6000 caractères par message).

## Commandes
```bash
npm install
npm run dev              # local
npm run typecheck && npm test
npm run sources:check    # flux joignables ?
npm run build && npm start
docker compose up -d --build   # VPS
```

## Pistes d'évolution
- Confirmation chiffrée des news pré-ouverture (contrat future NQ=F vs clôture de la veille).
- Classification par LLM en complément de l'heuristique (biais, résumé FR des articles anglais).
- Digest quotidien planifié.
