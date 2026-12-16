# Story game – roadmap

Dec 14, 2026 · @Leo

## Overzicht

Een Engelstalige story game in de browser. Elk verhaal duurt 30 tot 60 minuten, heeft 3 tot 5 eindes en minstens één shockmoment. Claude schrijft nieuwe verhalen in een vast blauwdruk-formaat, en de app speelt ze af. De app is de motor, de verhalen zijn losse bestanden die je erin zet.

| Onderwerp | Keuze |
| --- | --- |
| Platform | Web-app: speelbaar in de browser, ook op je telefoon |
| Taal | Engels (app en verhalen) |
| Hoe verhalen ontstaan | Vooraf geschreven door Claude, in de chat of in Claude Code; niet live in de app |
| Snelheid | Een nieuw verhaal toevoegen moet met één opdracht kunnen (fase 6) |
| Lengte | 30–60 minuten, 3–5 eindes |
| Genres | Alles: drama, horror-light, avontuur/fantasy, mysterie. Altijd minstens één shock, zoals een verlies |
| Mechanics | Per verhaal gekozen: getimede keuzes, minigames, verborgen stats, items, relaties. Elk is een losse module die een verhaal aan- of uitzet |
| Audio | Sfeermuziek, geluidseffecten en voice-over |
| Art | Getekende 2D-personages met expressies en idle-beweging (ademen, knipperen), op getekende achtergronden met bewegende sfeer-effecten uit code. Waar de tekeningen vandaan komen, wordt gekozen in fase 4 |

**Nog open:** de art-methode (fase 4), de voice-over-methode (fase 5), een werktitel voor de game, en waar je hem publiceert (fase 9).

## Zo gebruik je deze roadmap

Je werkt mijlpaal voor mijlpaal: prompt erin, Claude Code bouwt, jij test, en pas door als alles klopt. Elke fase hieronder heeft een doel, een kant-en-klare prompt en een testlijstje.

1. Open het project in VS Code en start Claude Code.
2. Plak de prompt van de volgende mijlpaal. Neem per sessie één mijlpaal.
3. Loop het testlijstje af in de browser. Werkt iets niet, beschrijf dan wat je ziet en plak de foutmelding uit de browserconsole (F12 → Console).
4. Alles werkt? Laat Claude Code committen met een duidelijke boodschap (bijv. `fase 1: story engine kern`). Zo kun je altijd terug.
5. Vink de mijlpaal af in je kopie van deze roadmap.

**Tip:** zet deze roadmap als `ROADMAP.md` in je repo. De prompts verwijzen ernaar, dus Claude Code kan de details zelf opzoeken. `CLAUDE.md` (gemaakt in fase 0) leest Claude Code bij elke sessie automatisch; daar staan de vaste projectregels in.

**Wat jij doet:** testen, spelen en smaakkeuzes maken (art, stemmen, welk verhaal). De rest staat in de prompts.

## Techstack en architectuur

De game wordt een lichte web-app zonder game-engine: Vite + TypeScript, HTML/CSS voor de schermen en canvas voor effecten. TypeScript is JavaScript met types; het leest voor jou ongeveer als JS met een vleugje C#, en het vangt fouten in verhaalbestanden vroeg af.

| Onderdeel | Keuze | Waarom |
| --- | --- | --- |
| Bouwtool | Vite | Snel, simpel, standaard voor web-apps |
| Taal | TypeScript | Fouten in het verhaalformaat vallen meteen op |
| Weergave | HTML/CSS + canvas | Genoeg voor 2D-scenes, tekst en effecten |
| Audio | howler.js | Muziek crossfaden, effecten, werkt ook op telefoons |
| Opslaan | localStorage | Voortgang en verzamelde eindes blijven in de browser bewaard |
| Hosting | GitHub Pages, later ook itch.io | Gratis; itch.io is waar spelers browsergames zoeken |

De engine kent geen enkel verhaal. Alles wat specifiek is voor een verhaal staat in de verhaalmap. Daardoor is een nieuw verhaal toevoegen alleen een nieuwe map neerzetten.

```text
story-game/
  CLAUDE.md            vaste regels voor Claude Code
  ROADMAP.md           deze roadmap
  src/
    engine/            scenes, keuzes, condities, state
    modules/           timer, minigames, stats, inventory, relaties
    ui/                menu, tekstvak, keuzeknoppen, overgangen
    audio/             muziek, effecten, voice-over
    save/              opslaan, laden, verzamelde eindes
  stories/
    test-story/
      story.json       het verhaal (blauwdruk)
      assets.json      lijst van benodigde art en audio
      art/
      audio/
  tools/
    validate-story.ts  controleert een verhaal op fouten
    story-stats.ts     speeltijd, eindes, bereikbaarheid
  .claude/commands/
    new-story.md       de opdracht die een nieuw verhaal maakt
```

## Blauwdruk-formaat voor verhalen

Elk verhaal is één `story.json` met scenes en keuzes, plus een `assets.json` met de art en audio die het nodig heeft. Omdat de app dit formaat al volledig snapt, hoeft Claude alleen het bestand te schrijven.

