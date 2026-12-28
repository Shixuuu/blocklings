#!/bin/sh
# Installs the dev tools without Pi Roam, then links the Pi Roam that is installed on this machine, so types and tests match what runs.
set -e
cd "$(dirname "$0")/.."
real=$(node -p 'require("fs").realpathSync(process.env.HOME+"/.local/share/pi/install/current/node_modules/@earendil-works")')
tmp=$(mktemp -d); node -e '
const p=JSON.parse(require("fs").readFileSync("package.json"));delete p.peerDependencies;delete p.devDependencies["@earendil-works/pi-roam"];
require("fs").writeFileSync(process.argv[1]+"/package.json",JSON.stringify({private:true,devDependencies:p.devDependencies,dependencies:p.dependencies}))' "$tmp"
(cd "$tmp" && npm install --ignore-scripts --no-audit --no-fund --silent)
rm -rf node_modules; mv "$tmp/node_modules" node_modules; rm -rf "$tmp"
mkdir -p node_modules/@earendil-works
for p in pi-roam chord design-tokens elanor-react elanor-icons-react elanor-markdown; do ln -s "$real/$p" "node_modules/@earendil-works/$p"; done
for p in react react-dom @types/react @types/react-dom; do [ -e "$real/../$p" ] && mkdir -p "node_modules/$(dirname "$p")" && ln -s "$real/../$p" "node_modules/$p"; done
echo linked "$real"
