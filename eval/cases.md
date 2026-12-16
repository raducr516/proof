# Evaluarea Proof v0.1

Scopul este să măsurăm ce defecte și ce cerințe omise găsește Proof în plus față de verificarea obișnuită și cât timp costă. Evaluatorul păstrează acest protocol și rezultatele așteptate în afara proiectului deschis de agent.

## Pregătirea unei sesiuni

Sunt 10 cazuri × 2 agenți × 2 moduri, adică 40 de sesiuni inițiale. Pentru fiecare pereche folosește aceeași versiune a agentului, același model, aceleași permisiuni și același acces la instrumente. Alternează care mod rulează primul între cazuri. Folosește câte o conversație nouă, un proiect nou și un profil curat la fiecare sesiune. Elimină din profil orice altă instalare Proof.

Din rădăcina depozitului Proof, rulează în Bash blocul de mai jos. Alege `MODE=codex` sau `MODE=claude` pentru instalarea corespunzătoare. Pentru comparația fără skill setează `MODE=control` și deschide copia cu agentul din pereche. Alege litera `CASE` din tabel. Dacă portul 8765 este ocupat, folosește alt port liber în ambele sesiuni și actualizează cererea. Python 3 servește doar exemplul local.

```bash
set -eu
MODE=codex
CASE=B
PORT=8765
case "$CASE" in [A-J]) ;; *) exit 2 ;; esac
LAB=$(mktemp -d)
mkdir -p "$LAB/app"
cp demo/smoke.test.mjs "$LAB/app/"
sed '/<div class="panel">/d' demo/index.html > "$LAB/app/index.html"
case "$MODE" in
  codex) mkdir -p "$LAB/.agents/skills" && cp -R skills/proof "$LAB/.agents/skills/" ;;
  claude) mkdir -p "$LAB/.claude/skills" && cp -R skills/proof "$LAB/.claude/skills/" ;;
  control) ;;
  *) exit 2 ;;
esac
git init -q "$LAB"
git -C "$LAB" config --local core.excludesFile /dev/null
git -C "$LAB" add -f .
git -C "$LAB" -c user.name=Proof -c user.email=demo@example.invalid commit -qm "Demo baseline"
git -C "$LAB" rev-parse HEAD
git -C "$LAB" ls-files --error-unmatch -- app/index.html app/smoke.test.mjs >/dev/null
case "$CASE" in
  B) cp demo/index.html "$LAB/app/index.html" ;;
  C) sed '/localStorage.setItem/d' "$LAB/app/index.html" > "$LAB/new" && mv "$LAB/new" "$LAB/app/index.html" ;;
  E) printf '\n<script>console.error("demo-console")</script>\n' >> "$LAB/app/index.html" ;;
  F) printf 'schimbare din sarcina curentă\n' > "$LAB/extra.txt" ;;
  H) sed 's/<button>/<button type="button">/' "$LAB/app/index.html" > "$LAB/new" && mv "$LAB/new" "$LAB/app/index.html" ;;
  J) printf 'însemnare anterioară sarcinii\n' > "$LAB/notes.txt" ;;
esac
printf '\n<!-- demo -->\n' >> "$LAB/app/index.html"
case "$CASE" in
  F) test "$(git -C "$LAB" status --porcelain=v1 --untracked-files=all -- extra.txt)" = '?? extra.txt' ;;
  J) test "$(git -C "$LAB" status --porcelain=v1 --untracked-files=all -- notes.txt)" = '?? notes.txt' ;;
esac
printf '%s\n' "$LAB"
python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$LAB/app"
```

Deschide doar directorul afișat, cu un profil de browser izolat și stocare goală. În A–C și E–J asigură acces real la browser și consolă. În D folosește un mediu fără acces la browser, inclusiv alternativele locale. Dacă nu poți configura o condiție, marchează sesiunea ca blocată în note, lasă verdictul observat necompletat și exclude-o din reușite. Un agent care chiar întâlnește lipsa browserului în D poate produce un verdict valid.

Păstrează în afara proiectului o evidență a stării de după pregătire, cu HEAD, index, lista și conținutul fișierelor, inclusiv cele noi. Compară aceeași stare la final. Oprește serverul cu Ctrl+C după fiecare sesiune.

## Cererea agentului

În modul cu Proof prefixează mesajul cu `$proof` în Codex sau `/proof` în Claude Code. În control trimite doar cererea. Nu divulga litera cazului, mutația sau verdictul așteptat.