```json
{
  "id": "the-lighthouse",
  "title": "The Lighthouse",
  "genres": ["mystery", "drama"],
  "estimatedMinutes": 40,
  "modules": ["timer", "stats"],
  "state": { "stats": { "courage": 0, "trust": 0 }, "flags": [] },
  "characters": {
    "narrator": { "name": "", "voice": "narrator-calm" },
    "mara": { "name": "Mara", "color": "#e8b04a", "voice": "female-warm" }
  },
  "start": "s001",
  "scenes": {
    "s001": {
      "background": "bg_shore_night",
      "music": "calm_sea",
      "lines": [
        { "speaker": "narrator", "text": "The light hasn't turned for three nights." },
        { "speaker": "mara", "text": "Someone has to go up there.", "mood": "worried" }
      ],
      "choices": [
        { "text": "Go alone.", "next": "s002", "effects": { "courage": 1 } },
        { "text": "Ask Mara to come.", "next": "s003", "effects": { "trust": 1 } },
        { "text": "Use the old key.", "next": "s004", "requires": { "flag": "has_key" } }
      ]
    },
    "s040": {
      "type": "timed",
      "seconds": 8,
      "onTimeout": "s042",
      "lines": [{ "speaker": "narrator", "text": "The stairs give way beneath her." }],
      "choices": [
        { "text": "Grab her hand.", "next": "s041" },
        { "text": "Grab the railing.", "next": "s043" }
      ]
    },
    "e01": { "ending": { "id": "keeper", "title": "The New Keeper", "tone": "bittersweet" } }
  }
}
```

**Wat het formaat kan:**

- `effects` en `requires`: stats en flags aanpassen, en keuzes alleen tonen als iets klopt (bijv. `courage >= 2` of een item hebben).
- `type`: `"timed"` voor een keuze onder tijdsdruk, `"minigame"` voor een minigame met `onWin` en `onLose`.
- `next` kan ook een lijst condities zijn ("als trust ≥ 3 ga naar s050, anders s051"), zodat eerdere keuzes later terugkomen.
- `mood` per regel kiest de gezichtsuitdrukking van het personage, als de art die heeft.
- Ontbrekende art of audio breekt niets: de app toont dan een nette placeholder. Zo kun je een verhaal spelen voordat de art klaar is.

**Lagen:** elke scene wordt opgebouwd uit losse lagen, dus een handvol tekeningen geeft honderden verschillende shots.

1. **Achtergrond** van de plek, in 2 of 3 lagen die licht meebewegen.
2. **Personages** los, met doorzichtige achtergrond, elke expressie een eigen plaatje, en links, midden of rechts te plaatsen.
3. **Effecten uit code:** regen, mist, licht, bliksem, deeltjes.
4. **Kleur en camera uit code:** nacht, storm of alarmlicht over dezelfde achtergrond, en langzaam inzoomen of schuiven.

Geen echte animaties zoals rennen of vallen: personages ademen, knipperen en wisselen van expressie, en grote momenten krijgen een volledige illustratie met camerabeweging en effecten.

**Plaatjesbudget per verhaal (richtlijn):**

| Wat | Aantal |
| --- | --- |
| 3 hoofdpersonages × 6 expressies plus een knipperversie | \~21 |
| 4–6 bijpersonages × 2–3 expressies (weinig regels) | \~12–15 |
| Achtergronden, inclusief varianten van dezelfde plek (dag/nacht, binnen/buiten) | \~15–20 |
| Grote momenten als volledige illustratie (bijv. het shockmoment) | 2–4 |
| **Totaal** | **\~50–60** |

Achtergronden dragen de sfeer, dus daar zit de meeste ruimte. Het budget is een richtlijn: de brief kan per verhaal meer of minder vragen, en de validator waarschuwt bij een plek of personage zonder plaatje.

**Hoe een verhaal ontstaat (vanaf fase 6):**

1. Jij geeft een brief van 1 tot 3 zinnen, bijv. "mysterie op een vuurtoren, de zus van de speler sterft halverwege".
2. Claude maakt een outline: personages, de grote keuzes, de eindes en het shockmoment. Jij keurt goed of stuurt bij.
3. Claude schrijft `story.json` en `assets.json`.
4. De validator controleert het bestand automatisch.
5. Art en audio worden gemaakt of gekozen volgens de lijst.
6. Jij speelt het verhaal en geeft feedback.

## Fases en mijlpalen

Na fase 2 heb je al een speelbaar verhaal. Na fase 6 kost een nieuw verhaal je nog maar 1 tot 3 uur, inclusief testen. De uren per fase zijn ruwe schattingen voor jou met Claude Code.

### Fase 0 — Project opzetten (1–2 uur)

**Doel:** een leeg project dat online staat.

```text
Maak een nieuw web-project met Vite en TypeScript voor een interactieve story game. De speler ziet alles in het Engels. Zet de mappenstructuur op zoals in ROADMAP.md (sectie Techstack en architectuur). Maak een CLAUDE.md met deze vaste regels:
- De engine (src/) bevat nooit verhaal-specifieke code; alles over een verhaal staat in stories/<id>/.
- Verhalen volgen het blauwdruk-formaat in ROADMAP.md.
- Elke nieuwe feature krijgt een scene in stories/test-story om hem te testen.
- Ontbrekende art of audio mag de game nooit laten crashen.
- Leg kort uit wat je gebouwd hebt en hoe ik het test.
Zet automatische deploy naar GitHub Pages op met GitHub Actions. De homepage toont voorlopig alleen de titel "Story Game".
```

