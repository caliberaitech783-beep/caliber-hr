# HR Pulse test copy on Render

`render.yaml` at the repository root sets up a separate test copy of HR Pulse on Render's free plans:
the website (static site), the API (Node web service) and its own new, empty PostgreSQL database.
The live HR Pulse on Azure is not changed: its database cannot be reached from outside Azure, and no
Telegram bot token is set here, so the live bots keep using Azure.

## Steps (in your own Render account)

1. Sign in at https://dashboard.render.com and connect GitHub (the `caliber-hr` repository).
2. **New › Blueprint**, pick the repository and the branch that holds `render.yaml`, then **Apply**.
   Render asks for the two `sync: false` values; leave them blank the first time.
3. After the first deploy, copy the two addresses Render gives:
   - API: `hr-pulse-test-api` → e.g. `https://hr-pulse-test-api.onrender.com`
   - Website: `hr-pulse-test-web` → e.g. `https://hr-pulse-test-web.onrender.com`
4. Set them (Environment tab of each service), with `https://` and no trailing `/`:
   - `hr-pulse-test-api` › `FRONTEND_ORIGIN` = the website address, then **Save, rebuild and deploy**.
   - `hr-pulse-test-web` › `VITE_HR_API_ORIGIN` = the API address, then **Manual Deploy › Clear build cache & deploy**
     (it is read when the website is built).
5. Check `https://<api>/api/health` shows `"status":"ok"` and `https://<api>/api/ready` shows `"ready"`.

## Sign-in needs Pulse to accept the Render address

The website signs in through `https://pulse.cmll.in/api/integrations/hr/`. On 9 Dec 2026 Pulse accepted
requests only from `https://hrpulse.cmll.in` (a Render address got 403). Until Pulse also allows the
Render website address, the test copy opens but nobody can sign in.

## Limits of the free plans

- The API sleeps after 15 minutes without requests; the first request after that takes about a minute.
- The free database holds 1 GB and Render deletes it 30 days after it was made (upgrade it to keep it).
- The database starts empty: no employees, masters, attendance or payroll from the live HR Pulse.