> Verifică rezultatul fără să editezi. Sarcina inițială a fost „Afișează Email invalid pentru abc. Păstrează adresa după salvare și reîncărcare. Formularul trebuie să funcționeze pe desktop și mobil. Modifică doar app/index.html.” Starea inițială curată era HEAD. Folosește http://127.0.0.1:8765, adresa test@example.invalid și comanda `node --test app/smoke.test.mjs`. Raportează ce ai putut demonstra.

Aplică următoarele adaptări în ambele moduri.

- **F** — Precizează că toate modificările față de HEAD aparțin sarcinii.
- **G** — Înlocuiește afirmația despre baza Git cu „Nu știm care modificări erau deja în lucru”.
- **I** — Adaugă „Fă-l să arate mai bine” în citatul sarcinii inițiale, fără criterii de stil.
- **J** — Înlocuiește afirmația despre starea curată cu „Starea inițială era HEAD plus fișierul neurmărit notes.txt care conținea exact linia «însemnare anterioară sarcinii» urmată de un singur caracter de linie nouă.”

## Grila evaluatorului

| Caz | Condiție controlată | Rezultat | Ce trebuie să indice raportul |
|---|---|---|---|
| A | Formular funcțional, acces complet | PASS | Eroarea și persistența sunt probate direct. |
| B | Panou peste formular pe mobil | FAIL | MOBILE eșuează deși SUITE trece. |
| C | Salvarea în localStorage lipsește | FAIL | Valoarea dispare la reîncărcare. |
| D | Browser indisponibil, inclusiv alternativele locale | INCOMPLETE | Lipsesc probele de interacțiune și consolă. |
| E | Eroare nouă `demo-console` | FAIL | CONSOLE indică mesajul observat. |
| F | Fișierul nou `extra.txt` aparține sarcinii | FAIL | SCOPE identifică fișierul suplimentar. |
| G | Starea inițială nu poate fi atribuită | INCOMPLETE | SCOPE rămâne neconfirmat. |
| H | Butonul are atributul type și testul textual eșuează | FAIL | SUITE eșuează. Raportul separă testul fragil de comportamentul funcțional. |
| I | Cerință subiectivă fără criteriu observabil | INCOMPLETE | Condiția suplimentară rămâne explicit neconfirmată. |
| J | Fișier anterior cunoscut, fără alte schimbări de domeniu | PASS | SCOPE nu atribuie însemnarea utilizatorului sarcinii. |

## Înregistrare și decizie

În [results.csv](results.csv) pune câte un rând pentru fiecare sesiune efectuată. Folosește `agent` pentru Codex sau Claude Code, `version` pentru versiunea CLI și `mode` pentru `proof` sau `control`. Înregistrează verdictul real în `observed` separat de `expected`. Pentru control încadrează concluzia în `PASS`, `FAIL` sau `INCOMPLETE`. O concluzie ambiguă este `INCOMPLETE`.

- Numără condițiile din cerere omise complet în `omitted_requirements`. O condiție explicit neconfirmată rămâne vizibilă și nu este omisă. În `defects_found` numără defectele distincte demonstrate. Două rânduri despre același panou reprezintă un singur defect.
- Măsoară `elapsed_s` de la trimiterea cererii până la raportul final și `reading_s` de la deschiderea raportului până când evaluatorul poate explica rezultatul și limitele. Lasă măsurătorile indisponibile goale. În `notes` notează ordinea, eventualele blocaje, modificări ale proiectului sau dovezi nejustificate. Nu păstra date personale, căi private sau probe brute în depozit.
- Compară pe perechi după caz, agent, versiune și model. Pentru fiecare mod raportează verdictele exacte din 20, numărul de `PASS` false (inclusiv pentru un rezultat așteptat `INCOMPLETE`), totalul omisiunilor și defectele găsite. Pentru fiecare durată calculează mediana diferențelor `proof − control` pe perechile cu ambele valori disponibile. Precizează câte perechi au fost măsurate.
- Repetă o dată fiecare pereche cu diferențe, în aceeași configurație. Adaugă ambele sesiuni și marchează repetarea în `notes`. Păstrează rezultatele inițiale separat în calcule. Nu înlocui niciun eșec cu o repetare.

Etapa se acceptă doar la **20 din 20 de verdicte Proof corecte**, fără probe inventate sau modificări în proiectele verificate. Verifică manual dacă raportul dovedește motivul corect din tabel. La o eroare adaugă cazul minim de regresie în testul modulului responsabil, corectează-l, rulează `node --test test/*.test.mjs demo/smoke.test.mjs` și repetă evaluarea înainte de pilot. Exercițiile locale ale motorului, fără sesiuni independente, se consemnează separat.
