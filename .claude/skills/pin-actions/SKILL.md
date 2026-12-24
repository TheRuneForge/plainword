---
name: pin-actions
description: Kontrollera att varje extern `uses:`-referens i GitHub Actions har en läsbar release-tagg med en oföränderlig upplösning i actions.lock.
---

1. Lista alla `uses:`-rader i `.github/workflows/*.yml`.
2. Kräv en semantisk release-tagg (`@vN.N.N`) och en exakt beroendenyckel i `.github/workflows/actions.lock` med en giltig commit-upplösning på 40 tecken. Lokala `./`- och `docker://`-referenser är undantagna.
3. Workflows ändras endast av Dependabot. Rapportera fynd i stället för att redigera.