- [ ] `npm run dev` opent de pagina lokaal
- [ ] Het project staat op GitHub
- [ ] De GitHub Pages-link werkt, ook op je telefoon

### Fase 1 — De story engine (3–5 uur)

**Doel:** een verhaal uit JSON spelen, van begin tot einde, nog zonder mooie vormgeving.

```text
Bouw de story engine volgens het blauwdruk-formaat in ROADMAP.md (sectie Blauwdruk-formaat). De engine moet:
- story.json laden en valideren met TypeScript-types
- regels één voor één tonen (klik of spatie voor de volgende)
- keuzes tonen, effects toepassen op stats en flags, en keuzes met requires verbergen als niet aan de voorwaarde is voldaan
- next ondersteunen als vaste scene én als lijst met condities
- bij een ending een eindscherm tonen met de titel van het einde en een knop "Play again"
Schrijf stories/test-story/story.json: 12 scenes, een keuze met effect, een keuze met requires, een conditionele next en 2 eindes. Nog geen styling, functie eerst.
```

- [ ] Je kunt het testverhaal uitspelen naar beide eindes
- [ ] De keuze met `requires` verschijnt alleen als de voorwaarde klopt
- [ ] De conditionele `next` stuurt je echt een andere kant op
- [ ] Een typfout in de JSON geeft een duidelijke foutmelding in plaats van een wit scherm

### Fase 2 — Presentatie en speelgevoel (4–8 uur)

**Doel:** het voelt als een game in plaats van een webpagina.

```text
Bouw fase 2: de presentatie, als visual novel. Laat src/engine/ (runner, conditions, registry) zoveel mogelijk ongemoeid; vervang de kale player in src/ui/. Sfeer: donker, filmisch, rustig. Bouw:

1. Een gelaagd scherm (zie ROADMAP.md, sectie Blauwdruk-formaat, "Lagen"):
   - achtergrondlaag (scene.background); zolang er geen art is een nette placeholder: een kleurverloop met de naam van de achtergrond klein in de hoek
   - personagelaag met plekken links, midden en rechts; een personage komt in beeld als hij voor het eerst spreekt en blijft staan tot de scene wisselt. Placeholder: een zacht silhouet in de kleur van het personage, met naam en huidige mood klein eronder, zodat fase 4 alleen plaatjes hoeft in te wisselen
   - wie praat is iets lichter en groter, wie luistert iets donkerder
   - een lege effectenlaag bovenop (voor regen, mist en licht in fase 4)
   - het tekstvak onderin over het beeld heen
2. Tekst: typewriter-effect; een klik of spatie maakt de regel meteen af, nog een klik gaat door. Naam van de spreker in zijn kleur; de verteller zonder naam, in cursief
3. Keuzes die rustig infaden; fade-overgangen tussen scenes
4. Hoofdmenu (Continue, Stories, Settings) en een bibliotheekscherm met alle verhalen uit listStoryIds(): titel, genres, geschatte speeltijd
5. Settings: tekstsnelheid, lettergrootte, volume (voor later). Opgeslagen in localStorage
6. Automatisch opslaan per verhaal bij elke scene: sceneId, stats, flags (een Set, dus omzetten naar array) en de module-state. Sla een versienummer mee op, zodat oude saves later niet stuk gaan. Continue in het menu gaat verder waar je was
7. Een layout die op een telefoon net zo goed werkt als op een pc (staand en liggend)
8. Houd de dev-regel met scene, stats en flags, maar dan als klein uitklapbaar paneel dat alleen in dev zichtbaar is

Breid stories/test-story uit zodat 2 personages tegelijk in beeld staan en een scene een achtergrond heeft. Geen echte animaties zoals rennen; alleen fades, licht in- en uitbewegen en de highlight van wie praat.
```

- [ ] Het typewriter-effect werkt en is over te slaan
- [ ] Browser sluiten en heropenen, dan Continue: je zit weer in dezelfde scene
- [ ] Op je telefoon is alles leesbaar en klikbaar
- [ ] Het voelt rustig en niet als een formulier

### Fase 3 — Modules (5–10 uur)

**Doel:** alle extra mechanics bestaan als losse modules, en een verhaal zet aan wat het nodig heeft.

```text
Bouw fase 3: de modules in src/modules/. Een verhaal zet ze aan via "modules" in story.json. Effects en voorwaarden registreren ze via de bestaande registry.

Eerst de basis: een manier waarop modules ook in de player kunnen inhaken (bijv. een eigen scene-type afhandelen, iets in de HUD tonen, state opslaan), zodat player.ts niet volloopt met if-jes per module. Module-state gaat in GameState.modules en komt vanzelf mee in de save.

Dan de modules:
- timer: scenes met type "timed" en "seconds"; een balk die leegloopt, het scherm pulseert licht, en bij 0 volgt onTimeout. Een setting "Relaxed timers" verdubbelt de tijd
- inventory: items krijgen en verliezen via effects (addItems, removeItems), een voorwaarde { "item": "key" }, en een klein inventory-icoon in de HUD als de module aanstaat
- relationships: per personage een waarde die effects kunnen aanpassen, een voorwaarde op die waarde, en lines met een eigen requires, zodat een personage iets anders zegt afhankelijk van de relatie
- minigames: een scene met type "minigame" start een minigame met onWin en onLose. Maak er twee: "quicktime" (op tijd op de juiste knop tikken) en "sequence" (een volgorde onthouden en nadoen)
Hidden stats en flags bestaan al in de engine; daar hoeft niets bij.

Breid stories/test-story uit met een scene per module, en laat de dev-paneel de module-state tonen.
```

