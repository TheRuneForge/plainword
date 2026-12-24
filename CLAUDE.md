# Arbetsregler

## Rätta granskningsfynd och misslyckad CI

Ett granskningsfynd eller ett CI-fel är ett symptom. Innan du pushar en rättning:

1. Hitta grundorsaken och hela den klass av problem den tillhör (till exempel "en sökväg kontrolleras innan den används", inte bara den flaggade raden).
2. Läs hela den berörda filen eller funktionen, inte bara de flaggade raderna, och leta efter samma slags misstag och dess släktingar: symboliska länkar, kapplöpningar mellan kontroll och användning, relativa sökvägar och arbetskatalogen, ordningen mellan kontroller och sidoeffekter, tom och saknad indata, andra plattformar.
3. Lägg till ett test för varje hittat fall, även de ingen flaggade. Ett nytt test måste misslyckas utan rättningen.
4. Kör hela testsviten och pusha sedan en gång med allt rättat. Pusha inte en rättning för att se om granskaren eller CI godtar den.
5. En rättning är inte klar förrän CI är grön och ingen granskningstråd är öppen. Avfärda inte ett larm från code scanning och lös inte ett säkerhetsfynd för att komma dit.

PR:er för funktioner och underhåll riktas mot `main`; det finns ingen mellanliggande `dev`-gren. Håll en PR som Draft medan arbetet pågår. Gör klart implementation, lokal validering, kodgranskning och säkerhetsgranskning innan den markeras redo för granskning. GitHub upprätthåller de granskningar, godkännanden från Code Owners, statuskontroller och reposkydd som är konfigurerade för målgrenen; lägg inte till en egen leverantörsspecifik granskningsgrind. Använd squash-auto-merge enligt `AGENTS.md` när PR:en är redo och låt GitHub vänta in alla krav. Kringgå inte skydd, merga inte för hand, lägg inte till merge-kö och pusha inte direkt till `main`. GitHub tar automatiskt bort mergade PR-grenar. Hittas en defekt efter merge, öppna en ny rättande PR i stället för att skriva om delad historik. Arbeta med en PR i taget.
