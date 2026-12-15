# Supabase einrichten (Etappe 4)

Mit Supabase speichert der Geländeplaner Projekte in der Cloud, mit Konten, Rollen und der Bearbeitungssperre. Ohne Supabase läuft die App weiter rein lokal im Browser.

Die Einrichtung dauert etwa 15 Minuten und ist einmalig. Für spätere Etappen kommen nur weitere SQL-Dateien dazu (Schritt 2).

## 1. Projekt anlegen

1. Auf [supabase.com](https://supabase.com) ein kostenloses Konto anlegen und „New project“ wählen.
2. Name: `gelaendeplaner`. Region: **Central EU (Frankfurt)**. Tarif: Free.
3. Das vorgeschlagene Datenbank-Passwort sicher ablegen. Die App braucht es nicht; man braucht es nur für direkte Datenbankzugriffe.

## 2. Datenbank anlegen (SQL)

1. Im Projekt links **SQL Editor** öffnen, „New query“.
2. Den kompletten Inhalt von [`supabase/migrations/20261215000000_projects.sql`](../supabase/migrations/20261215000000_projects.sql) einfügen und **Run** klicken.
3. Erwartet wird „Success. No rows returned“. Unter **Table Editor** gibt es danach die Tabellen `projects`, `project_members`, `project_invites` und `edit_locks`.

Die Datei läuft nur einmal. Spätere Änderungen kommen als neue Dateien in `supabase/migrations/` und werden genauso ausgeführt, in der Reihenfolge ihrer Namen.

## 3. Anmeldung einstellen

1. **Authentication → Sign In / Providers → Email**: Email bleibt eingeschaltet, **„Confirm email“ ausschalten**, speichern.
   Grund: Ohne eigenen Mailserver verschickt Supabase Mails nur an Mitglieder des Supabase-Teams und nur wenige pro Stunde. Die App verschickt deshalb keine E-Mails; ein neues Konto ist sofort nutzbar.
2. **Authentication → URL Configuration → Site URL**: `https://staringer21.github.io/gelaendeplaner/` eintragen. Das ist nur für Mails relevant, schadet aber nicht.

## 4. Adresse und öffentlichen Schlüssel holen

Im Projekt oben **Connect** (oder **Project Settings → API Keys** bzw. **Data API**):

- **Project URL**, z. B. `https://ghalnkoqpuwwaenerbjj.supabase.co`
- **Publishable key** (`sb_publishable_dRKu25bp6G95CySFzDl5xw_GM1ffwtN`) oder, bei älteren Projekten, der **anon public** key

Beide Werte sind öffentlich: Sie stehen später im Code der Webseite. Geschützt sind die Daten durch die Regeln aus Schritt 2. **Niemals** den `secret`- bzw. `service_role`-Schlüssel weitergeben oder eintragen, der umgeht alle Regeln.

## 5. In GitHub eintragen

1. Im Repository **Settings → Secrets and variables → Actions → Reiter „Variables“ → New repository variable**:
   - `SUPABASE_URL` = Project URL
   - `SUPABASE_KEY` = Publishable key
2. **Actions → „Build and deploy“ → Run workflow** (oder beim nächsten Push). Nach ein bis zwei Minuten zeigt die App oben rechts „Anmelden“.

## 6. Lokal entwickeln (optional)

Im Projektordner eine Datei `.env.local` anlegen (wird nicht eingecheckt):

```
VITE_SUPABASE_URL=https://abcdefghijkl.supabase.co
VITE_SUPABASE_KEY=sb_publishable_...
```

Dann `npm run dev`. Ohne diese Datei läuft die App lokal ohne Cloud. Die automatischen Tests brauchen Supabase nicht: Sie nutzen ein Test-Backend im Browser (`VITE_BACKEND=fake`) und prüfen das SQL mit PGlite (`npm run test`).

## Bedienung in der App

- **Anmelden / Konto erstellen:** Knopf oben rechts. Passwort mindestens 8 Zeichen.
- **Cloud-Projekte:** „Projekte …“ → „Neues Cloud-Projekt“ oder bei einem Projekt in diesem Browser „In die Cloud übernehmen“. Wer anlegt oder übernimmt, ist Eigentümer.
- **Bearbeiten:** Cloud-Projekte öffnen sich zum Ansehen. „Bearbeiten starten“ holt die Sperre, „Bearbeiten beenden“ speichert und gibt sie frei. Gespeichert wird automatisch kurz nach jeder Änderung. Die Sperre verfällt zwei Minuten nach dem Schließen des Fensters; Eigentümer können sie mit „Sperre übernehmen“ sofort holen.
- **Mitglieder:** „Mitglieder …“ → Adresse und Rolle eingeben → „Einladen“. Hat die Person schon ein Konto, ist sie sofort Mitglied. Sonst „Link zur App kopieren“ und ihr schicken; sobald sie sich mit genau dieser Adresse registriert, erscheint das Projekt bei ihr.

## Gut zu wissen

- **Pausieren:** Supabase pausiert kostenlose Projekte nach längerer Zeit ohne Nutzung (derzeit eine Woche). Dann zeigt die App „Der Cloud-Server ist nicht erreichbar“; lokale Projekte funktionieren weiter. Im Supabase-Dashboard mit „Restore project“ wieder starten. In der heißen Phase vor dem Festival wird die App ohnehin regelmäßig genutzt.
- **Passwort vergessen:** Ohne Mailversand gibt es keinen Zurücksetzen-Link. Der Supabase-Administrator setzt ein neues Passwort im SQL Editor:

  ```sql
  update auth.users
  set encrypted_password = extensions.crypt('NeuesPasswort123', extensions.gen_salt('bf'))
  where email = 'person@example.org';
  ```

  Danach meldet sich die Person mit dem neuen Passwort an und ändert es unter „Konto“.
- **Sichtbarkeit:** Mitglieder eines Projekts sehen die E-Mail-Adressen der anderen Mitglieder dieses Projekts, sonst nichts.
- **Sicherung:** „Als Datei sichern“ funktioniert auch für Cloud-Projekte und ist vor dem Festival eine gute Idee.
