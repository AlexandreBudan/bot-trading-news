# Bot Trading News

Bot Discord **perso** qui surveille l'actualité des marchés et te l'envoie **en message privé** :

- 🚨 **alertes prioritaires** sur tes instruments (US100, FRA40, Or…) ;
- l'actualité générale marchés / macro, avec le filtre de ton choix.

Chaque news est étiquetée : instruments concernés · 🔔 pré-ouverture · biais 🟢 haussier / 🔴 baissier / ⚪ neutre.
Le biais vient du titre (heuristique) ou, à défaut, du sentiment calculé par l'API (marqué « (API) »).
**Ce n'est pas un signal de trading.**

---

## Sommaire

1. [Ce qu'il te faut](#1-ce-quil-te-faut)
2. [Créer le bot sur Discord](#2-créer-le-bot-sur-discord)
3. [Récupérer les clés API (optionnel, recommandé)](#3-récupérer-les-clés-api-optionnel-recommandé)
4. [Installer et lancer en local](#4-installer-et-lancer-en-local)
5. [Configurer le bot depuis Discord](#5-configurer-le-bot-depuis-discord)
6. [Déployer sur le VPS (Docker)](#6-déployer-sur-le-vps-docker)
7. [Référence des commandes](#7-référence-des-commandes)
8. [Sources de news et quotas](#8-sources-de-news-et-quotas)
9. [Dépannage](#9-dépannage)
10. [Personnaliser](#10-personnaliser)

---

## 1. Ce qu'il te faut

- Un compte Discord.
- **Node.js ≥ 22.13** pour lancer en local (`node -v`). SQLite est intégré à Node : aucune base à installer.
- Pour la prod : un serveur avec **Docker** (ton VPS Debian).

## 2. Créer le bot sur Discord

À faire une seule fois, ~5 minutes.

1. Va sur https://discord.com/developers/applications → **New Application** → nomme-la (ex. « Trading News »).
2. Onglet **General Information** : note l'**Application ID** (utile pour le plan B, §9).
3. Onglet **Bot** :
   - **Reset Token** → copie le token (il ne s'affiche qu'une fois) → ce sera `DISCORD_TOKEN`.
     ⚠️ Ne le commite jamais, ne le partage jamais. S'il fuit : *Reset Token* immédiatement.
   - Laisse les *Privileged Gateway Intents* **désactivés** (inutiles).
4. Onglet **Installation** :
   - *Installation Contexts* : coche **User Install** (tu peux laisser *Guild Install* coché, il sert au plan B).
   - *Install Link* : **Discord Provided Link**.
   - *Default Install Settings → User Install* : scope **`applications.commands`**.
   - **Save Changes**.
5. Copie le lien d'installation, ouvre-le → **Ajouter à mes applis** → **Autoriser**.
   Le bot est maintenant installé **sur ton compte**, sans serveur.

## 3. Récupérer les clés API (optionnel, recommandé)

Sans aucune clé, le bot fonctionne déjà avec les flux RSS et Google News.
Chaque clé ajoute une source, et Massive / Marketaux / Alpha Vantage fournissent en plus un **sentiment**
et les **tickers** cités (QQQ → US100, SPY → US500…), ce qui améliore le classement des news.

| Variable `.env` | Inscription (gratuite) | Quota gratuit | Cadence utilisée par le bot |
|---|---|---|---|
| `FINNHUB_API_KEY` | https://finnhub.io/register | 60 req/min | toutes les minutes |
| `MASSIVE_API_KEY` | https://massive.com (ex-Polygon.io) → Dashboard → API Keys | 5 req/min | toutes les 2 min |
| `MARKETAUX_API_KEY` | https://www.marketaux.com/register | 100 req/jour | toutes les 15 min (96/jour) |
| `ALPHA_VANTAGE_API_KEY` | https://www.alphavantage.co/support/#api-key | 25 req/jour | toutes les heures (24/jour) |

> Les quotas changent régulièrement : vérifie la page tarifaire de chaque service. Si un quota est dépassé,
> le bot met la source en pause automatiquement (voir `/statut`) sans affecter les autres.

## 4. Installer et lancer en local

```bash
cd "Bot trading"
cp .env.example .env        # puis édite .env : DISCORD_TOKEN + les clés API que tu as
npm install                 # à refaire si node_modules vient d'une autre machine
npm run sources:check       # teste chaque source depuis ta machine (pas besoin du token)
npm run dev                 # lance le bot avec rechargement à chaud
```

Tu dois voir dans les logs :

```
INFO  Connecté à Discord {"user":"Trading News#1234", ...}
INFO  Commandes enregistrées (globales) {"count":9}
INFO  Collecte des news démarrée {"intervalSeconds":120}
INFO  Premier démarrage : historique enregistré sans diffusion {"items":…}
```

- La **toute première fois**, les commandes peuvent mettre quelques minutes à apparaître dans Discord.
- Au **premier démarrage**, les news déjà publiées sont enregistrées **sans être envoyées** (anti-flood).
  Les MP commencent avec la première nouvelle news ; `/news` montre l'historique en attendant.
- Arrêt : `Ctrl+C` (arrêt propre).

Variables de comportement (`.env`, toutes optionnelles) :

| Variable | Défaut | Rôle |
|---|---|---|
| `NEWS_LANGUAGE` | `fr` | Langue des recherches Google News (`fr` / `en`) |
| `POLL_INTERVAL_SECONDS` | `120` | Cycle de collecte (min 30) ; les API ont leur propre cadence |
| `MAX_NEWS_AGE_HOURS` | `6` | News plus anciennes ignorées |
| `DATABASE_PATH` | `data/bot.sqlite` | Fichier SQLite |
| `TIMEZONE` | `Europe/Paris` | Fuseau des dates affichées (`/briefing`) |
| `LOG_LEVEL` | `info` | `debug` / `info` / `warn` / `error` |

Variables de notification (`.env`, toutes optionnelles) :

| Variable | Défaut | Rôle |
|---|---|---|
| `NOTIFY_PRIORITY_INTERVAL_MINUTES` | `30` | Délai minimal entre deux envois prioritaires (`0` = chaque cycle) |
| `NOTIFY_GENERAL_INTERVAL_MINUTES` | `120` | Délai minimal entre deux envois généraux |
| `NOTIFY_MAX_PER_SEND` | `5` | News affichées par envoi (1 à 10), les plus récentes ; le reste est compté |
| `NOTIFY_GENERAL_SILENT` | `true` | Infos générales sans son ni notification push |
| `NOTIFY_QUIET_HOURS` | vide | Plage sans envoi, ex. `22:00-07:00` ; les news attendent la fin de la plage |
| `EXCLUDED_TITLE_KEYWORDS` | voir `.env.example` | Titres ignorés (ni envoyés, ni dans `/news`) ; vide = aucun filtre |

Une news qui arrive alors que le délai est déjà écoulé part au cycle suivant : le délai regroupe les rafales,
il ne retarde pas une news isolée.

## 5. Configurer le bot depuis Discord

**Automatique** : au premier démarrage, le bot active les MP du propriétaire de l'appli Discord (toi) avec les
instruments de `OWNER_INSTRUMENTS` (`.env`) et t'envoie un MP de bienvenue. Rien à taper. Si le MP est refusé
(erreur 50007 dans les logs), applique le [plan B](#mp-refusés-erreur-50007--plan-b) puis redémarre le bot.

Réglage manuel (ou pour changer ensuite) : les commandes d'une appli installée sur ton compte sont disponibles
**dans n'importe quelle conversation privée**.

1. Tape **`/mp activer`** → le bot t'envoie un MP de bienvenue.
   - ✅ Reçu : la conversation avec le bot apparaît dans tes MP, utilise-la pour la suite.
   - ❌ « erreur 50007 » : voir [§9 Plan B](#mp-refusés-erreur-50007--plan-b).
2. Ajoute tes instruments prioritaires :
   ```
   /indices ajouter instrument:US100
   /indices ajouter instrument:FRA40
   ```
3. Choisis ce que tu reçois en plus de tes priorités :
   ```
   /config mode-general mode:…    → off (priorités seulement) / marché et macro / tout
   ```
4. Vérifie : `/config voir` et `/statut`.

Le matin avant l'ouverture US (15h30 heure de Paris) : **`/briefing`** donne, pour chaque instrument
prioritaire, le décompte haussier/baissier des news de pré-ouverture et les titres principaux.

## 6. Déployer sur le VPS (Docker)

Pour que le bot tourne 24h/24 sans ton Mac.

**Première installation** (sur le VPS, via SSH / Tailscale) :

```bash
# Docker (si absent) : https://docs.docker.com/engine/install/debian/
git clone <url-du-repo> bot-trading-news && cd bot-trading-news
cp .env.example .env && nano .env       # même contenu que ton .env local
chmod 600 .env                          # le token ne doit être lisible que par toi
docker compose up -d --build
docker compose logs -f bot              # Ctrl+C pour quitter les logs (le bot continue)
```

⚠️ **Un seul bot à la fois** : arrête la version locale (`Ctrl+C`) quand celle du VPS tourne,
sinon tu recevrais chaque news en double.

**Mettre à jour** après un changement de code :

```bash
git pull && docker compose up -d --build
```

**Commandes utiles** :

```bash
docker compose ps                 # état
docker compose restart bot        # redémarrer
docker compose down               # arrêter (les données restent dans le volume)
```

**Sauvegarde** : préférences et historique sont dans le volume Docker `…_bot-data` (`docker volume ls`).

```bash
docker compose stop bot
docker run --rm -v bot-trading-news_bot-data:/data -v "$PWD":/backup alpine tar czf /backup/bot-data.tgz -C /data .
docker compose start bot
```

## 7. Référence des commandes

| Commande | Effet |
|---|---|
| `/pause [heures]` | Coupe les MP, pour N heures ou jusqu'à `/reprendre` |
| `/reprendre` | Remet les MP ; les news de la pause ne sont pas renvoyées |
| `/mp activer` | Active l'envoi en MP (envoie un MP de test) |
| `/mp desactiver` | Stoppe l'envoi en MP |
| `/mp test` | Vérifie que Discord laisse le bot t'écrire |
| `/indices ajouter <instrument>` | Ajoute un instrument prioritaire (+ recherche Google News dédiée) |
| `/indices retirer <instrument>` | Retire un instrument prioritaire |
| `/indices liste` · `/indices catalogue` | Tes priorités · tous les instruments disponibles |
| `/config mode-general <mode>` | News générales : off / marché et macro / tout |
| `/config voir` | Configuration actuelle |
| `/news [instrument] [nombre] [pre-ouverture]` | Dernières news enregistrées (24 h) |
| `/briefing [heures] [toutes-news]` | Synthèse pré-ouverture par instrument prioritaire |
| `/statut` | Santé des sources : dernier succès, erreurs, prochain appel |
| `/aide` | Aide |

Instruments disponibles : US100, US500, US30, US2000, VIX, FRA40, DE40, UK100, EU50, JP225, HK50, GOLD, OIL, EURUSD, BTC.

Légende : 🚨 alerte prioritaire · 🔔 pré-ouverture · 🟢 haussier · 🔴 baissier · ⚪ neutre · ⭐ instrument prioritaire.

## 8. Sources de news et quotas

| Source | Type | Clé | Cadence |
|---|---|---|---|
| CNBC (Top News, Market Insider, Investing) | RSS | non | chaque cycle (2 min) |
| MarketWatch Top Stories | RSS | non | chaque cycle |
| Investing.com (actions, économie) | RSS | non | chaque cycle |
| Seeking Alpha Market Currents | RSS | non | chaque cycle |
| Google News FR « marchés » | RSS | non | 5 min |
| Google News par instrument prioritaire | RSS | non | 5 min |
| Finnhub · Massive · Marketaux · Alpha Vantage | API | oui | voir §3 |

Optimisations intégrées :

- **Cadence par source** calée sur chaque quota gratuit.
- **Backoff** : une source en échec est réessayée de plus en plus tard (jusqu'à 1 h) ; après un 429/402 ou un
  quota épuisé, pause d'1 h. Les autres sources ne sont jamais bloquées.
- **Cache HTTP** (ETag / Last-Modified) sur les RSS : un flux inchangé ne renvoie rien à télécharger.
- **Dédoublonnage** par URL normalisée **et** par titre : une même info relayée par 5 médias n'arrive qu'une fois.
- Les **clés API ne sont jamais écrites dans les logs** ni dans les messages d'erreur.

## 9. Dépannage

### MP refusés (« erreur 50007 ») → plan B

Discord peut refuser qu'un bot écrive spontanément à quelqu'un avec qui il ne partage aucun serveur.
Contournement en 1 minute, qui reste 100 % perso :

1. Crée un serveur Discord vide rien que pour toi (*+* dans la barre des serveurs → *Créer le mien*).
2. Invite le bot (remplace `APP_ID` par l'Application ID, §2) :
   `https://discord.com/oauth2/authorize?client_id=APP_ID&scope=bot+applications.commands&permissions=19456`
3. Relance `/mp activer`. Les news continuent d'arriver **en MP** ; le serveur sert juste à autoriser le bot.

Vérifie aussi *Paramètres utilisateur → Contenu et social* : les MP ne doivent pas être bloqués.

### Autres problèmes

| Symptôme | Cause probable / solution |
|---|---|
| `Configuration invalide : DISCORD_TOKEN est obligatoire` | `.env` absent ou token vide (§4) |
| `An invalid token was provided` | Token erroné ou régénéré → *Reset Token* et mets à jour `.env` |
| Les commandes n'apparaissent pas | Attendre quelques minutes la 1re fois ; vérifier l'installation *User Install* (§2.4) ; redémarrer Discord |
| Aucun MP alors que tout est configuré | Normal juste après le 1er démarrage (anti-flood) ; vérifier `/config voir` (MP activés ?) et `/statut` |
| Trop de MP | `/pause`, augmenter `NOTIFY_*_INTERVAL_MINUTES` (§4), `/config mode-general mode:off` (priorités seulement) ou retirer des instruments |
| Une source en ❌ dans `/statut` | Site bloqué ou indisponible depuis ta machine : `npm run sources:check` ; le bot réessaie seul |
| Alpha Vantage « quota atteint » | Clé utilisée ailleurs (25/jour partagés) : la source reprend après la pause |
| `tsx: command not found` / erreur esbuild | `npm install` (node_modules installé depuis une autre machine) |
| News en double | Deux instances tournent (local + VPS) : n'en garde qu'une |

## 10. Personnaliser

- **Ajouter un instrument** : `src/config/instruments.ts` (mots-clés FR/EN, tickers, requête Google News).
- **Ajouter un flux RSS** : une ligne dans `STATIC_FEEDS` (`src/sources/catalog.ts`), puis `npm run sources:check`.
- **Ajouter une API** : une classe qui implémente `NewsSource` (voir `src/sources/massiveSource.ts`) + une ligne dans `SourceProvider`.
- Architecture, conventions et détails techniques : **[`skills.md`](./skills.md)**.

### Scripts

| Script | Usage |
|---|---|
| `npm run dev` | Lancement local avec rechargement |
| `npm run build` puis `npm start` | Compilation puis exécution de `dist/` |
| `npm run typecheck` | Vérification TypeScript (src, tests, scripts) |
| `npm test` | Tests unitaires et d'intégration (`node:test`) |
| `npm run sources:check` | Teste chaque source depuis la machine courante |
