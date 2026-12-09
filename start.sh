#!/bin/bash
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js non installato: https://nodejs.org"; exit 1; }
node avvia.js