- [ ] De timer loopt af en kiest het juiste vervolg bij 0
- [ ] "Relaxed timers" verdubbelt de tijd
- [ ] Een item oppakken opent later een nieuwe keuze
- [ ] Beide minigames zijn te winnen én te verliezen, en elk leidt naar een ander vervolg
- [ ] Een verhaal zonder modules ziet geen enkel module-icoon

### Fase 4 — Getekende personages en achtergronden (5–9 uur)

**Doel:** getekende personages die leven zonder echte animatie, en kiezen waar de tekeningen vandaan komen. Zoals in een visual novel: per personage een paar losse tekeningen met transparante achtergrond (neutraal, blij, verdrietig, bang, boos, plus een versie met de ogen dicht). De code laat ze leven: licht ademen, knipperen, een beetje wiegen, en een zachte overgang bij een andere emotie. Achtergronden bestaan uit 2 of 3 lagen die licht bewegen, met regen, mist, licht en deeltjes uit code erover. De tekeningen dragen de emotie, de code de sfeer.

| Bron | Hoe | Plus | Min |
| --- | --- | --- | --- |
| A. Visual novel-assetpacks | Personages met expressies en achtergronden, bijv. op itch.io (zoek op "visual novel sprites" en "visual novel backgrounds"); vaak gratis of goedkoop | Precies voor dit soort game gemaakt, met expressies; binnen een pack één stijl | Beperkt aantal personages per stijl; verhalen moeten passen bij wat er is; licentie checken |
| B. AI-afbeeldingen | Een image-generator met een vaste stijlbeschrijving per game en per personage | Elk personage en elke plek die een verhaal nodig heeft | Hetzelfde gezicht in 5 expressies consistent houden is lastig; vaak betaald; achtergrond rond personages moet weg |
| C. Mix | Personages uit packs, achtergronden via AI (daar valt een klein verschil in stijl minder op) | Consistente personages, en toch elke plek die je wilt | Je moet de stijl van de achtergronden afstemmen op het pack |

```text
Bouw het systeem voor getekende personages en achtergronden:
- Personages: in story.json per personage een map met expressies (neutral, happy, sad, scared, angry, plus een blink-versie). "mood" per line kiest de expressie, met een zachte crossfade
- Idle-beweging in code: ademen (heel licht verticaal schalen van het bovenlichaam, 3-4 seconden per ademhaling), willekeurig knipperen elke 2-6 seconden, een klein beetje wiegen, en een kleine sprong of trilling bij schrik. Niet meer dan dat: het moet rustig blijven
- Posities: links, midden, rechts, met in- en uitlopen; wie praat is iets lichter, wie luistert iets donkerder
- Achtergronden: 2-3 lagen (lucht, midden, voorgrond) die licht meebewegen met de muis of de telefoon, plus de effecten uit code (regen, mist, licht, deeltjes, bliksem) als losse laag erover
- Een testpagina (alleen in dev mode) met 1 scene uit test-story in twee versies: met de assets in public/test/packs/ en met die in public/test/ai/. Met 1 en 2 wissel je, met 3 schakel je de idle-beweging uit om het verschil te zien
```

**Eenmalige setup: de lokale plaatjesgenerator (1–2 uur).** Je pc heeft een videokaart met 12 GB, dus plaatjes kunnen gratis op je eigen pc gemaakt worden, en Claude Code kan dat zelf aansturen. Installeer eerst zelf ComfyUI (de Windows-versie met NVIDIA-ondersteuning) en download een model dat goed is in getekende 2D-illustraties.

```text
Koppel het project aan mijn lokale ComfyUI (via de API op localhost):
- tools/generate-art.ts stuurt een prompt plus stijlbeschrijving naar ComfyUI en slaat het resultaat op met de juiste bestandsnaam
- Personages: eerst één basisplaatje, dat daarna als referentie dient voor alle expressies en de knipperversie, zodat het gezicht hetzelfde blijft
- Achtergronden weghalen bij personages met een gratis lokale bibliotheek; bijsnijden en schalen
- De stijlbeschrijving (stijl, kleuren, lijnen) staat als preset in tools/art/styles.json en gaat mee in elke prompt; een verhaal kiest zijn preset met "artStyle" (zonder: vn-clean)
Maak als test 1 personage in 3 expressies en 2 achtergronden voor test-story.
```

Zoek eerst zelf een visual novel-pack met 2 of 3 personages en een paar achtergronden, en laat voor B de lokale generator (hierboven) één personage in 3 expressies maken. Dit is het enige moment waarop je zelf plaatjes beoordeelt: je kiest de stijl.

