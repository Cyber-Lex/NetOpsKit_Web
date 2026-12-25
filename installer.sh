#!/bin/sh
# Installe ou met à jour NetOpsKit.   sh installer.sh            accessible depuis cette machine seulement
#                                     sh installer.sh --reseau   accessible depuis tout le réseau
set -e
source=https://raw.githubusercontent.com/Cyber-Lex/NetOpsKit_Web/main

if ! docker compose version >/dev/null 2>&1; then
  echo "Il faut Docker avec Docker Compose : https://docs.docker.com/get-docker/" >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker ne répond pas. Démarrez-le, ou relancez cette commande avec sudo." >&2
  exit 1
fi

case "$0" in
  *installer.sh) cd "$(dirname "$0")" ;;
  *) mkdir -p netopskit && cd netopskit ;;  # Lancé par « curl | sh »
esac
for fichier in compose.yaml .env.example; do  # Un fichier déjà là a pu être modifié : le garder
  [ -f "$fichier" ] || { curl -fsSL "$source/$fichier" -o "$fichier.tmp" && mv "$fichier.tmp" "$fichier"; }
done
[ -f .env ] || cp .env.example .env
chmod 600 .env  # Peut contenir le mot de passe
if [ "$1" = "--reseau" ]; then
  sed 's/^NETOPSKIT_BIND=.*/NETOPSKIT_BIND=0.0.0.0/' .env > .env.nouveau && cat .env.nouveau > .env && rm .env.nouveau
fi

if [ -f image.tar.gz ]; then
  echo "Chargement de l'image…"
  docker load -q -i image.tar.gz
else
  echo "Téléchargement de l'image…"
  docker compose pull -q
fi
if ! docker compose up -d --no-build --wait --wait-timeout 90; then
  echo "NetOpsKit n'a pas démarré. Si un port est déjà pris, changez-le dans $(pwd)/.env puis relancez." >&2
  exit 1
fi

port=$(docker compose port netopskit 8080)
adresse=localhost
case "$port" in 0.0.0.0:*) adresse=$(hostname -I 2>/dev/null | cut -d' ' -f1); adresse=${adresse:-adresse-de-ce-serveur} ;; esac
echo
echo "NetOpsKit est prêt : https://$adresse:${port##*:}"
docker compose logs --no-log-prefix | grep "Mot de passe NetOpsKit" || echo "  Mot de passe inchangé."
