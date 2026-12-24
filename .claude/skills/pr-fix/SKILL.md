---
name: pr-fix
description: Rätta granskningsfynd eller misslyckad CI på en pull request enligt arbetsreglerna i CLAUDE.md.
disable-model-invocation: true
---

Rätta fynden eller de misslyckade kontrollerna på den angivna pull requesten.

1. Läs varje öppen granskningstråd och loggarna från misslyckad CI.
2. Hitta grundorsaken och hela den klass av problem den tillhör.
3. Läs hela den berörda filen, inte bara de flaggade raderna.
4. Lägg till ett test för varje hittat fall. Varje nytt test måste misslyckas utan rättningen.
5. Granska hela diffen, kör hela testsviten (`npm test`) och pusha sedan en gång.
6. Aktivera auto-merge på pull requesten.
7. Avfärda aldrig ett larm från code scanning och lös aldrig ett säkerhetsfynd för att få grönt. Merga aldrig för hand.