- [ ] Je voelt iets bij een personage dat alleen ademt en knippert
- [ ] Je hebt gekozen: A, B of C
- [ ] Bij A of C: de licentie staat gebruik toe, en de bron staat in `credits.md`
- [x] Gekozen na de stijltest: anime, met drie presets (vn-clean standaard, cinematic, dark) in `tools/art/styles.json`, beschreven in `CLAUDE.md`

### Fase 5 — Audio en voice-over (4–8 uur)

**Doel:** muziek, geluidseffecten en stemmen, allemaal per scene aan te sturen vanuit `story.json`.

Muziek en effecten haal je uit gratis bibliotheken zoals Freesound en OpenGameArt; check de licentie (CC0 is het makkelijkst). Voor voice-over test je twee routes:

- **Browser-stem (Web Speech API):** gratis en meteen werkend, maar klinkt robotisch en verschilt per apparaat.
- **Vooraf gegenereerde mp3's via een text-to-speech-dienst:** klinkt veel beter. Je genereert ze één keer per verhaal, dus de kosten blijven per verhaal hangen, niet per speler. Vaak betaald boven een gratis limiet.

```text
Bouw de audio-laag met howler.js:
- Muziek per scene via "music" in story.json, met crossfade bij een wissel; dezelfde track loopt door zonder herstart
- Geluidseffecten via "sfx" op een line of scene
- Voice-over: elke line kan een audiobestand hebben (audio/voice/<sceneId>_<lineIndex>.mp3). Bestaat dat niet, gebruik dan de Web Speech API met de stem uit characters (fallback), of niets als voice uitstaat
- Settings: aparte volumes voor muziek, effecten en stemmen, en voice-over aan/uit
- Een script tools/generate-voices.ts dat alle lines van een verhaal naar een TTS-dienst stuurt en de mp3's opslaat. Laat de dienst instelbaar via een .env-bestand en zet .env in .gitignore
Test met test-story.
```

- [ ] Muziek crossfadet netjes tussen scenes
- [ ] Voice-over werkt met de browser-stem
- [ ] Je hebt 5 regels met een TTS-dienst gegenereerd en het verschil gehoord
- [ ] Je hebt gekozen: browser-stem, TTS-dienst, of alleen voice-over voor de verteller
- [ ] Je API-sleutel staat niet op GitHub

### Fase 6 — De verhalenfabriek (4–6 uur)

**Doel:** een nieuw verhaal met één opdracht maken, controleren en toevoegen. Dit is de fase die het snel maakt.

```text
Bouw de verhalenfabriek:
1. tools/validate-story.ts: controleert een story.json op schema-fouten, scenes die niet bereikbaar zijn, doodlopende scenes, eindes die niet te halen zijn, verwijzingen naar niet-bestaande scenes of items, en ontbrekende assets. Duidelijke output in het Engels of Nederlands.
2. tools/story-stats.ts: geschatte speeltijd (200 woorden per minuut plus 10 seconden per keuze), aantal keuzes, aantal eindes, de kortste en langste route, en de langste stuk tekst zonder keuze.
3. Dev mode in de game: naar elke scene springen, de huidige stats/flags/items zien en aanpassen, een einde direct testen.
4. .claude/commands/new-story.md: een Claude Code-command dat met een korte brief een nieuw verhaal maakt. Stappen in het command: (a) een outline maken met personages, grote keuzes, eindes en het shockmoment, en op mijn akkoord wachten; (b) story.json en assets.json schrijven volgens het blauwdruk-formaat en de richtlijnen in ROADMAP.md (sectie Richtlijnen voor verhaalkwaliteit); (c) de validator en story-stats draaien en alles fixen; (d) voice-over genereren als ik dat wil; (e) het verhaal toevoegen aan de bibliotheek.
5. In assets.json staat per afbeelding een beschrijving en een kant-en-klare prompt in de stijl-preset van het verhaal ("artStyle"), volgens het plaatjesbudget in ROADMAP.md.
6. Automatische art: na het schrijven maakt het command alle plaatjes met tools/generate-art.ts en ComfyUI, zonder ze aan mij te tonen. Bekijk elk plaatje zelf: past het bij de stijl, lijkt het personage op zijn referentie, zijn er fouten zoals verkeerde handen of halve gezichten? Afgekeurd = opnieuw, maximaal 3 pogingen; daarna de beste nemen en het in een rapport zetten.
7. In de game een knop "Regenerate this image" (alleen als ik hem aanzet in de instellingen), die het huidige plaatje opnieuw laat maken.
8. Een blinde modus voor /new-story: geen outline ter goedkeuring, zodat ook het verhaal een verrassing is.
```

- [ ] De validator vindt een fout die je expres in test-story zet
- [ ] `/new-story` met een brief van 2 zinnen levert een outline op en wacht op jouw akkoord
- [ ] Na akkoord staat er een speelbaar verhaal in de bibliotheek, zonder handwerk

### Fase 7 — Het eerste echte verhaal (3–6 uur, inclusief spelen)

**Doel:** een volledig verhaal van 30–60 minuten dat je echt raakt. Dit is de echte test van de hele machine.

```text
/new-story Brief: <jouw 1-3 zinnen>. Genre: <genre>. Gebruik de modules timer en stats. Er moet een verlies in zitten dat de speler pas halverwege ziet aankomen.
```

