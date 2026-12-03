# Service du serveur maison d'Atelier : Claude Code officiel + un petit lecteur de l'écran /usage (Python, bibliothèque standard).
FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 tzdata ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && npm install -g @anthropic-ai/claude-code \
 && npm cache clean --force
ENV TZ=America/Toronto DISABLE_AUTOUPDATER=1 DONNEES=/donnees TRAVAIL=/travail PYTHONUNBUFFERED=1
WORKDIR /app
COPY lecteur_usage.py service.py ./
RUN mkdir -p /donnees /travail && chown node:node /donnees /travail
USER node
CMD ["python3", "/app/service.py", "boucle"]
