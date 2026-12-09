# CyberCalendar v2.9.2 — immagine per deploy online (Render / Fly.io)
# Render: New + → Web Service → "Deploy an existing image" con l'immagine costruita da questo file,
# oppure Blueprint con render.yaml. Fly: `fly launch --no-deploy` poi `fly deploy`.
FROM node:22-slim

# dotenv fa comodo anche online (eventuali valori di sviluppo), python3 serve a sqlite3 per compilare
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev || npm install --omit=dev

COPY . .
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://localhost:3000/api/salute').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