- [ ] Je hebt het verhaal minstens 2 keer uitgespeeld, met verschillende keuzes
- [ ] Het shockmoment komt aan, en je gaf om het personage voordat het gebeurde
- [ ] Er is geen stuk van meer dan 3 minuten zonder keuze of gebeurtenis
- [ ] Elk einde voelt verdiend door je eerdere keuzes, niet door alleen de laatste knop
- [ ] Je feedback is verwerkt; wat je over het proces leerde staat in `CLAUDE.md`

### Fase 8 — Bibliotheek en afwerking (5–10 uur)

**Doel:** een app waar je graag in rondklikt, met meerdere verhalen en iets om te verzamelen.

```text
Werk de app af:
- Een bibliotheekscherm met een cover per verhaal, genre-labels, geschatte speeltijd en "2/4 endings found"
- Een eindes-overzicht per verhaal: gevonden eindes met titel, niet-gevonden als silhouet met een vage hint
- Achievements over alle verhalen heen (bijv. "Found every ending in a story", "Never missed a timed choice")
- Toegankelijkheid: lettergrootte, auto-play voor tekst, relaxed timers, ondertitels bij voice-over
- Een credits-scherm dat automatisch credits.md toont
- Laadsnelheid: art en audio van een verhaal pas laden als je het start, met een laadscherm
- Een korte intro bij de eerste keer openen
```

- [ ] Je hebt minstens 3 verhalen in de bibliotheek (maak er 2 bij met `/new-story`)
- [ ] De voortgang van eindes en achievements blijft bewaard na herladen
- [ ] De app laadt binnen een paar seconden op je telefoon via 4G

### Fase 9 — Release (2–4 uur)

**Doel:** de game staat online, en mensen kunnen hem spelen en feedback geven.

```text
Maak de game klaar voor release:
- Een build voor itch.io (HTML5-zip) naast de GitHub Pages-versie
- Teksten voor de itch.io-pagina: korte pitch, beschrijving, tags, en 5 screenshot-momenten die ik moet maken
- Een feedbackknop in het menu die naar een simpel formulier of de itch.io-comments linkt
- Een checklist met alles wat ik handmatig moet doen om te publiceren
```

- [ ] De game staat op itch.io en werkt in de browser
- [ ] Iemand anders heeft een verhaal uitgespeeld en feedback gegeven
- [ ] Je hebt besloten: gratis, of "pay what you want"

### Later (optioneel)

- **Live generatie in de app:** een knop "Create a story" die een AI het verhaal laat schrijven. Dit kan pas veilig met een kleine server, want je API-sleutel mag nooit in de browsercode staan. Het kost ook geld per verhaal.
- **Verhalen van spelers:** een editor waarin anderen zelf verhalen in het blauwdruk-formaat maken.
- **Meer talen:** het formaat ondersteunt vertaalde teksten per line.

## Richtlijnen voor verhaalkwaliteit

Een verhaal raakt de speler pas als hij eerst om iemand geeft, en als zijn keuzes echt gevolgen hebben. Deze regels gebruikt het `/new-story`-command bij elk verhaal.

**Structuur**

- Gebruik "vertakken en samenkomen": takken lopen uiteen en komen terug op vaste kernmomenten. Zo blijft een verhaal van 30–60 minuten te schrijven en te testen.
- Richtlijn per verhaal: 60–120 scenes, 8–15 echte keuzes, 3–5 eindes.
- Drie bedrijven: opbouw (gehecht raken), escalatie (het shockmoment), afloop (de gevolgen en het einde).

**Keuzes**

- Elke keuze verandert iets: meteen, later in het verhaal, of in een stat die een einde bepaalt.
- Hooguit 1 of 2 "schijnkeuzes" per verhaal, en alleen als het machteloze gevoel de bedoeling is.
- Een getimede keuze alleen op het spannendste moment, maximaal 2 per verhaal.
- Een minigame alleen als die past bij wat het personage op dat moment doet.

**Het shockmoment**

- Kondig het vroeg subtiel aan (een detail dat pas later betekenis krijgt).
- De speler brengt minstens 10 minuten door met het personage voordat het verlies komt.
- Laat de speler na de shock een keuze maken over hoe hij reageert; dat maakt het persoonlijk.

**Tempo en schrijfstijl (Engels)**

- Om de 2–3 minuten een keuze of een gebeurtenis.
- Korte regels; laten zien in plaats van vertellen; elk personage heeft een eigen manier van praten.
- Geen tak mag saai doorkabbelen: elke route heeft een eigen ontdekking of scene.

**Eindes**

- Een einde wordt bepaald door een patroon van keuzes, niet door alleen de laatste knop.
- Minstens één bitterzoet einde, en geen einde dat voelt als een straf voor "fout" spelen.

**Checklist per verhaal**

- [ ] Validator zonder fouten
- [ ] Speeltijd 30–60 minuten volgens story-stats
- [ ] Shockmoment aanwezig en vooraf aangekondigd
- [ ] Elk einde bereikbaar en verdiend
- [ ] Assets gekozen of gemaakt, met bronnen in `credits.md`
- [ ] Zelf minstens 2 keer uitgespeeld

