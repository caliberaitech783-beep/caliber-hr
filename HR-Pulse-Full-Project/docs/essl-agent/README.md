# eSSL device list → HR Pulse (Biometric Live)

The biometric machines call the eSSL (eTimeTrackLite) server, not HR Pulse. This small program runs on the eSSL server PC and sends eSSL's device list to HR Pulse once a minute. HR Pulse › Dashboard › Serial No. 3, Biometric Live, then shows every machine green (online) or red (offline), site-wise.

It only reads the device list: serial no., the two names and the last ping. It reads no punch and changes nothing in eSSL. Attendance still comes from the .DAT import.

**Not tried on the real eSSL server yet.** The table and column names in the default query (`Devices`, `SerialNumber`, `DeviceFName`, `DeviceSName`, `LastPing`) are what eTimeTrackLite normally uses; step 3 checks them.

## What is needed

- The eSSL database on Microsoft SQL Server. (If it is MS Access or MySQL this script does not work as it is; say so and it will be changed.)
- A SQL login that can read the `Devices` table. Read-only is enough.
- Windows PowerShell 5.1 (already on Windows Server 2016 and later, and Windows 10 / 11).
- The eSSL server PC must reach `https://hr-api-cmll-783.azurewebsites.net` on port 443.

## Steps (about 15 minutes, once)

1. **Set the key in HR Pulse.** In Azure › App Service `hr-api-cmll-783` › Environment variables, add `ESSL_SYNC_KEY` with a long random value (32 characters or more), and save. One way to make a value, in PowerShell:

   ```powershell
   -join ((48..57 + 65..90 + 97..122) | Get-Random -Count 48 | ForEach-Object { [char]$_ })
   ```

2. **Copy the files.** On the eSSL server PC make the folder `C:\HRPulse-eSSL` and copy `Send-EsslDevices.ps1` and `config.sample.json` into it. Rename `config.sample.json` to `config.json` and fill in:
   - `ConnectionString`: the SQL Server, the eSSL database name, and the SQL login and password.
   - `Key`: the same value as `ESSL_SYNC_KEY`.
   - `Url` stays as it is. `Query` stays empty unless step 3 says otherwise.

   Only administrators should be able to open this folder: `config.json` holds a database password and the key.

3. **Try it. Nothing is sent.**

   ```powershell
   powershell -ExecutionPolicy Bypass -File C:\HRPulse-eSSL\Send-EsslDevices.ps1 -Test
   ```

   It must list every machine with its serial no. and "last ping N seconds ago". If it says a column or table is not found, put the right query in `config.json` › `Query`. It must return four columns named `serial`, `name`, `shortName` and `secondsAgo` (seconds since eSSL last heard from the machine, empty if never).

4. **Send once.**

   ```powershell
   powershell -ExecutionPolicy Bypass -File C:\HRPulse-eSSL\Send-EsslDevices.ps1
   ```

   Open `C:\HRPulse-eSSL\agent.log`. The last line must read "Sent 36 devices; 35 matched the Machine Master …". "FAILED: … 401" means the key differs from `ESSL_SYNC_KEY`; "503" means `ESSL_SYNC_KEY` is not set in HR Pulse.

5. **Run it every minute.** In an administrator PowerShell:

   ```powershell
   schtasks /Create /TN "HR Pulse eSSL devices" /SC MINUTE /MO 1 /RU SYSTEM /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\HRPulse-eSSL\Send-EsslDevices.ps1"
   ```

6. **Check in HR Pulse.** Dashboard › Serial No. 3, Biometric Live: within two minutes the sites turn green, orange or red, and the note under the table says "list of N devices, received …".

## What HR Pulse does with it

- A machine is matched to the Machine Master by its serial no. A device eSSL has that the Machine Master does not is listed under "In eSSL but not in HR Pulse's Machine Master"; enter its serial no. against the right machine of its site.
- A machine is online when eSSL heard from it in the last 5 minutes.
- If this program stops sending for 5 minutes, HR Pulse shows "eSSL list not received since …" and judges nothing: no machine turns red and no alert goes because of this link.

## To stop it

```powershell
schtasks /Delete /TN "HR Pulse eSSL devices" /F
```

## The other way: from any PC, reading the eSSL web page

Used when the eSSL database cannot be reached (on 21 Dec 2026 its port 1433 was closed from outside). `Send-EsslWebDevices.ps1` signs in to the eSSL web dashboard as a person does, opens Device Status with Status "All" and reads the table. It works only while that PC is on, signs in with a real eSSL user, and breaks if eSSL changes its page. The program on the eSSL server PC (above) is the dependable setup.

1. Copy `Send-EsslWebDevices.ps1` and `web-config.sample.json` to `C:\HRPulse-eSSL`; rename the sample to `web-config.json` and fill in the eSSL address, the eSSL user name and the key (`ESSL_SYNC_KEY`).
2. Save the eSSL password. It is typed at a prompt and kept encrypted for that Windows user on that PC only:

   ```powershell
   powershell -ExecutionPolicy Bypass -File C:\HRPulse-eSSL\Send-EsslWebDevices.ps1 -SetPassword
   ```

3. Try it (nothing is sent), then send once, then keep it running with `-Loop` from a scheduled task "At log on" of that Windows user (the saved password opens only for that user).

   ```powershell
   powershell -ExecutionPolicy Bypass -File C:\HRPulse-eSSL\Send-EsslWebDevices.ps1 -Test
   ```

What it relies on, as found on 21 Dec 2026: the sign-in page encrypts the password with a key it carries (AES, ECB); eSSL signs a caller out at once unless it presents itself as an ordinary browser; the device table is `WorkerPage.aspx?Location=All&Status=All&Interval=30`, one `tr.ob_gR` / `tr.ob_gRA` a machine. eSSL's own Online / Offline word decides the status; the last ping gives "down since". Its log is `web-agent.log` beside the script.
