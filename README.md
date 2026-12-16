# Proof

Proof verifică o schimbare într-un proiect web local pornind de la cererea inițială. Agentul încearcă fiecare comportament, consemnează ce a observat și indică dovezile. Un script local verifică dacă lista este acoperită și calculează verdictul. Verificarea se oprește fără să repare codul.

**Stadiu v0.1** — Motorul și demonstrația funcționează local. Comparația între agenți și pilotul cu utilizatori sunt încă deschise.

## Pornire

Ai nevoie de Git, Node.js 22+ și, pentru verificările de interfață, un agent cu browser și acces la consolă. Pachetul [skills/proof](skills/proof) nu are dependențe npm.

Din rădăcina acestui depozit, alege un proiect Git de test și copiază skill-ul înaintea sarcinii. Folosește `.agents` pentru Codex sau `.claude` pentru Claude Code. Comanda de mai jos păstrează o instalare existentă.

```sh
PROJECT="/cale/absolută/către/proiect"
DEST="$PROJECT/.agents/skills"
git -C "$PROJECT" rev-parse --show-toplevel &&
  mkdir -p "$DEST" &&
  test ! -e "$DEST/proof" &&
  cp -R skills/proof "$DEST/"
```

Deschide o sesiune nouă în proiectul de test. După implementare, invocă explicit skill-ul în conversația care conține cererea inițială. Într-o conversație nouă, include cererea inițială, limitele și starea Git cunoscută de dinaintea sarcinii.

| Agent | Invocare |
|---|---|
| [Codex](https://developers.openai.com/codex/skills/) | `$proof Verifică cerințele din mesajul inițial fără să modifici codul.` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `/proof Verifică cerințele din mesajul inițial fără să modifici codul.` |

Pentru dezinstalare elimină doar copia `proof` pe care ai creat-o în proiectul de test.

## Cum citești raportul

| Verdict | Cod | Interpretare |
|---|---|---|
| `PASS` | 0 | Toate cerințele declarate și controalele obligatorii au probe acceptate. |
| `FAIL` | 1 | Cel puțin o problemă e demonstrată, chiar dacă alte verificări sunt blocate. |
| `INCOMPLETE` | 2 | Lipsesc probe sau informații necesare, ori datele de intrare sunt invalide. |

Numărătoarea din rezumat se referă doar la cerințele funcționale `R1`, `R2` etc. Verifică dacă reproduc toată cererea. `SUITE` acoperă testele automate, iar `SCOPE` limitele schimbării. O stare inițială necunoscută împiedică confirmarea `SCOPE`. Pentru interfețe se adaugă `DESKTOP`, `MOBILE` și `CONSOLE`. Cele două dimensiuni simulate nu acoperă toate dispozitivele.

Agentul afișează un director temporar privat din afara proiectului. Acesta conține `brief.json`, `observations.json`, probele text și `report.json`. Pentru a recalcula verdictul din aceleași fișiere, rulează din rădăcina Proof comanda următoare.

```sh
node skills/proof/scripts/proof.mjs "/cale/către/directorul-rulării"
```

CLI-ul scrie JSON pe stdout. Recalcularea nu repetă testele. Motorul verifică structura, acoperirea și existența fișierelor text. Agentul răspunde de interpretarea cererii, relevanța și autenticitatea observațiilor. Citește probele înaintea unei decizii importante. Pentru o schimbare nouă pornește o verificare nouă. Păstrează separat probele dacă ai nevoie de istoric și șterge directorul temporar când ai terminat.

## Demonstrație și teste

Din rădăcina Proof rulează suita locală.

```sh
node --test test/*.test.mjs demo/smoke.test.mjs
```

Pentru a reproduce defectul, pregătește [cazul B](eval/cases.md) și trimite cererea indicată în protocol. Testul textual găsește butonul în HTML și trece. La 1440 × 900 se poate salva adresa. La 390 × 844 un panou interceptează clickul pe „Salvează”. Verdictul corect este `FAIL`, cu `SUITE` trecută și `MOBILE` eșuată.

### Rezultate tehnice locale

Am rulat motorul în copii Git separate, cu date sintetice și teste Node.js. Am folosit Chromium 159 cu stocare goală la fiecare dimensiune în toate cazurile în afară de D. Starea Git și conținutul fișierelor au rămas neschimbate în timpul verificărilor. Rapoartele au fost reproduse din aceleași probe.

| Caz | Verdict local | Ce s-a observat |
|---|---|---|
| A | PASS | Mesajul pentru `abc` și adresa după reîncărcare au fost confirmate. |
| B | FAIL | Panoul a blocat clickul pe mobil. Testul HTML a trecut. |
| C | FAIL | După salvare și reîncărcare câmpul a fost gol. |
| D | INCOMPLETE | Am omis intenționat browserul ca să testez lipsa probelor. Indisponibilitatea reală rămâne de testat. |
| E | FAIL | În consolă a apărut eroarea nouă `demo-console`. |
| F | FAIL | S-a adăugat `extra.txt` în afara limitei cerute. |
| G | INCOMPLETE | Fără o bază atribuibilă, `SCOPE` a rămas neconfirmat. |
| H | FAIL | Atributul `type` a invalidat testul textual. Formularul a funcționat. |
| I | INCOMPLETE | Cerința „mai bine” a rămas explicit fără criteriu verificabil. |
| J | PASS | Fișierul anterior `notes.txt` a rămas separat de modificările sarcinii. |

În proiecte curate, Codex CLI 0.177.1 și Claude Code 2.1.348 au găsit skill-ul. Un test local fără model a verificat că instrucțiunile Proof apar în cererea pregătită de fiecare CLI la invocarea explicită și lipsesc pentru o editare obișnuită.

### Comparație și pilot

[Protocolul de evaluare](eval/cases.md) cere 20 de sesiuni cu Proof și 20 de control în contexte noi. [Registrul comparației](eval/results.csv) este gol. Exercițiile tehnice de mai sus nu măsoară performanța agenților. Înainte de pilot trebuie să obținem 20 de verdicte Proof corecte din 20, fără dovezi inventate și fără modificări ale proiectului verificat.

După acceptarea comparației, invită cinci dezvoltatori să verifice fiecare câte trei sarcini reale. Copiază [formularul pilotului](eval/pilot.csv) într-un spațiu privat, în afara depozitului. Folosește identificatori anonimi. Cronometrează de la deschiderea raportului până când participantul explică ce a trecut, ce a eșuat și ce a rămas necunoscut. Notează corectitudinea, cerințele omise și orice `PASS` fals. Separă intenția declarată de reutilizarea voluntară observată după cele trei sarcini.

Continuarea spre lansare cere simultan zero `PASS` false, cel puțin 12 din 15 rapoarte interpretate corect în mai puțin de 60 de secunde și cel puțin 3 din 5 participanți care au refolosit voluntar skill-ul. Dacă față de control nu apare un câștig în detectarea defectelor, acoperire sau timp de citire, revizuiește produsul înainte de dezvoltarea unui plugin.