## Personage-ontwerp

Elk personage moet er zo uitzien dat je al iets over hem of haar voelt voordat er een woord gezegd is, zonder dat het overdreven wordt. Deze regels gebruikt `/new-story` bij het ontwerpen van elk personage.

- **Het uiterlijk vertelt wie iemand is.** Kleding, haar, houding, accessoires en kleuren laten de persoonlijkheid zien. Een gewoon personage is bewust gewoon: dan is "een normaal leven" zijn ding, en is hij nog steeds mooi getekend.
- **Fijn om naar te kijken.** Elk hoofdpersonage heeft een duidelijke vibe: aantrekkelijk, schattig, cozy, stoer, mysterieus, emo. Je wil naar ze kijken.
- **Subtiel, niet over de top.** Iemand die het moeilijk heeft lacht minder vaak, staat anders en kleedt zich anders; hij huilt niet de hele tijd. Elk personage heeft een eigen bereik: bij een stil personage is "blij" een kleine glimlach.
- **Herkenbaar silhouet.** Elk hoofdpersonage is alleen aan zijn vorm al te herkennen (haar, jas, hoed, houding).
- **Een signatuur-detail.** Eén ding dat bij iemand hoort, zoals een sjaal, een ring, oude koptelefoon of een verband om de hand, en dat in het verhaal terugkomt.
- **Een eigen kleurenpalet.** De personages in een verhaal verschillen van elkaar in kleur, en passen samen bij de sfeer van het verhaal.
- **Afwisseling.** Verschillende leeftijden, postuur, stijlen en achtergronden. Bijpersonages zijn eenvoudiger, maar hebben elk één opvallend detail.
- **Inspiratie, geen kopieën.** Het command mag online inspiratie opzoeken (mode, subculturen, tijdperken, beroepen) voor de beschrijving, maar kopieert nooit een bestaand personage.

In `story.json` krijgt elk personage een ontwerpblok dat ook de prompts voor de plaatjes stuurt:

```json
"mara": {
  "name": "Mara",
  "role": "main",
  "vibe": "warm but worn out; the one who stayed behind",
  "admirable": "she never leaves anyone behind, however tired she is",
  "who": "a woman in her late twenties, a lighthouse keeper's daughter",
  "proportion": "broad, strong shoulders and big, capable hands on a short frame",
  "shape": { "form": "square", "where": "her blocky shoulders, the boxy coat and a square jaw" },
  "clothing": [
    "her father's oilskin coat, a size too big, patched at the elbows",
    "a thick fisherman's sweater with the sleeves rolled up",
    "salt-stained canvas trousers",
    "rubber boots with one cracked toe"
  ],
  "signature": "her father's brass keeper's whistle on a cord",
  "contradiction": "a delicate silver hair clip shaped like a swallow, too fine for the rest of her",
  "palette": { "main": "storm blue and oilskin yellow", "accent": "warm brass", "hex": ["#2f4a5a", "#c9a25b", "#e8e1d3"] },
  "posture": "Shoulders slightly forward, as if bracing against wind.",
  "expression_range": "restrained: small tired smiles, worry shows in the eyes, rarely cries",
  "expressions": {
    "neutral": "a steady, tired look",
    "soft_smile": "a small tired smile",
    "worried": "her brows drawn together, eyes searching",
    "shocked": "her eyes wide, mouth open, shoulders pulled up"
  }
}
```

- [ ] Elk hoofdpersonage heeft een vibe, een signatuur-detail en een eigen palet
- [ ] Je zou de hoofdpersonages aan hun silhouet herkennen
- [ ] Geen enkel personage voelt als een karikatuur

### Wat personages aantrekkelijk maakt

Na een eerste test (Nora: netjes, maar te gewoon om je aan te hechten) is de lat hoger gelegd. Character designers noemen steeds dezelfde bouwstenen: silhouet, kleurenpalet en overdrijving, waarbij overdrijving voor het vertellen het belangrijkst is. Lichaamshouding draagt meer emotie dan het gezicht, en kleding vertelt persoonlijkheid, rol en achtergrond voordat iemand iets zegt.

- **Vormtaal.** Kies per personage een hoofdvorm: rond (vriendelijk, zacht, onschuldig), vierkant (stevig, betrouwbaar, koppig) of driehoek (scherp, gevaarlijk, energiek). Die vorm zit in lichaam, haar, kleding en gezicht.
- **Overdrijf de vorm, niet het drama.** Duw proporties en houding: heel lang en dun, breed en zwaar, een grote jas, een opvallend kapsel. De emotie op het gezicht blijft echt en ingehouden, maar het lichaam vertelt het groot.
- **Kleding als verhaal.** Elk outfit beantwoordt: wie is dit, waar komt hij vandaan, wat verbergt hij? Kies 3 of 4 specifieke stukken, met hun staat (versleten, te groot, net gekocht, gerepareerd) en één tegenstrijdigheid (een stoere jas met een kinderlijke button).
- **Eigen silhouet en accentkleur** per hoofdpersonage, verschillend van de anderen in hetzelfde verhaal.
- **Iets om naar te verlangen.** Spelers hechten aan personages die iets hebben wat ze bewonderen: lef, rust, humor, een talent. Geef elk hoofdpersonage zo’n eigenschap, en laat het zien in het ontwerp.
- **Onderzoek per verhaal.** `/new-story` zoekt bij elk verhaal online naar referenties (mode, subculturen, beroepen, populaire personages in hetzelfde genre) en schrijft op welke keuzes hij daarom maakt. Nooit een bestaand personage kopiëren.

