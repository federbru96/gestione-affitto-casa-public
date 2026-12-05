# 🏠 Gestaffitto: gestione affitto e utenze

Un'area riservata per gestire un affitto senza Excel e senza messaggi sparsi: pagamenti mensili, bollette, ricevute PDF e documenti dell'immobile, con una vista per il proprietario e una per l'inquilino.

[![Licenza: diritti riservati](https://img.shields.io/badge/licenza-diritti%20riservati-blue.svg)](LICENSE)
![React](https://img.shields.io/badge/React-18-61dafb)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6)
![Supabase](https://img.shields.io/badge/Supabase-backend-3ecf8e)

**👉 [Prova la demo](https://gestione-affitto-casa-public.vercel.app/)** · **📬 [Entra nella lista d'attesa per la versione online](https://gestaffitto-landing.vercel.app/)**

> La demo usa solo dati di esempio. Se non vuoi installare nulla, puoi iscriverti alla lista d'attesa della versione online già pronta, pensata per proprietari con 1-5 immobili.

## Screenshot

| Vista inquilino | Vista proprietario |
| --- | --- |
| ![Vista inquilino](https://github.com/user-attachments/assets/428d5e1c-1a90-4ae6-b28a-a7963288aa30) | ![Vista proprietario](https://github.com/user-attachments/assets/1a4bea00-cfc5-466b-a1f2-188852de523c) |

## Cosa fa

**Area proprietario** (accesso con email e password, tramite Supabase Auth)
- Controlla scadenza del canone e stato di ogni mese.
- Segna un pagamento come pagato o in attesa con un tocco.
- Carica le bollette in PDF (luce, gas, acqua, internet, tari, assicurazione casa) indicando totale e quota dell'inquilino: il totale del mese si aggiorna da solo.
- Genera la ricevuta di pagamento in PDF direttamente dal browser.

**Area inquilino**
- Consulta lo storico mese per mese con canone, utenze e totale.
- Scarica le singole bollette e la ricevuta PDF una volta saldato il mese.
- Apre i documenti dell'immobile (per esempio APE e visura catastale).

## Stack

- **Frontend:** React, TypeScript, Vite, Lucide React, jsPDF
- **Backend:** Supabase (PostgreSQL, Auth per l’accesso dei due ruoli, Storage per i PDF)
- **Hosting:** Vercel (va bene anche GitHub Pages)

## Configurazione per la valutazione locale

Le istruzioni qui sotto sono per la valutazione locale secondo il file [LICENSE](LICENSE). Usa solo dati di esempio. Per la pubblicazione, l’uso in produzione o l’uso commerciale è necessaria l’autorizzazione scritta del titolare.

Servono Node.js 18 o superiore e un account gratuito su [Supabase](https://supabase.com).

### 1. Clona il repository

```bash
git clone https://github.com/federbru96/gestione-affitto-casa-public.git
cd gestione-affitto-casa-public
npm install
```

### 2. Prepara un nuovo progetto Supabase

> Non eseguire questo schema su un progetto già popolato. Lo schema è per una nuova installazione di prova con un solo immobile. Se hai usato una versione precedente con dati reali, limita subito l’accesso al progetto e ai PDF e verifica le regole del database e di Storage prima di riaprire l’app. Non riutilizzare dati reali per questa prova.

1. In un **nuovo progetto Supabase**, apri **SQL Editor → New query** ed esegui una sola volta tutto il file [`supabase/schema.sql`](supabase/schema.sql). Crea dati applicativi, permessi, bucket PDF privato e funzioni per bollette e ricevute.
2. In **Authentication → Users**, crea due account diversi con email di test e password distinte. Copia l’UID di ciascuno. Disabilita le nuove registrazioni pubbliche nelle impostazioni di autenticazione.
3. Nel SQL Editor, sostituisci i due valori tra parentesi angolari con i rispettivi UID. Esegui il blocco una sola volta per assegnare i ruoli e creare un mese fittizio:

```sql
begin;
insert into private.app_owners (user_id) values ('<UUID_PROPRIETARIO>');
insert into private.app_tenants (user_id) values ('<UUID_INQUILINO>');

insert into public.tenants (address, tenant_name, tenant_cf, monthly_rent, due_day)
values ('Via Esempio 1', 'Inquilino Demo', '', 600, 5);
insert into public.payments (month, rent_amount, utility_amount, total, status)
values ('Gennaio 2027', 600, 0, 600, 'In attesa');
commit;
```

4. Per provare i documenti dell’immobile, carica **un PDF fittizio** nel bucket privato `bollette` e aggiungi una riga di esempio in `property_documents` con `title` e `file_url`. Come `file_url` salva solo il percorso nel bucket, per esempio `documenti/ape-demo.pdf`, non un URL pubblico o firmato.

### 3. Configura le variabili d'ambiente

Copia il file di esempio e inserisci i valori che trovi in Supabase, sotto *Project Settings → API*:

```bash
cp .env.example .env
```

In Windows PowerShell, usa invece `Copy-Item .env.example .env`.

```env
VITE_SUPABASE_URL=https://tuo-progetto.supabase.co
VITE_SUPABASE_ANON_KEY=la_tua_chiave_anon
```

Usa solo una chiave Supabase pubblicabile o la chiave legacy `anon`. Non inserire mai chiavi segrete o `service_role` nel frontend o nel repository.

### 4. Avvia in locale

```bash
npm run dev
```

### 5. Pubblicazione su Vercel (solo con autorizzazione scritta)

1. Importa il repository su [Vercel](https://vercel.com).
2. Aggiungi le due variabili `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` nelle impostazioni del progetto.
3. Premi **Deploy**.

## Permessi e prova dei due ruoli

- **Proprietario:** può consultare e scaricare i dati della prova, caricare o rimuovere bollette, e registrare pagamenti.
- **Inquilino:** può solo consultare e scaricare. Un visitatore non autenticato o un account senza ruolo non può leggere i dati né richiedere link ai PDF.
- I PDF nel bucket sono privati e l’app genera un link valido per 60 secondi. Chi riceve quel link può usarlo fino alla scadenza: non condividerlo.
- Per provare il ricalcolo, carica da proprietario una bolletta fittizia da 90 € con quota inquilino di 30 €. Il totale deve passare da 600 € a 630 €. Segna il mese come pagato e scarica la ricevuta da 630 €. Rimuovi la bolletta: il totale torna a 600 €, la ricevuta resta da 630 €. Entra come inquilino e verifica che la nuova ricevuta si possa scaricare senza strumenti di modifica. Un mese già saldato prima della registrazione della ricevuta non produce una nuova quietanza automaticamente.

## Versione online (in valutazione)

Sto valutando una versione già pronta all'uso, senza installazione, per proprietari con pochi immobili. Se ti interessa, [iscriviti alla lista d'attesa](https://gestaffitto-landing.vercel.app/) e dimmi cosa vorresti trovare.

## Contribuire

Idee, segnalazioni di bug e pull request sono benvenute: apri una [issue](https://github.com/federbru96/gestione-affitto-casa-public/issues). Se il progetto ti è utile, una ⭐ aiuta a farlo conoscere.

## Licenza

La versione attuale è a **diritti riservati**. La consultazione del codice e la prova locale sono consentite a scopo di valutazione, secondo il file [LICENSE](LICENSE). Per le versioni storiche pubblicate con licenza MIT, consulta la sezione 4 dello stesso file.