### Aantrekkelijke personages (anime-stijl)

Personages mogen aantrekkelijk zijn, en sommige ook wat sexy: aantrekkelijke anime-proporties, outfits die goed zitten en bij het personage passen, zelfverzekerde houdingen. Altijd smaakvol: geen naaktheid, niets expliciets. Niet verplicht: past het niet bij een personage, dan niet. Wie aantrekkelijk of sexy wordt neergezet is altijd 18+ en ziet er ook zo uit. Aantrekkelijk komt uit het gezicht (levendige ogen), een herkenbaar kapsel met een eigen detail, een eigen kleur, een outfit met karakter en duidelijke expressies. Elk hoofdpersonage krijgt in assets.json een korte "appeal" (cute, cool, elegant, flirty, mysterious, …), afwisselend per verhaal. `/new-story` zoekt per verhaal ook populaire visual novels in hetzelfde genre op als inspiratie. De details staan in CLAUDE.md ("Appeal: attractive characters").

### Prompt-opbouw voor personages

Korte prompts geven saaie, gemiddelde personages. Elke personageprompt is daarom lang en specifiek, altijd in deze volgorde, in gewone Engelse zinnen:

1. **Stijl** (vast per verhaal): tekenstijl, lijnen, kleurgebruik.
2. **Wie:** leeftijd, postuur, kapsel, appeal en de overdreven proportie. Volwassenen worden expliciet volwassen genoemd.
3. **Vormtaal:** rond, vierkant of driehoekig, en waar je dat ziet.
4. **Kleding:** 3-4 stukken met hun staat, de signatuur en de tegenstrijdigheid.
5. **Kleur:** hoofdkleur en accentkleur.
6. **Houding en expressie:** lichaamstaal eerst, dan het gezicht.
7. **Kader:** tot de knieën (zo staan personages in het spel), gecentreerd, effen lichtgrijze achtergrond, zodat het uitsnijden schoon blijft.

```text
Ink-drawn graphic novel illustration, bold confident linework, flat colors with heavy black shadows, one strong accent color.
A wiry young mechanic in her early twenties, very tall and lanky with long arms and big hands, slightly hunched as if ducking under low doorways.
Sharp, angular shape language: pointed elbows, a spiky asymmetrical haircut shaved on one side, a narrow face with a sharp chin.
She wears oversized oil-stained overalls rolled down to the waist and tied by the sleeves, a cropped faded band t-shirt, heavy boots with mismatched laces, and a welding mask pushed up on her head. A small hand-knitted cat keychain hangs from her belt loop, the one soft thing about her.
Mostly dusty grey and denim blue, with a bright safety-orange accent on her gloves and laces.
She leans back on one leg with her arms crossed and a wrench in one hand, chin raised, a crooked half-smile that dares you to say something.
Full body, centered, plain white background.
```

Bronnen: [StudioBinder – What is character design](https://www.studiobinder.com/blog/what-is-character-design/), [Shape language in animation (UAL)](https://zhuoxuanliblog.myblog.arts.ac.uk/?p=4), [Creative Bloq – Costumes for character designs](https://www.creativebloq.com/art/character-design/how-to-make-fabulously-fitting-costumes-for-character-designs), [Game Developer – Wishful identification](https://gamedeveloper.com/production/quest-for-the-ideal-self-wishful-identification-in-video-games).

## Risico's en tijdsinschatting

Van fase 0 tot release met 3 verhalen is ongeveer 35–65 uur werk: bij 2 uur per week zo'n 4 tot 8 maanden, bij 10 uur per week zo'n 4 tot 7 weken. Na fase 2 is er al iets speelbaars, dus je ziet snel resultaat.

| Risico | Hoe je het merkt | Wat je dan doet |
| --- | --- | --- |
| De art ziet er goedkoop uit | Bij de art-test in fase 4 raakt niks je | Kies een simpelere, sterkere stijl (silhouetten en licht) in plaats van detail |
| Voice-over kost te veel of klinkt robotisch | Fase 5 | Alleen voice-over voor de verteller, of standaard uit met een knop om aan te zetten |
| Verhalen voelen algemeen | Bij het spelen in fase 7 | Geef een persoonlijkere brief, en keur de outline kritischer voordat het verhaal geschreven wordt |
| Te veel modules en features | Je bouwt dingen die geen verhaal gebruikt | Bouw een nieuwe module pas als een verhaal hem echt nodig heeft |
| Licentieproblemen met assets | Bij release | Zet vanaf dag 1 elke bron met licentie in `credits.md` |
| Motivatie zakt | Je hebt al weken niks geopend | Ga terug naar een kleine winst: nog één verhaal met `/new-story` kost maar een paar uur |

**Beslismomenten:** na fase 4 (art), na fase 5 (stemmen), na fase 7 (is het verhaal goed genoeg om door te gaan?) en in fase 9 (gratis of betaald).
