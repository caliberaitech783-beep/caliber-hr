# Approved leave from a site's leave sheet, paid as working days

Owner, 1 December 2026, with "Leave Details Majri OB Nov-26.xlsx" (35 staff of Majri OB, Employee ID, Leave From Date, to Date, Approved Leave): "make the leave as working ... it should reflect it in roaster and should reflect the salary also", "this are paid leave". Asked, he chose **Pay as working** (every day paid, without Pulse-II's earned leave balance, which starts at zero on 1 Nov 2026 and would have made most of it LWP) and **Already approved** (the sheet is the approval; no HOD → Directors → Regional HR route).

- Employee Master › Leave / OD / Gatepass / VTC › Leave Request › Import Excel › **Import approved leave** (logins that may write leave, not leave-only ones), beside the masters' Bulk import. Reads the site's sheet by heading (EMPLOYEE ID, EMPLOYEE'S NAME, Leave From Date, to Date, Approved Leave, DEPARTMENT, DESIGNATION; SL. No, FORM A NO, D.O.J, FATHER'S NAME are ignored) or the template (Employee ID, Employee name, Site, Leave From Date, To Date, Approved Leave, Reason, Department, Designation). Date cells or 2026-11-02 / 02-11-2026 / 2 Nov 2026; a blank To Date is the From Date. Up to 500 lines, 92 days a leave.
- The server places every line as the OD import does (`POST /api/leave-import`): Employee ID (CMPL = CMLL = leading zeros) among the joined employees and Employee Master lines of the login's sites, a joined employee first; Site when the ID is at two sites; another person's name, LEFT, not a number, bad dates, Approved Leave not equal to the days between the dates, a PENDING / APPROVED leave of the person on overlapping dates, or twice in the file are listed and held. The rest open in `ImportPreview`.
- Apply places the lines again under a lock and saves all or nothing: `leaveRequests` with status **APPROVED**, the person's record id as `employeeId`, `paidAsWorking: 'Yes'`, `importedFrom` / `importedBy` / `importedAt`; no leave type, period or balance. Audit `IMPORT_APPROVED` per leave with the file and line.
- Where it reaches: HR Pulse's roster, Rectification › Final Report and the payslip strip mark the days L (paid). `calendarRegister` now reads leave and OD of an Employee Master line by its own id too (before, only joined employees, so an Employee Master person's leave never reached the Final Report). A day already locked in the Final Report keeps what was locked. Pulse-II's feed (`mis-leave-od.mjs`) sends such a leave with `paid: 'Yes'`, `asWorking: true` and type "Approved leave (paid as working)"; Pulse-II's Final Attendance Roster (caliber-mis `leaveDecision`) marks it L without the leave balance, so Salary Processing pays it.
- `server/approved-leave-import.mjs`, `src/ApprovedLeaveImport.tsx`, `src/leaveExcel.ts`; `server/approved-leave-import.test.mjs` (in the API deploy list), `server/mis-leave-od.test.mjs`, `server/trip-calendar.test.mjs` and `src/ApprovedLeaveImport.test.tsx` check it.

# OD requests: Import and Export Excel

Owner, 1 December 2026: "i need import nad export option" for OD requests.

- Employee Master › Leave / OD / Gatepass / VTC › OD Form: **Export Excel** downloads every OD the page shows (the login's sites, the search and the status filter; up to 10,000) with OD reference, Employee ID, name, company, department, designation, site, duty type, VTC centre, from / to date, place to visit, purpose, authority name, reporting to, status, approval (summary) and the approval steps (Submitted ✓ → HOD ✓ time → Regional HR (waiting)). The list is shown as cards, so Smart Print's toolbar does not reach it; this button is the export.
- **Import Excel** (logins that may write OD, not leave-only ones): Download template gives the headings (Employee ID, Employee name, Site, Duty type, From date, To date, VTC centre / course, Place to visit, Purpose, Authority name, Reporting to, Department, Designation); headings are found by name, other columns are ignored, up to 500 lines. Dates as 2026-12-01, 01-12-2026, 01/12/2026 or 1 Dec 2026 (or Excel dates); a blank To date is the From date.
- The server places every line (`POST /api/od-import`; the browser's details are never trusted): the Employee ID (CMPL = CMLL = leading zeros) among the joined employees and the Employee Master lines of the login's sites, a joined employee first; Site decides when the ID is at two sites; an Employee name that is another person is refused. Name, company, department, designation, site and reporting to come from the person as Apply OD fills them (Department / Designation columns only when Employee Master has none). The request keeps that record's id as `employeeId`, so the roster and Pulse-II read it (`mis-leave-od.mjs`).
- Not importable, listed in the preview with the reason: unknown ID or site, an ID that is not a number, LEFT, bad dates, To before From, no Place to visit / Purpose, VTC without a centre, an OD of the person already there on overlapping dates (not cancelled or rejected) or twice in the file, no OD route (HOD not set in Approval Master › OD). The rest open in the import-with-filter preview (`ImportPreview`); only the lines shown and ticked are sent.
- Import places the lines again, then saves and submits each exactly as Apply OD › Submit for approval (`service.save` + `service.submit`): the normal OD route (HOD → Regional HR), audit CREATE / SUBMIT, never approved by the import. A submit the route refuses (e.g. the site's HR Manager raises OD) leaves a draft in the list with the reason.
- `server/od-import.mjs`, `src/OdImport.tsx`, `src/odExcel.ts`, the OD branch of `Records` in `src/Modules.tsx`; `server/od-import.test.mjs` (in the API deploy list) and `src/OdImport.test.tsx` check it.

# Loan and Advances

Owner, 1 December 2026: "create a form for this" (his HTML Loan, Advances & Salary Advances Tracker): "if salary advance it can be deducted partially in 2 months; in loan case there should be forcloser option and ... he can change the emi for remaining months". Asked, he chose: deduct automatically in HR Pulse's Payroll Processing (not Pulse-II), new EMI with the end month moving, no approval (audit only), salary advance amount typed by HR with no cap.

- Payroll Management › **Loan and Advances** (was an empty landing), for a login with Payroll Management, inside the login's sites. Find the person in Employee Master (CMPL = CMLL = leading zeros; LEFT and an ID on two lines refused), then type, purpose, sanction and issue dates, amount, first deduction month, and: Loan / Advance, instalments and EMI (blank = amount ÷ instalments, the last one what is left); Salary Advance, 1 month or 2 (HR types the first month's part, the rest is the next month).
- **Change EMI** (Loan / Advance): a new EMI from a month after the last recovery, with a reason; months recovered stay, the pending runs at the new EMI, so the end month moves. Kept in `plan` (every change with who and why).
- **Foreclose** (Loan / Advance): the whole pending in one month, by salary deduction (payroll takes it) or cash / bank transfer with a receipt / UTR (recorded at once). Cancel foreclosure until payroll has deducted it; a cash / bank one removes its recovery line.
- **In payroll**: Payroll Processing deducts each loan's due as **Loan / advance recovery** (`deductions.loanRecovery`, only in a month that has some): the month's EMI (or part, or the whole pending from the foreclosure month) less what the month already has, at most the pending. A month payroll did not deduct just moves the end out. Finalize locks the loans, stores `slip.loanRecovery` and writes one 'Payroll' recovery per loan and month (unique). The payslip and its PDF show the line. A payroll recovery is never removed.
- **In Pulse-II's Salary Processing** (owner, 1 Dec 2026: "add loan deduction to Pulse-II salary processing"; asked, he chose: Pulse-II fills its Salary advance / Loan advance boxes from here, read only for a person with a loan; the full due every month, no skipping there; counted recovered at the Director's approval). `GET /api/integrations/mis/loan-dues?month=` (Pulse-II's key) gives every loan's due of the month by employee number with the same rule as payroll (`dueForMonth`), leaving out what Pulse-II itself recorded for that month so its sheet reads the same after approval. `POST /api/integrations/mis/loan-recoveries` {action record / withdraw, run, calcNo, site, month, lines [{number, loanId, amount}]}: record writes one 'Pulse-II salary' recovery per loan and month (unique index; again is "already"; more than the pending is cut and reported; another person's loan, a cancelled loan or nothing pending is skipped with the reason); withdraw takes back what that salary run recorded (the approved sheet opened again). Such a recovery is not removed here. HR Pulse payroll of the same month then deducts nothing more. `server/mis-loan-dues.mjs`; `server/mis-loan-dues.test.mjs` (in the API deploy list). Pulse-II: caliber-mis `server/routes/salary-hr-loans.mjs`, `shared/salary-hr-loans.mjs`.
- **Edit** (owner, 1 Dec 2026: "add edit option for saved loan entries"), with a reason: purpose, sanction / issue dates and remarks always (the issue month never after the first recovery); type, amount, first month and instalments / EMI / salary advance split only while nothing is recovered and no foreclosure is set. A money edit starts the EMI plan again from the first month. After a recovery the money changes only through Change EMI or Foreclose, so an issued payslip still adds up. Audit `EDIT` with the changed fields before / after. The employee is never changed: cancel and add again.
- **Record recovery**: money recovered outside HR Pulse payroll (cash, bank, salary in Pulse-II) by hand, at most the pending; removable with a reason. An entry with nothing recovered can be cancelled with a reason (kept under Show cancelled). Audit kind `loans`: ADD, IMPORT, EDIT, EMI_CHANGE, FORECLOSE, UNDO_FORECLOSE, RECOVER, REMOVE_RECOVERY, CANCEL.
- **Salary Advance over more months** (owner, 1 Dec 2026, for his loan report where every line is a SALARY ADVANCE of 1 to 26 instalments): Recover in 1 month, 2 months (part and rest), or **More months (EMI)**, which runs at its EMI like a loan and can have its EMI changed or be foreclosed. `splitAdvance` (`instalments` ≤ 2) decides; lines saved before keep the split.
- **Import from Excel** (owner, 1 Dec 2026: "add import from excel for old loan entries"; then his `LOAN REPORT WORK FILE` with "make it correct date fetch in salary after processing"). Reads three layouts by heading: the template, the old tracker's Copy as CSV (Emp/Ref, Instalment, Deducted amount, Instalments deducted, Next due), and the **loan report** (Emp ID, Employee Name "NAME - CMPL…", Loan Sanction Date, Loan Type Name, Loan Sanction Amount, No Of Installment, AMOUNT PER MONTH, DEDUCTION START DATE, STATUS, one column per month as a date cell or "Jan-25"; total columns between them and the TOTAL line are skipped).
  - Loan report: each month's deduction before this month becomes an opening recovery (`Opening (import)`, removable like a manual one) with its exact amount; the first month with a deduction is the first deduction month (the sheet's DEDUCTION START DATE was wrong on 41 of 242 lines, noted in the preview); a line with nothing deducted starts the month after its sanction, never before last month, because last month's salary is processed this month. In the 1 Dec 2026 file the last deducted month was Oct-26, so the next deduction is the **Nov 2026 salary**; advances sanctioned in Nov start in Dec.
  - Only lines with a balance are imported (owner's choice): fully recovered (less than ₹1 left is rounding), recovered beyond the amount ("refund or adjust it by hand"), an ID that is not CMPL / CMLL (KSR…), and the same loan already saved (person, type, amount, issue date) or earlier in the file are listed and held. "CMPLCMPL6665" is read as CMPL6665. INACTIVE in the sheet is a note. Another spelling of the name that shares a word with Employee Master's is a note; no word in common is held.
  - The preview (`ImportPreview`) shows each line's pending, next salary month and amount (from `loanSchedule`), end month and note; Apply places the lines again and saves all or nothing, audit `IMPORT` per loan with the file name. Payroll Processing then deducts as for any loan.
- `server/loans-import.mjs` (`POST /api/loans/import`), `src/loanExcel.ts`, `src/LoanImport.tsx`; `server/loans-import.test.mjs` (in the API deploy list), `src/loanExcel.test.ts` and `src/LoanAdvances.test.tsx` check the import.
- `server/loans.mjs` (`/api/loans`, `/api/loans/:id` with an action; tables `hr_loans`, `hr_loan_recoveries` in `attendance-schema.sql`, never in the purge), `readLoanRecovery` / `recordPayrollRecovery` used by `server/payroll.mjs`, `src/LoanAdvances.tsx`; `server/loans.test.mjs` (in the API deploy list), `server/payroll.test.mjs` and `src/LoanAdvances.test.tsx` check it.

# Paid Training Master (drivers and operators)

Owner, 1 December 2026: "create a new master name Paid Training form for drivers and operators".

- Master Configuration › **Paid Training Master** (after Biometric Exception Master), for a login with Master Configuration, inside the login's sites. Find the person in Employee Master by Employee ID or name (CMPL = CMLL = leading zeros), then fill the form: training type (Induction, New vehicle / equipment, Refresher, Safety, Other), vehicle / equipment, trainer, from and to dates, rate per day (₹), remarks.
- The server counts the days (both dates included, at most 90) and the amount (days × rate, to the paisa); what the browser sends for them is ignored. Start at most 92 days back and 31 ahead; rate more than 0, at most ₹10,000.
- Only a driver or an operator is taken (`isDriverOrOperator`, the attendance register's rule, so Driver Trainer / Data Entry OP are staff). Refused: a person who has LEFT, an Employee ID on two Employee Master lines, dates overlapping another active training of the same person.
- A form is never deleted: Cancel asks a reason and keeps it under "Show cancelled". Audit `ADD` / `CANCEL`, kind `paidTrainings`. Payroll (below) adds the active forms to the month's earnings.
- **In payroll** (owner, 1 Dec 2026: "add the paid training amount to payroll"; asked which payroll, the owner chose HR Pulse's Payroll only, not Pulse-II's Salary Processing): Payroll Management › Payroll Processing reads the active forms of the employee number (CMPL = CMLL = leading zeros) that touch the month and adds **Paid training** as an earning: each form's days inside the month × its rate, so a training running into the next month is split by days. Monthly payroll processing lists the forms; the payslip and its PDF show the line with its days. Only in a month that has some (`earnings.paidTraining`), so other slips are unchanged. It is in gross, so it counts toward net, ESIC, employer cost and year to date. Finalize stores it in the slip (`slip.paidTraining`, signed with the earnings): a finalized month never reads the master again, and cancelling a form after that changes nothing. Only joined employees reach this payroll; drivers paid in Pulse-II do not get it there. `trainingForMonth` / `readPaidTraining` in `server/payroll.mjs`; `server/payroll.test.mjs` and `src/PayrollProcessing.test.tsx` check it.
- `server/paid-training.mjs` (`/api/paid-trainings`, table `hr_paid_trainings` in `attendance-schema.sql`, never in the purge), `src/PaidTrainingMaster.tsx`; `server/paid-training.test.mjs` (in the API deploy list) and `src/PaidTrainingMaster.test.tsx` check it.

# Mess Master in Master Configuration

Owner, 1 December 2026: "create a MESS Master in masters" (with the "3. Site-wise mess deduction master" table of Salary Scheme Master).

- Master Configuration › **Mess Master** (after Working Hour Master) shows the site-wise food (mess) deduction master: site, company, Camp / Non-Camp, HPC (8 hrs) / Fixed (12 hrs), deduction, food, remark, the mess-plan sites (Jayant, Dudhichua: ₹113 / ₹150 per day, ₹500 per month, or no mess) and Sasti OB's special-approval rates. Every heading sorts; Smart Print finds the tables.
- Editable (owner, 1 Dec 2026: "make mess master editable"; asked whether a Director must approve, he chose "Save directly"). A head office login (Master Configuration and every HR site) presses **Edit**, changes sites, rules and mess plans, and **Save Mess Master** applies at once; site logins read only. Every save writes audit `SET_MESS_MASTER` with the master before and after; a version stops two people saving over each other (409).
- One saved copy on the server (`hr_mess_master`, one line, `server/schema.sql`; never purge it), `GET` / `POST /api/mess-master`. Every login gets it with its configuration (`/api/config` `messMaster`), and `applyMessMaster` in `src/salaryCalc.ts` replaces `DEFAULT_MESS_SITES` / `MESS_PLANS` in place, so the joining form's Food (Mess) Deduction, Mess Plan, Special Approval (food) and the salary preview use it. While nothing is saved, `messMaster` is null and the website's starting master is used.
- Joining forms store references, so a save may not break them: a saved Mess Plan code (D113, D150, M500, NO…) is never removed (rates can change; new plans get P1, P2…), and at a saved site the number of Fixed-rate rules with a rate (Special Approval SP0, SP1… by place) may not go down. A saved site keeps its name on the screen (forms store the site name).
- Mess rates left Salary Scheme › Update New Salary Scheme: those proposals were kept in one browser only. A proposal's old `sites` is ignored. Never add a second place to edit mess rates.
- **Download Excel** (owner, 1 Dec 2026), for every login that opens Mess Master: `Mess-Master-<date>.xlsx` with the master on screen (sheet "Mess Master": every line, with "Deduction for the paid days"; sheet "Mess Plans"). Paid days are the yellow cell B2 (26); the formula is the salary rule (per day = ROUND(rate × paid days), per month = fixed, no rate = 0) and Excel recalculates on open. It names who last changed the master. `src/messMasterExcel.ts`; `src/messMasterExcel.test.ts` checks it.
- **Import Excel** (owner, 1 Dec 2026), head office only, beside Download Excel: reads the Download Excel layout (columns by heading; sheet "Mess Master", and "Mess Plans" when present). The lines of a site in the file become its rules in file order; a site or plan the file does not name is kept, never removed; a new site (with its company) or plan code is added. Display names (Dudhichua, Dhoptala OB 2nd) find the saved site. Paid days, "Applies to" and the deduction column are not read. One unreadable line stops the import with its row (skipping it would drop a rule). Nothing is saved: the file fills the editor with the list of changes (old → new), and Save Mess Master sends it with the server's checks. Not the import-with-filter preview: unticking a line would delete that rule. `src/messMasterImport.ts`; `src/messMasterImport.test.ts` (round trip with Download Excel) and `src/MessMaster.test.tsx` check it.
- **Smart Print** (owner, 1 Dec 2026: "add Smart Print to Mess Master"). The site table has its own toolbar (`data-smart-print="manual"`, `MessSiteSmartPrint`): the automatic one hides lines one by one, which breaks a site's merged Site / Company cell. Smart Print reads one line per rule from the master (site on every line, Applies to salary type, Deduction for 26 paid days); Actions › Filter and search redraw the table with only the lines that pass, each site cell over its lines still shown. Its Download as Excel is Download Excel (the layout Import Excel reads). The mess plans table keeps the automatic toolbar. Salary Scheme Master's HPC / Non-HPC tabs show the same table through `MessSiteSmartPrint` (owner, 1 Dec 2026: "fix the same filter issue in Salary Scheme Master"), with its own title and so its own filters; its Download as Excel is Smart Print's own. Never put the merged site table back under the automatic toolbar. `src/MessMaster.test.tsx` checks both.
- `server/mess-master.mjs`, `src/MessMaster.tsx` (also exports `MessSiteTable` for Salary Scheme Master); `server/mess-master.test.mjs` (run by the API deploy through `working-hours.test.mjs`) and `src/MessMaster.test.tsx` check it.

# Update Employee Master from Excel

Owner, 1 December 2026: "I need to update the employee master according to this sheet for Majri OC" (Majri OB's contract sheet, 336 lines), then "Yes, build option 1": an in-app update with a preview, not a one-off database script. Import Excel only adds; this changes existing lines.

- Employee Master › **Update from Excel** (beside Update Working Hours from Excel, same logins). Columns are found by heading (the first row with an Employee ID heading); only Name, Department, Designation, Category, Reporting To, Contact, Email, Working Hours and A-Form No. are read. Status, skill, salary scheme, region and every other column stay in the workbook and are listed as not used.
- Matched by Employee ID (CMPL = CMLL = leading zeros). A blank cell never overwrites; an unreadable one is skipped with a note (an email without @ such as "24", a contact that is not a 10-digit mobile, hours not in Working Hour Master), and the rest of the line still applies. Case and spacing alone are not a change.
- Held, nothing changes: another name on the number (`samePerson`), a line at another site than the chosen one or the sheet's Site column (a site move is an Employee Transfer), the number on two lines, one ID twice in the file with different details, a joined employee (edited in Update Existing Employee). A new ID is added to the chosen site (status ACTIVE) only with a name and a number nobody else holds.
- The chosen site's lines the file does not name are listed and kept exactly as they are: never removed or set LEFT here.
- The preview (import with filter, unit = Employee ID, **Check chosen lines** before Apply) shows each change old → new. Apply re-reads under the table lock and writes in one transaction: one `UPDATE` audit line per changed line with before / after and the file, one `EXCEL_UPDATE` summary. The change-feed triggers send the lines to Pulse-II as an Edit does.
- `server/employee-master-update.mjs` (`POST /api/employee-master-update`), `server/employee-master-update-sheet.mjs` (read in the browser), `src/EmployeeMasterUpdateImport.tsx`; `server/employee-master-update.test.mjs` (run through `employee-master-register.test.mjs`) and `src/EmployeeMasterUpdateImport.test.tsx` check it.

# Smart Print and Pulse's action buttons on every list

## Joining Form and Update Existing Employee stay in sync

Owner, 1 December 2026: every detail saved by the Joining Form must be available under **Update Existing Employee**. Categorized fields use the same section catalogue, salary controls share `SALARY_FIELD_NAMES`, and any newly saved Joining Form key that is not yet categorized appears automatically under **Additional Joining Fields**. Never add a Joining Form field in a way that makes it invisible or uneditable for an existing employee.

Employee Master reads approved Joining Form / Update Existing Employee data live by normalized employee number and site. New approved employees appear automatically; for an imported Employee Master line with the same employee, the live joining values overlay the imported normalized fields and every saved `officeData` key is exposed as an Employee Master source column. Do not create a second copied record that can become stale.

Employee Master presents those fields through the same eight-step section navigator exported as `employeeUpdateSections`: Joining & Personal, Job & Posting, Salary, Bank, Educational, Family, Previous Work Experience and Document Checklist. The screen must not fall back to one undifferentiated extra-wide table.

Within that navigator, show only columns explicitly defined for the active Update Existing Employee section; do not put unmatched legacy/workbook headings into Joining & Personal Details. Employee Code and Name are fixed identity columns at the start of every section. Unmatched headings remain available in Edit and the complete Excel export.

## Every Employee Master column is editable

Owner, 1 December 2026: every column displayed in Employee Master must also appear after **Edit** is clicked. The fixed normalized fields (including classification, salary and bank fields) and every additional imported source-workbook column are populated in the Edit dialog. A correction to an additional column is stored in `data.sourceOverrides`, keyed by the normalized heading; the original `sources[].fields` value is never overwritten, so View details retains the import evidence. The override becomes current on the Employee Master table and in its Excel download. Variant headings with the same normalized key share one edit field. Each edit is validated, site-scoped, version-checked and audited as `source:KEY`. Employees joined through HR Pulse remain edited in Update Existing Employee, where their full record is kept.

The additional-column catalogue is stable for every employee, site and search. A missing source value appears blank; it must not remove the column from the table, Excel export or Edit form.

Owner, 1 December 2026: "I need the Smart Print everywhere, in every form wherever it is needed to print, export and import, with filter", "and also action button as it is pulse.cmll.in".

- Every table shown in the workspace gets Pulse's toolbar just above it: "N of M records", **Actions ▾** (Columns, Filter, Data › Sort / Clear sort, Report › Save report… / Saved reports, Reset table) and **Print/Export ▾** (Download as PDF, Download as Excel, Smart Print). `SmartPrintEverywhere` (mounted once in `Workspace.tsx` on `.content`) finds the tables, so new pages get it without code. Tables in a dialog, with no line or one column are skipped; `data-smart-print="off"` keeps a table out, `data-smart-print="manual"` marks a list that places its own `SmartPrintToolbar`.
- Smart Print: tick and order the columns (View / Edit button columns and row ticks are never printed), search, column filters (contains, is one of with a value list, blank, at least / at most for numbers and dates), sort, Serial No, page size (A4 / A3 / Legal, portrait or landscape) and copies; then Print (browser print window, headings on every page), PDF (drawn as text, a line never cut between pages, "Page x of y"), Excel (with Excel's filter buttons, frozen headings) or CSV (formula-safe). The title, the page's own filter values and the filters used are printed with who printed it and when.
- Actions › Filter also hides the lines that do not match on the screen (until Reset table). Columns and sort apply to the outputs only. A list's settings and saved reports are kept per login and per list in this browser (`src/smartPrint/smartPrintStore.ts`).
- A list the page shows in pages prints only the lines on screen and says so, except where the page reads every line: Employee Master (and Bank Details) reads every line of the chosen site and search. Employee Master's Download as Excel includes every normalized column and every additional column found in the imported source workbooks; fields with variant punctuation/case share one normalized column and multiple nonblank values on one employee are joined with ` · `. Bank Details keeps its separate bank-only layout. Import Excel ignores extra export-only columns and reads the recognized Employee Master columns.
- Import with filter (owner, 1 Dec 2026: "add import with filter to employee master"): Employee Master's Import Excel (and JSON) and Bank Details' Import Excel no longer save on choosing the file. The file opens in `ImportPreview`: lines already in Employee Master are counted and left out, lines it cannot place (unknown site, no name; bank: no Employee ID) are listed as not importable instead of rejecting the whole file, and the rest can be searched, filtered (same `FilterEditor` as Smart Print) and unticked. Only the lines shown and ticked are sent; the server's own checks (one number on one line) are unchanged. File-level errors (no Name / Site column, duplicate headings) still stop the import. Owner, 1 Dec 2026, "add import with filter to other pages too": the same preview is on every master's Bulk import (`Records` in `src/Modules.tsx`: holidays, leave types, policies, periods, allocations, requests, encashments, blocks, assets; the 500-line limit stays) and on the Corporate / HO and OB / COAL employee import (`EmployeeLocation.tsx`, new drafts and Update Existing Employee). Owner, 1 Dec 2026, "add import with filter to Rectification too": Rectification's Import Rectification Excel opens the same preview with its valid lines (invalid rows listed as not importable); the lines shown and ticked are then selected in the Directors' OTP panel, which still changes nothing without the OTP (`src/Rectification.tsx`, `src/Rectification.test.tsx`). Owner, 1 Dec 2026, "add import with filter to the DAT attendance files too": Manual Biometric › Import .DAT, after Check file, opens the same preview with one line per machine user ID (Employee ID, name, designation, department, found in Employee Master, punches, In / Out, first and last date). The unit is the machine user ID, never a single punch or date: a person chosen takes every punch of theirs in the file, so a duty is never cut into a false MP or A. A person left out can be imported later from the same file (punches already saved are kept once); the done message counts them. The clock check is unchanged (`src/ManualBiometric.tsx`, `src/ManualBiometric.test.tsx`). Owner, 1 Dec 2026, "add import with filter to document uploads too": the joining form's Document Checklist › Bulk Upload (two or more files) opens the same preview with the file name, type, size and the checklist document its name matches; only the files shown and ticked are added (and sorted into the checklist as before). One file, and the single-document uploads (one file per checklist line, Aadhaar, driving licence, photos), have nothing to filter and go straight in (`src/EmployeeLocation.tsx`, `src/EmployeeLocation.test.tsx`).
- `src/smartPrint/smartPrintModel.ts` (rules, PDF, Excel), `TableSmartPrint.tsx` (dialog), `SmartPrintToolbar.tsx`, `SmartPrintEverywhere.tsx`, `FilterEditor.tsx`, `ImportPreview.tsx`, `src/smart-print.css`; `src/smartPrint/smartPrint.test.tsx` and `src/EmployeeMasterRegister.test.tsx` check it.

# Smart sorting on every list

Owner, 30 November 2026, from the sorting audit of both apps (Pulse-II's `docs/Sorting-Audit-MIS-and-HR-Pulse-2026-11-30.pdf`, parts 1 and 4): every list sorts the same way as in Pulse-II, on one click.

- One click on a heading sorts the list low to high (A→Z, oldest first, smallest first); a second click reverses it; a third goes back to the order the list opened in. An arrow shows the order; ↕ on the other headings.
- A column is read for what it holds (`comparableValue` in `src/sorting/sortRows.ts`, the same rules as Pulse-II's `src/sort-rows.mjs`): ₹ amounts with Indian or western commas (₹9,850 → ₹41,110 → ₹2,49,597), percentages, dates written 29-11-2026, 29 Nov 2026 or 2026-11-29 (with a time after them), months (Sept 2026 → Nov 2026 → Jan 2027), times of day (11:00 am before 2:05 pm), IDs with numbers (CMLL2 → CMLL10 → CMLL101). A blank, "—", "-" or N/A stays at the bottom in both directions.
- A list uses `SortableHeader` and `useTableSort` from `src/sorting/SortableHeader.tsx`. Columns with buttons, ticks or inputs only stay plain; a Serial No keeps counting 1, 2, 3 in the sorted order; a total line stays last; in a people × dates grid only the identity and total columns sort. A list whose lines are edited in place takes its order when a heading is clicked, so a line being edited does not move. A list read from the server in pages sorts the page on screen.
- Sorting changes only what the screen shows. Smart Print reads the table in the order on screen; its own Data › Sort still orders the print and export.
- Rate slabs, forms, letters, payslips and punch-by-punch day details keep their fixed order.
- A new list gets the same: `SortableHeader` on every column that holds a value. `src/sorting/sorting.test.tsx` checks the rules; `src/sorting/group*.test.tsx` the lists.

# Final Attendance Roster and Salary Processing are under Payroll Management

Owner, 30 November 2026: "i need final attendence roaster and salary processing should move from MIS to HR". Asked how, he chose the menu move (not a rebuild in HR Pulse, not HR Pulse's own payroll), and nobody keeps them in Pulse-II's sidebar.

- Payroll Management › **Final Attendance Roster** and **Salary Processing**, after Payroll Processing. The Pulse-II page (`https://pulse-ll.cmll.in/?page=final-attendance-roster` / `salary-processing`) is shown on the same page, in a frame inside the workspace, never a new tab from the click (owner, 1 Dec 2026: "it should be on the same page for process as it was earlier in MIS"); "Open in a new tab" stays beside the heading. pulse.cmll.in and pulse-ll.cmll.in are one site, so Pulse-II's sign-in reaches the frame. Inside Pulse-II (HR Pulse at `/hr/`) it opens `/?page=…` in the same window.
- The pages, their data, rules, OTPs, approvals and bank files stay in Pulse-II (caliber-mis `src/final-roster.jsx`, `src/salary-processing.jsx` and their routes): the roster is built from Pulse-II's trip cards and the Directors' day locks. Pulse-II checks who may open each page; HR Pulse only shows the menu to logins with Payroll Management.
- Pulse-II keeps `?page=` through its Pulse sign-in (`rememberReturnPage` / `returnAddress` in caliber-mis `src/mis-shared-signin.jsx`). VTC, OD and Leave Master already left Pulse-II's Masters (section below).
- `src/PulseIIPayrollPages.tsx` holds it; `src/App.test.tsx` (payroll submenus) checks it.

# VTC Module inside Leave / OD / Gatepass / VTC

Owner, 30 November 2026: "i need the VTC Batch Module as rename with VTC Module and shift it ... in Leave / Od/ Gatepass also rename it as Leave/ OD/ Gatepass/ VTC". The same day Pulse-II's VTC Master, OD Master and Leave Master left its Masters menu (Caliber-MIS).

- The sidebar has no VTC Batch Module any more. Employee Master › **Leave / OD / Gatepass / VTC** (was Leave / OD / Gatepass) has a **VTC Module** tab after the gate pass tabs: the VTC Batch Planner and the Employee VTC Form, as before (`src/VtcModule.tsx`, `public/vtc-batch-module.html`, `public/employee-vtc-form.html`).
- Only the sub menu was renamed. The Pulse menu that grants the leave forms is still called "Leave / OD / Gatepass" (`server/modules.mjs`, `server/hr-staff-access.mjs`); never rename that permission. A leave-only login gets no VTC tab (`LeaveRequests` `vtc`).
- A saved "Leave / OD / Gatepass" sub menu and an old `#VTC Batch Module` link open the new page. `src/OutDuty.test.tsx`, `src/VtcModule.test.tsx`, `src/App.test.tsx` and `src/siteHrMenus.test.tsx` check it.

# Pulse-II's Final Attendance Roster reads leave and OD from HR Pulse

Owner, 30 Nov 2026: VTC, leave and OD left Pulse-II's Masters menu (VTC Master, OD Master, Leave Master) and are kept in HR Pulse; 1 Dec 2026, "Yes, do it" to Pulse-II's roster reading the leave and OD approved here.

- `GET /api/integrations/mis/leave-od?from=&to=`, Pulse-II's key (`MIS_SYNC_KEY`, header `X-MIS-Sync-Key`), read only, up to 31 dates. Every APPROVED leave request and OD request of a joined employee touching the dates, by employee number (CMPL / CMLL / leading zeros alike): dates, half day, leave type (its own, else its policy's), paid (Leave Types › Paid Yes / No, else blank), comp off; OD dates. A request with no employee number or broken dates is counted in `leftOut`.
- Driver / Operator too (owner, 1 Dec 2026: "i need the od master working for Driver/ Operator category also ... it should fetch the details in final attendence roaster"): a request whose employee was picked from Employee Master (an imported line, `employeeId` = the register line's id; most drivers and operators) is sent as well, by that line's Employee ID and site. A joined employee is still read first. Pulse-II's Roster 1 marks a driver's locked day with no trip card OD when an approved OD covers it (`driverDay` `hrOd` in caliber-mis `shared/final-roster.mjs`); a day on a trip card stays P, and a day the Directors have not locked stays "?" (its note says the OD is approved).
- The written reason, OD purpose, audio and attachment are never sent.
- `HR-Pulse-Full-Project/server/mis-leave-od.mjs`; `server/mis-leave-od.test.mjs` (in the API deploy list) checks it. Pulse-II reads it in `server/routes/final-roster.mjs`.

# VTC and gate pass reach the roster and salary after final approval

Owner, 1 Dec 2026, asked whether leave, OD, gate pass and VTC reach the roster and salary after final approval, then "Yes, build it". Leave and OD already did; VTC (kept only in the browser) and gate pass (HR Pulse's register only) did not.

- VTC is an OD request of **Duty type: VTC training** (with VTC centre / course) on the OD form, approved on the OD route; it counts only once APPROVED (final step). An OD saved before has no duty type and is On duty. `server/vtc-duty.mjs`. The VTC Module tab says so and opens the OD form; its planner and employee form stay browser-only.
- Pulse-II's rule (owner, 28 Nov 2026: "vtc not to be counted") applies everywhere: a VTC day is its own mark **VTC**, never OD and never paid. Attendance register / roster (`VTC` status and calendar, `vtc` total, not in paid days), Final Report (`finalCode`, `vtc` total), payslip (`vtc` count, not paid). A day worked stays P; an OD of the same day wins over VTC. An exempt employee on VTC is not sent as present.
- `GET /api/integrations/mis/leave-od` also sends `vtc` (dates, centre) — never inside `ods`, so a Pulse-II that does not read it cannot pay it as OD — and `gatePasses`: every APPROVED (back in) gate pass of the dates with type, the out / back times security recorded (else planned) and minutes, `cut` (true for a Personal pass only), plus `gatePassRule` (Attendance Policy free minutes, 8 hours a day). The purpose is never sent.
- Only a **Personal** gate pass is cut (owner, 1 Dec 2026: "only cut personal gate passes"). Official duty and Medical passes are shown, never deducted: HR Pulse's register reads only Personal passes for its gate pass deduction (`PERSONAL_PASS` / `cutsPay` in `server/gate-pass.mjs`), and the Attendance Policy page says so.
- Pulse-II (caliber-mis `shared/final-roster.mjs`) marks VTC days VTC for drivers and staff, and cuts a Personal gate pass above the free minutes from payable days at minutes ÷ (8 × 60) on a worked day, the same as HR Pulse's gate pass deduction.
- `server/mis-leave-od.test.mjs`, `attendance-register.test.mjs`, `dat-rectification.test.mjs`, `payroll.test.mjs` and `src/VtcModule.test.tsx` check it.

# Pulse-II's salary master builds itself from HR Pulse's masters

Owner, 30 November 2026: "i need not need the excel file to generate and upload ... take the details of every employee from masters and build the salary generation form". The same day he approved sending each employee's bank, PAN, UAN and joining salary details to Pulse-II for its salary master.

- `GET /api/integrations/mis/salary-details`, Pulse-II's key (`MIS_SYNC_KEY`, header `X-MIS-Sync-Key`), read only. One line per employee number (CMPL / CMLL / leading zeros alike): bank name, account no. and IFSC from the joining record, else from the one Employee Master line of the number (Bank Details import); PAN, UAN, scheme (Salary Type HPC → HPC, NON → FIX), skill category (the form stores the HPC rate: 1341 A, 1375 B, 1409 C, 1443 D), fixed monthly salary (Monthly Gross, Non-HPC only) and PT state (Madhya Pradesh / Maharashtra only) from the joining record.
- A number two Employee Master lines hold with different accounts gets no bank (counted in `ambiguous`), so nobody is paid into another person's account. Invalid account, IFSC, PAN or UAN values are left blank. Standard (office) salary types are not sent: Pulse-II has no such scheme.
- **Employee Master Category as the skill** (owner, 30 Nov 2026: "Yes, use HR category"): SKILLED → C, SEMI SKILLED → B, UN SKILLED / UNSKILLED → A, HIGHLY / HIGH SKILLED → D (also SEMI-SKILLED, HPC-SEMI SKILLED, UNSKILED), sent as scheme HPC (`categorySkill`). Other values (Contract, Workman, Driver, Operator…) give none. Two lines of one number with different categories give none (`twoSkills`). A joining record with its own salary type and skill comes first.
- Count on 30 Nov 2026: 8,975 Employee Master lines, 8,115 with bank details; a skill category for Jayant OB 2,046 of 2,073 and Sasti OB 1,012 of 1,065, almost none elsewhere (Majri OB: "Contract"). 32 joining records (11 with a salary type). The other sites' scheme and category come from Pulse-II's Designation Salary Rule until HR fills the Category.
- `HR-Pulse-Full-Project/server/mis-salary-details.mjs`; `server/mis-salary-details.test.mjs` (in the API deploy list) checks it. Pulse-II reads it in `server/routes/salary.mjs`.

# Payslip: MNC layout with the day-wise attendance strip

Owner, 29 November 2026: "i need this attendance to be adjusted in Payslip".

- Payroll › Payslip generation shows the payslip as a two-column MNC slip (earnings with rate and earned beside deductions, net pay in Indian words) with a day-wise attendance strip under the month / paid days / LOP / PH-WO / OT boxes. Print / Save PDF prints the same slip on A4; the `.txt` download is gone.
- The strip is the locked Final Report (`hr_dat_final`), read by employee number (CMPL / CMLL / leading zeros alike); a day not locked shows "–" and is counted as not locked. Finalize stores the attendance, rates, site, designation and department in the slip, so an issued payslip never changes. Slips finalized before this keep no strip.
- Paid days are still what HR enters; Monthly payroll processing shows the Final Report's paid days beside them as a hint only.
- Owner, 29 Nov 2026: UAN / PF No., PAN / ESIC No., bank and date of joining, employer cost and year to date are on the slip, in Caliber colours (purple, magenta, green) with the Caliber logo (`employee-letter-logo-mark.png`, `employee-letter-logo-word.png`). They are read from the joining record's `officeData` (bank falls back to the one Employee Master line of the number) and stored in the slip on finalize. PAN (ABCPX****K) and the account number (XXXX + last four) are masked on the server; the full values never reach the browser.
- QR verification (owner, 29 Nov 2026): finalize gives the slip a reference (`PSL/YYYY-MM/Employee ID`) and a random 10-character code (`verificationCode`, kept only in the slip). The slip prints a QR of plain text (company, reference, employee, month, net pay, code), so any phone reads it without a website, and the code beside it. Payroll › Payslip generation › Verify a payslip (`payroll?verify=&code=`, Payroll Management, the login's sites) answers genuine with the name, month, paid days, gross and net, or not genuine. Slips finalized before have no QR. The QR encoder is `src/qr.ts` with no package: `pnpm add` re-resolves the "latest" packages of `pnpm-lock.yaml` (jest-dom 7 → 8, vite, vitest), so do not add a QR package without pinning those first. `src/qr.test.ts` checks it bit for bit against matrices from the qrcode package (`src/qr.fixtures.json`).
- PDF locked by PAN, digital signature, Telegram to Site HR (owner, 29 Nov 2026: "everyone payslip should be locked by his PAN no.", "Send to Site HR to forward"):
  - `server/payslip-pdf.mjs` makes the payslip PDF on the server (A4, Caliber colours, attendance strip, QR; Helvetica, so "Rs." and English only), locked with the employee's PAN from the joining record (`officeData['PAN No.']`, capital letters) by the PDF Standard security handler R3 (RC4 128-bit) with a random owner password. The full PAN is read only when the PDF is made and is never stored in the slip or sent to the browser. No valid PAN: no PDF (download refused, Telegram names the employee as not sent). Never send an unlocked payslip.
  - Payslip generation › Download PDF (locked by PAN) (`payroll?employee&month&pdf=1`) and Send payslips to Site HR on Telegram (`POST payroll {action:'sendSlips',site,month}`): every finalized slip of the site and month, ten PDFs per message on the CALIBER HR bot (`mt`), to the site's HR Manager in Approval Master › Hierarchy (`joiningHierarchies`), who forwards them. Audit `SEND_PAYSLIPS`.
  - Digital signature: HMAC-SHA256 of what the slip pays and to whom (`signedText`) with `PAYSLIP_SIGNING_KEY` (32+ characters, API app setting), stored in the slip at finalize and printed (first 16 characters). Verify a payslip reports valid / changed / unsigned / unchecked. Without the key, slips are issued unsigned. It is HR Pulse's own signature, not a Class 3 DSC; a DSC needs a certificate Caliber buys.
  - `src/payslipPdf.test.ts` opens the PDF with pdf.js (only with the PAN); `server/payroll.test.mjs` (now in the API deploy list) checks the signature and sending.
- Employer cost: employer PF equal to the employee's PF, employer ESIC 3.25% of gross only when the employee pays ESIC, gratuity 4.81% of earned basic; monthly CTC is gross plus these. Year to date runs April to March: finalized slips of the financial year before the month, plus the month.
- `attendanceDays` / `readAttendance` in `HR-Pulse-Full-Project/server/payroll.mjs` and `src/Payslip.tsx` hold it; `server/payroll.test.mjs` and `src/Payslip.test.tsx` check it.

# Pulse-II reads the DAT attendance from HR Pulse

Owner, 29 November 2026, asked how other staff attendance should reach Pulse-II's Final Attendance Roster: "HR Pulse sends it". HR imports the DAT file once, in HR Pulse; Pulse-II reads the result. There is no second upload in Pulse-II.

Why: the biometric cleanup of 28 Nov 2026 made `GET /api/integrations/mis/biometric-punches` answer 410. Pulse-II's roster then said "The machine punches could not be read from HR Pulse (410)", showed every other-staff person absent (281 at Dhoptala) and could not mark Roster 2 final, so no month could be locked for salary.

- The address answers again, read only, with Pulse-II's key (`MIS_SYNC_KEY`, header `X-MIS-Sync-Key`), for up to 31 dates. The answer has the shape Pulse-II read before (`sites`, `punches`, `corrections`; caliber-mis `machineDays` in `shared/trip-biometric-check.mjs`), so Pulse-II was not changed. Keep that shape; never answer 410 here in a biometric cleanup unless the owner names this address.
- It sends the days of the DAT attendance sheet, not raw machine lines. A duty goes as two punches, the In and the Out the DAT rules took (`pairPunches`, Rule 2: first In, last Out), with the date of its In; the punches in between are not sent. A date with punches and no duty (miss punch) goes as one punch.
- A date HR made P in Rectification (`hr_dat_corrections`: a miss punch, half day, device outage or hours-missing day) goes in `corrections` as P with HR's remark and who edited it, and a duty of that date is not sent, so Pulse-II cannot make it a half day by the hours. That line is written only when the Directors' OTP is entered, so a change still waiting for its OTP (`hr_dat_edit_requests`) is not sent.
- A locked day (Rectification › Lock attendance) whose kept final status (`hr_dat_final`) is MP or A goes in `corrections` as A ("Locked in HR Pulse as not worked: single punch, manual A", by who locked it) and its punches are not sent. Owner, 30 Nov 2026: Majri OC 1–20 Nov was locked in HR Pulse while Pulse-II still held 15 single punches "to decide", so Roster 2 could not be made final. HR Pulse counts a locked MP as absent; Pulse-II now shows it A. Days not locked still go as punches, and Pulse-II asks HR to decide their single punches as before. Unlocking (Directors' OTP) removes the final lines, so the punches go again.
- A date on the Biometric Exception Master goes in `corrections` as P ("Biometric Exception Master: present, no punch needed") and its punches are not sent, so Pulse-II cannot rate the hours instead. Not on a date HR Pulse's calendar holds as holiday, leave or comp off, and not on a date still to come.
- Pulse-II pairs punches up to 16 hours apart and joins a punch to a single punch just before it. A duty it would read otherwise (longer than 16 hours, Rule 5c; or right after a miss punch) goes in `corrections` as its In and Out, by "HR Pulse" with the rule as reason. `personFeed` follows the same joining rule to decide; a miss punch Pulse-II would join to the date before is not sent, so that date stays as HR has it.
- NCL machines (Jayant, Dudhichua) hold the A-Form No. The Employee ID from Employee Master is sent as the code. An A-Form No. that Employee Master cannot name on one line is left out and counted in `leftOut`: Pulse-II would read the number as an Employee ID, another person. At the other sites the machine user ID is the employee number and is sent with code '' when Employee Master does not hold it.
- A mine is named by its Site Master code as the Employee Master copy names it for Pulse-II (`SITE_NAMES` in `server/mis-site-move.mjs`, "Gauri Pauni OB 2nd"). Site Master's own name of it ("Gauri Pauni OC") is not one Pulse-II knows, and the punches would show there as punched at another site.
- Pulse-II asks from the day before the dates it wants, and for 31 dates asks that day apart. So the Out of a night duty that began the day before is sent with the first date, and the punches are read two days either side so both parts pair that day alike.
- Kept light: machines first, then their punches by the punch index (`device_serial`, `punched_at`); the same dates within a minute share one read; more than 1,000,000 punches is refused (413).
- The punches are read 5 days in a statement (`MIS_PUNCH_READ_DAYS`), one statement at a time. Live, 29 Nov 2026, minutes after the first release: Pulse-II's day-by-day asks worked, but its roster's whole month got "500: Unable to complete the request", because one statement for a month of every site ran past the database pool's 5 seconds (`statement_timeout` in `server/index.mjs`). Never read a month of every site's punches in one statement. A statement that is still ended answers 503 "HR Pulse is busy reading the punches", not 500.
- Pulse-II rates a day by its own roster rule (8 hours or more present, less a half day, one punch a miss punch for HR to decide there). HR Pulse's sheet rates by the person's working hours. The two can differ on a day; the punches and corrections are the same.
- `HR-Pulse-Full-Project/server/mis-biometric-punches.mjs` holds it; `server/mis-biometric-punches.test.mjs` checks it (run by the API deploy through `mis-employee-sync.test.mjs`) and carries a copy of Pulse-II's reader, so the tests say what Pulse-II will show. When Pulse-II's `machineDays` changes, change that copy and `personFeed` with it.

# Employee Master query fixes must survive deployment

Owner, 29 November 2026: Employee Master again showed the generic request error after a later API deployment restored the old query. The earlier live-only repair had not been committed.

- Keep the query fix and its database setup in source control. The register page, count and sites share one read; workbook source details are fetched after pagination. Joined employees are deduplicated through the maintained normalized-number partial index.
- `server/employee-register-setup.mjs` ensures the immutable visibility predicate and valid index exist on startup, repairs interrupted concurrent builds, and then executes the real Employee Master page query under the normal API timeout. Readiness exposes only its status/timing. The API deployment must verify this readiness check, not just liveness.
- Predicate semantics changes require rebuilding the associated partial index. Never replace a function used in an index and assume existing index entries have been recalculated.
- Preserve `server/request-employees.mjs` and its service/scope integration: Leave and OD search the imported register as well as joined employees, retaining employee IDs and site rights without copying employee records.

# Employee ID smart search in Leave and OD

Owner, 29 November 2026: the Employee ID fields in Apply Leave and Apply OD must use smart search and be live.

- Search every employee supplied by the site-scoped lookups by partial ID or name. CMPL / CMLL aliases and zero-padded numbers match the same number. Keep the saved employee UUID; typed text alone is never a selection.
- Selecting fills the employee details through the existing request preview. Changing site clears an employee from the previous site. Self-service identities remain locked. Show a limited suggestion list while searching the full list.
- `src/RequestEmployeePicker.tsx`, `src/TransferPicker.tsx`, and the reference fields in `src/Modules.tsx` hold it; `RequestEmployeePicker.test.tsx` and `RequestEmployeeSearchForm.test.tsx` cover large lists, aliases, keyboard selection, site changes and autofill.

# Rectification and Final Report (Other Staff)

Set by the owner on 29 November 2026: Attendance Management › Biometric Attendance has Rectification and Final Report beside Other Staff.

- Rectification: site, dates and the manual attendance Excel; each day of Other Staff (no drivers or operators) is compared with the Excel mark. Show only editable cases: MP, HD, DO or HM in biometric with P in the Excel; each can be changed to P with a remark (shown P*) (owner, 29 Nov 2026; the Excel has only P and A). Manual A, no punch and short hours are not shown in the rectification list. An Excel line with no punch in the dates shown has no biometric ID to keep a change by: no edit.
- Lock attendance keeps every person's final status of those days; a locked day cannot be uploaded or calculated again. A locked day's status is changed only through the Directors' OTP below.
- Unlock (owner, 29 Nov 2026: "lock hona chahiye, user edit na kar paye jab tak director OTP se open na ho"): a locked day opens again only with a Director's OTP. **Unlock with Directors' OTP** under the Rectification table (only while days of the dates are locked): the site's Office HR writes a reason, ticks the Directors and requests the OTP on CMLLHRBOT (site, locked days, who locked them, reason). Entering it removes those days' `hr_dat_locks` and `hr_dat_final` lines (corrections stay), so the Excel can be uploaded again and the days locked again. Same 15 minutes / five tries; one open unlock request per site, kept apart from the changes request (`hr_dat_edit_requests.action` CHANGES / UNLOCK; an OTP of one never works for the other). Audit `UNLOCK_OTP_REQUEST` / `UNLOCK_ATTENDANCE` (days, reason, Directors, who had locked, final lines removed). `src/RectificationUnlock.tsx`.
- Edit is locked (owner, 29 Nov 2026): every change (MP / HD / DO / HM → P with a remark, or P* back to its biometric status) needs a Director's OTP, also on a locked day. **Save All**, immediately left of Lock attendance, selects every open editable case for one secured OTP request; it never bypasses the OTP. Only the site's Office HR (Approval Master › Rectification OTP, below) selects the changes by criteria (dates, designation, bio status / punch gap, change type, locked or not, ID/name; Select all matching, a common remark). The list also follows the page's **Show** filter and search (owner, 29 Nov 2026): Show Half day (HD) lists and selects only the HD days, Corrected (P*) the take-backs; changing Show drops ticked days it no longer shows, ticks the Directors (Mohit, Manish, Rahul Chadda; `SITE_STAFF_DIRECTORS`) and requests ONE OTP for the whole selection. CMLLHRBOT (bot `mt`) sends the Directors every employee ID, name, date, change and remark under that one OTP (split between changes past Telegram's length). The OTP is bound to the stored list: entering it applies exactly that list together and writes `hr_dat_final` for locked days. 15 minutes, five wrong tries, one open request per site (a new request replaces the old OTP). The old `rectification/edit` route is refused. Table `hr_dat_edit_requests`; `src/RectificationOtp.tsx`; audit `RECTIFICATION_OTP_REQUEST` / `RECTIFICATION_OTP_APPLIED`.
- Approval Master › **Rectification OTP** (owner, 29 Nov 2026: "edit option ke liye hierarchy sabhi site ke liye"): one line per site of the Rectification site list (`hr_records` kind `sites`), keyed by the site itself, with its Office HR usernames (comma separated) and the people who get the OTP: Mohit, Manish, Rahul Chadda, plus Rohit on mobile 7499796975. Rohit is only an extra Rectification OTP recipient, not a joining approver, and must connect the number-based identity to CMLLHRBOT before Telegram can deliver. Only a head office login (every site, `attendanceAdmin`) saves; others read. A site never saved falls back to the Trial Hierarchy's "Office HR — either one" and all four OTP recipients; that lookup misses sites whose names differ from the Hierarchy (Dhoptala OC, Gauri Pauni OC, Jayant OB), which is why this master exists. A saved line with no Office HR means nobody can request the OTP there (no fallback). Each save writes audit `SET_RECTIFICATION_OTP_ROUTE` with the previous line. `server/dat-otp-routes.mjs` (table `hr_dat_otp_routes`, never in the purge), `src/RectificationOtpMaster.tsx`; `server/dat-otp-routes.test.mjs` (run through dat-import.test.mjs) and `src/RectificationOtpMaster.test.tsx` check it.
- Bulk Excel (owner, 29 Nov 2026): Export Excel includes `Rectified` immediately after `Bio Att` and `Rectification Reason` after it. Office HR fills `P` and a reason, then **Import Rectification Excel** beside Export validates Employee ID, date, current Bio Att, target P and reason. Valid lines open in the import-with-filter preview (owner, 1 Dec 2026); those shown and ticked are selected with their individual reasons in the same Directors' OTP panel; invalid lines are listed and never selected. Import never writes attendance or bypasses the OTP. `src/rectificationExcel.ts` parses it; `src/rectificationExcel.test.ts` and `src/Rectification.test.tsx` cover it.
- Final Report: biometric with its corrections; approved leave / comp off / OD, the site's PH and office WO (loadHrCalendar) fill a day biometric does not show as worked. Days not locked are shown as they stand, marked not locked.
- Final Report manual coverage (owner, 30 Nov 2026): an unlocked selected date appears only when that date exists in the uploaded manual attendance. A selected date missing from the manual sheet is pending, is named in a warning, and is excluded from columns, totals and locking—not turned into A. Older locked dates remain exactly as locked even if the current upload does not cover them. The lock route independently refuses any uncovered selected date. `dat/final` returns `manualMissing`; `server/dat-rectification.test.mjs` and `src/Rectification.tsx` cover it.
- `HR-Pulse-Full-Project/server/dat-rectification.mjs` (tables hr_dat_manual, hr_dat_corrections, hr_dat_edit_requests, hr_dat_locks, hr_dat_final; never in the start-up purge), `src/Rectification.tsx`, `src/manualAttendanceSheet.ts`; `server/dat-rectification.test.mjs` (run through dat-import.test.mjs) and `src/Rectification.test.tsx` check it.

# DAT file import removed (28 Nov 2026)

The owner asked to "remove all things related to DAT file" before a new Biometric Attendance import is built. Removed:

- The DAT / attendance-log reader (`src/biometricImport.ts`) and the Upload machine log dialog (`src/MachineLogUpload.tsx`).
- The Shift roster tabs Manual Biometric, Other Staff Biometric, M.B-Trip card Mismatch and Comparison (`src/OtherStaffComparison.tsx`, `src/staffSheetCheck.ts`), the day correction form (`src/ManualDayEdit.tsx`) and Saved Manual Biometric Logs.
- The server routes `punches/import`, `punches/import/check`, `manual-biometric*` (import, read, saved days, corrections), `server/manual-attendance-corrections.mjs`, `server/mis-biometric-punches.mjs` (back since 29 Nov 2026, now from the DAT attendance: see "Pulse-II reads the DAT attendance from HR Pulse"), and the manual read path of `loadRegister` / `loadSiteRegister` (`loadWorkingHoursRules`, A-Form matching).
- Kept: the tables `hr_manual_biometric_punches`, `hr_manual_biometric_ii_punches`, `hr_manual_biometric_days`, `hr_manual_biometric_ii_days` and `hr_manual_attendance_corrections` with their data (nothing reads them now; drop them only on the owner's word), and the working-hours rule engine below (`pairByKey`, `usualInHours`, the `ruled` branch of `buildRegister`) with its tests, for the new import to use. No live read passes `workingHoursSite` any more, so the policy's "Working-hours rules" sites have no effect until a new import does.

# One attendance duty can use different biometric machines

Owner, 29 November 2026: at a site with multiple biometric machines, a person's IN on one machine and OUT on another are one attendance cycle. The machine user IDs may differ, provided both are linked to the same Employee Master employee.

- Attendance roster reads every machine assigned to the selected site, resolves each `device_serial + biometric_id` link to `employee_id`, and then orders and pairs the combined punches for that employee. Do not group a linked duty by machine or biometric ID.
- Keep the machine and machine ID on every punch for audit. Machines from another site are not included.
- `HR-Pulse-Full-Project/server/attendance-register.mjs` holds the site merge; `server/site-register.test.mjs` checks cross-machine, different-ID IN / OUT.

# Other Staff Excel uses the attendance card layout

Owner, 29 November 2026: the Other Staff Excel attendance report must resemble the attendance boxes on screen, instead of stacking status, hours, In and Out in one centred cell.

- Each date has two cells under one merged date heading: status and worked hours on the left; In / Out or the miss-punch explanation on the right. Both cells share the status colour and an outer border. Excel cannot reproduce the browser's rounded corners.
- Calculations, status colours, totals and source data are unchanged. `HR-Pulse-Full-Project/src/manualBiometricExcel.ts` builds it; `src/ManualBiometric.test.tsx` checks the layout and a saved/reopened workbook.

# Manual Biometric: working-hours rules, switched on site by site

Set by the owner on 28 November 2026 (plan "Accurate Attendance from Biometric DAT Files", Gauri Pauni OB 2nd, 1 to 20 Nov): the DAT pairing put a day-shift person's evening Out with the next morning's In, so correct days showed A or MP. Chosen: the same rules for every site, switched on one site at a time from HR policy › attendance ("Working-hours rules: Manual Biometric sites switched on"), Gauri Pauni first. A site not on the list, drivers, operators, exempt roles and unlinked IDs keep the old calculation exactly.

- The machine's In/Out key decides the duty: In (0, or 4) with the next Out (1, or 5), at any time of day, at most 16 h; the whole duty counts on the In date (In 20:00, Out 05:00 next day = the first day). Out → In is rest, never a duty. The same key twice is paired only when the first punch is within 3 h of the person's usual In hour (last 30 days); else miss punch. A double press within 5 min is one punch; when its two keys differ, the last press counts.
- Rated by the person's Employee Master working hours: P from hours − 1 h, HD from half, less = SH (short hours, HR to check). Owner's answers: no lunch deduction (the 1 h grace covers it), no late come / early going for site staff (only HO / Corporate G shift keeps them), under half is SH not A.
- Blank working hours, in this order: the one standard of the same designation at the person's site; their own In → Out duties of the last 30 days (at least 5, rounded to 8, 11 or 12 h); else HM (hours missing). Assumed hours are noted on the day "HR to confirm".
- A day without a punch: DO when every machine the person used recorded nothing that day (device offline, regularize); LF after the Employee Master leaving date; else A. So that these show, a day's read also lists the staff under the rules who punched on the site's machines in the 30 days before.
- A day on the Biometric Exception Master stays Present under these rules too (the exception is applied first).
- Majri OC check (28 Nov 2026, the HR Pulse roster of 1 to 20 Nov against the machines' DAT files):
  - Who is a driver / operator: a designation that only mentions one (Data Entry OP, Driver Trainer, Lathe Operator, Computer, DEO) is staff and under these rules whatever the department; otherwise a DRIVER / OPERATOR department, or a driver / operator designation, decides (`isDriverOrOperator(designation, department)`; the website's Other Staff Biometric check uses the same rule). Before, "OP" anywhere in the title put 18 Majri staff on the drivers' clock pairing with a lunch cut.
  - Usual In hours: every hour at which at least two real In → Out duties began in the last 30 days (day and night turns have two); with none, the most common In hour as before.
  - A wrong-key pair needs at least an hour between the punches, and never takes an In that begins its own In → Out duty. In, a stray In, then an Out at most 16 h after the first In is one duty from the first In (noted as a wrong key).
  - Manual Biometric punches are read to the second and in order, so "the last press counts" is the same in every read and one punch is never used by two days.
- `pairByKey`, `usualInHours` and the `ruled` branch of `buildRegister` in `HR-Pulse-Full-Project/server/attendance-register.mjs`, `workingHoursStatus` / `workingHoursRuleSite` / `isDriverOrOperator` in `server/attendance-policy.mjs`; `server/attendance-register.test.mjs` checks them with Gauri Pauni and Majri OC punches.

# Biometric Exception Master

Set by the owner on 28 November 2026: a Biometric Exception Master under Master Configuration to add or remove employees, fetched from Employee Master by Employee ID; "employees added to this list should be exempted from mandatory biometric punching, and their attendance should be generated automatically by the system. Employees not added to this list should continue following the existing biometric attendance process."

- Master Configuration › Biometric Exception Master, for a login with Master Configuration, inside the sites of the login. Find by Employee ID or name in Employee Master (imported lines and joined employees), choose the day the exemption starts (62 days back to 31 days ahead, today by default) and write why. One active entry per employee number (CMPL123 = CMLL123 = 123).
- An exempt day is rated as the Attendance Policy's exempt roles always were: Present with no punch asked, and no late, early, miss punch or cut even when there is a punch. The public holiday, approved leave / comp off, approved OD and an office's weekly off still show. The day carries `biometricException` and the note "Biometric exception: marked present, no punch needed".
- The site roster is made from the punches on a site's machines, so an exempt employee who never punches is added to the roster of their own site (Attendance roster › Biometric and Manual Biometric), also at a site with no machine. Days before the entry starts are rated as for everybody else.
- Remove (with a reason) ends the exemption with the day before; from that day the biometric process applies again. The entry is kept and shown under "Show removed". Every add and remove writes an audit line.
- Not taken: a driver (attendance comes from the trip card and logbook, the Attendance Policy's rule), a person whose status is LEFT, an Employee ID that is on two lines or not in Employee Master.
- A biometric day already saved with "Save biometric" keeps its saved sheet until it is saved again. Pulse-II's Biometric vs trip card check does not read this list.
- Everybody not on the list is rated exactly as before: `buildRegister` changes nothing for an employee with no `exceptions`.
- Restored on 29 November 2026 at the owner's word ("Biometric Exception Master is removed pls check", "Yes, restore it"): the live-biometric cleanup of 28 Nov had taken out the tab and the routes and put `hr_biometric_exceptions` in the start-up purge, which emptied the list at every server start. The tab and routes are back and the table is out of the purge. Never put this table in the purge list, and never remove this master in a biometric cleanup unless the owner names it.
- Biometric Attendance from DAT files (Manual Biometric, Other Staff, Rectification, Final Report) applies the list too: `datRegister` (`server/dat-import.mjs`) makes a listed day P (green, `exception: true`, last calculation line "On the Biometric Exception Master: no punch needed → P", `exemptDay` in `server/dat-rules.mjs`); the punches and duties of the day stay on show. A listed employee of the site with no punch in the dates is added to the sheet (`noPunch`, machine user ID shown as "Exception list, no punch"): P on the listed days, A or DO by Rule 6 on the others. In Rectification a listed day is never a mismatch and never edited (remark "Biometric exception: present, no punch needed"); in the Final Report the day's holiday, leave, comp off, OD or weekly off still shows, else P. A day locked before the employee was listed keeps what was locked. `server/dat-rules.test.mjs`, `dat-import.test.mjs` and `dat-rectification.test.mjs` check it.
- `HR-Pulse-Full-Project/server/biometric-exceptions.mjs` holds the list and the routes (`/api/biometric-exceptions`), table `hr_biometric_exceptions` (attendance-schema.sql); `buildRegister`, `loadRegister` and `loadSiteRegister` in `server/attendance-register.mjs` apply it; `src/BiometricExceptionMaster.tsx` is the screen. `server/biometric-exceptions.test.mjs` (run by the API deploy) and `src/BiometricExceptionMaster.test.tsx` check it.

# Employee Master lists every employee, joined or imported

Set by the owner on 28 November 2026: a new employee "is going to the existing employee, not in the employee master"; he chose to show both on the Employee Master page.

- HR Pulse keeps employees in two places: the imported all-sites lines (`hr_employee_master_register`) and the employees who joined through the joining form (`hr_records`, kind `employees`). Employee Master › Employee Master lists both: the imported lines as before, and every joined employee whose form is done (Active, Approved or Inactive), read from the joining record. Nothing is copied into the register, so there is no second copy to keep in step.
- One line per employee number (CMPL123 = CMLL123 = 123): a joined employee whose number an imported line holds is that line. A draft or a form still waiting for approval is not listed.
- A joined employee's line is searched, counted, filtered by site and downloaded like any other, with work details only (ID, name, site, department, designation, category, reporting to, contact, email, status, working hours, and the bank columns on Bank Details). Aadhaar, PAN and salary are never read for this page.
- View opens those work details. Edit and Remove stay where the record is kept: the line says "Joining form" and the details are changed under Corporate / HO or OB / COAL › Update Existing Employee. The Bank Details import and "Delete all" still act on imported lines only.
- The register's own Excel import asks for the imported lines only (`joined=0`), so its "already imported" check is unchanged.
- `registerLines` in `HR-Pulse-Full-Project/server/employee-master-register.mjs` holds it; `server/employee-master-register.test.mjs` and `src/EmployeeMasterRegister.test.tsx` check it.

# Working Hours of every employee

Set by the owner on 28 November 2026: an extra field for working hours for every employee of Employee Master, Corporate / HO and OB / COAL.

- **Working Hours** sits in Job & Posting Details right after Shift: in the employee table of both groups, the joining form (asked for, a choice of the Working Hour Master's hours, at first 8, 9, 10, 11 or 12; 11 was added the same day because the sites' hour-wise sheet has people on 11 hours), Edit employee details, the local review form and both Excel formats. It is saved as `Working Hours *` ("12 hours").
- Every new joining must have it. Employees saved before it existed keep it blank until HR fills it in on Edit; the dashboard does not list them as missing it. Corporate / HO workbooks without the column are still imported.
- The save and the import refuse any hours the Working Hour Master does not hold as active ("12", "12 hrs" and the Excel number 12 are taken as 12 hours).
- Pulse-II's minute copy gets it as `workingHours` (12, or null when not set) and shows it read only. It only records the hours: OT and the Shift Master do not use it, and attendance uses it only on a site switched on for the Manual Biometric working-hours rules (see that section).
- The all-sites register (Employee Master › Employee Master) shows Working Hours as a column and in its downloads, and Edit employee details there has it as a dropdown. It is kept as `workingHours` on the line, outside the register's own Excel layout.
- **Update Working Hours from Excel**, owner 29 Nov 2026 (replaces the earlier update-only rule): match by Employee ID. Existing IDs with different hours update hours only; the same hours do nothing. New IDs are added to the selected permitted site using the Excel name and work/contact/posting details; an absent status defaults to ACTIVE. Never remove, move or rewrite other fields of an existing employee, including employees missing from the file.
- Import with filter (owner, 1 Dec 2026: "add import with filter to Update Working Hours too"): the preview first lists the file's lines with the Smart Print filters and a tick per line. The unit is the Employee ID: a line chosen takes every line of its ID (CMPL123 = CMLL123 = 123), so two different hours for one ID are still held. Changing the choice requires **Check chosen lines** (the server preview again, on those IDs only) before Apply; Apply sends exactly the checked lines, in one transaction as before. `src/WorkingHoursImport.tsx`; `src/WorkingHoursImport.test.tsx` checks it.
- CMPL/CMLL aliases and leading zeros identify the same number. Repeated IDs with identical hours are processed once; conflicting hours, duplicate master lines, missing new-person name/site or a reserved/out-of-scope number are held for review. Preview is read-only and shows updates/additions/unchanged/held separately. Apply is transactional, serializes employee-table writes to prevent concurrent duplicate IDs, and is safe to repeat.
- The sheet reader may send only Employee ID/name/hours and allowlisted work details (department, designation, category, reporting to, contact, email, status); Aadhaar, bank, salary and other columns stay in the workbook. Numeric IDs/hours require an explicit identifying heading. New lines use the normal Employee Master table, audit and change-feed triggers.
- `HR-Pulse-Full-Project/server/working-hours.mjs` holds the rule; `server/working-hours.test.mjs` with `server/working-hours-import.test.mjs` (run by the API deploy) and `src/WorkingHoursImport.test.tsx` check it.

# Working Hour Master: one list for Corporate / HO and OB / COAL

Set by the owner on 28 November 2026: "add working hour master and it should be same for both corporate and coal".

- Master Configuration › **Working Hour Master** holds the hours HR may choose for Working Hours. Each line is whole hours (1 to 24; its name is "N hours" by itself) with remarks. It is records of kind `workingHours` (code = the hours), seeded once with 8, 9, 10, 11 and 12 hours (`schema.sql`; a line HR switched off or changed is never put back).
- There is one list, not one per group: the joining form, Edit employee details, both Excel formats, the register's Edit and Update Working Hours from Excel offer and accept only its active hours, for Corporate / HO and OB / COAL alike. The server reads the master before every check (`loadWorkingHours`); the browser gets them in its configuration (`/api/config`, `workingHours`) when the workspace opens.
- Only a login with every HR site (head office) adds, switches off or switches on a line; site logins view it. Switching a line off changes no employee: those who have those hours keep them, and Pulse-II still gets them (`workingHoursNumber` sends any whole hours 1 to 24). It is only no longer offered. Adding hours that were switched off switches the same line on again.
- While the master holds no line at all, 8, 9, 10, 11 and 12 hours are used.
- `HR-Pulse-Full-Project/server/working-hours.mjs` holds the rule, `src/WorkingHourMaster.tsx` the screen; `server/working-hours.test.mjs` and `src/WorkingHourMaster.test.tsx` check it. Pulse-II takes any whole hours 1 to 24 (caliber-mis `hrWorkingHours`).

# Trip card drivers with no biometric line get leave, OD, PH and absent days

Owner, 28 Nov 2026: "fix the blank days for drivers with no biometric line".

- The roster's HR calendar came only from the Biometric site register, which lists the people who punched on the site's machines. A driver or operator with trip cards and no punch there had blank days: no leave, OD, holiday or A, so no paid days for them.
- Once the trip cards of the dates are read, the roster asks `POST /api/attendance/trip-calendar` ({site, from, to, codes}, a site of the login) for the codes on them. `loadHrCalendar` (`server/attendance-register.mjs`) finds each person by number (CMPL / CMLL / 0 prefixes are one person; a joined employee first, else the Employee Master line; a number two people hold is left out) and gives each day's mark only: H (site holiday), L / CO (approved leave), OD (approved OD), WO (office) or nothing. No punches, no pay.
- `buildRoster` (`src/rosterModel.ts`) uses it only for a person with no biometric line: a day with no trip card takes that mark, else A. The PH rule applies to them as to everyone (drivers and operators). Leave, OD, holiday and A of such a person are not listed as "no biometric record"; a day on duty still is.
- `server/trip-calendar.test.mjs` (run by the API deploy) and `src/holidayRule.test.ts` check it.

# Public holiday (PH): worked is paid twice, absent on both sides is not paid

Owner, 28 Nov 2026 (Pulse II HR deck, slide 10), for the driver / operator attendance roster used for final salary. Drivers and operators only (owner, 28 Nov 2026: "make it only for driver and operator"), by department or designation (`isDriverOperator`); everyone else keeps a holiday paid once, whatever the days around it. Leave, OD and the PH HR sets per site already reach the roster from HR records; this adds the PH pay rule.

- Rule 1: present on the PH (trip card, punch, half day or miss punch): the work counts and the PH is credited once more, column "PH worked (extra)". A present PH earns 2.
- Rule 2: not at work on the PH, but not absent the day before or the day after (present, leave, OD or comp off): the PH is credited (H).
- Rule 3: absent (A) the day before and the day after: the PH is not credited and shows A.
- "Before" and "after" skip weekly offs and other holidays. A side not known yet (outside the roster's dates, after today, not read, trip card not verified) never takes the PH away.
- Both roster lines (Trip Card and Bio Matric) follow it before they are compared; the Excel says it. Paid days = present + half day ÷ 2 − half duty cuts ÷ 2 + weekly off + holiday + PH worked + comp off + leave + on duty, so paid days can pass the month's days; Payroll accepts up to twice the month's days.
- `applyHolidayRule` and `lineTotals` in `HR-Pulse-Full-Project/src/rosterModel.ts` hold it; `src/holidayRule.test.ts` checks it.

# Trip card day reads never hold a database connection while waiting for Pulse-II

Owner, 28 Nov 2026 (Gauri Pauni OB 2nd, 1 to 20 Nov).

- The roster's trip card day read (`sharedRead` in `server/mis-attendance.mjs`) no longer holds a database connection while it waits for Pulse-II: it held one of the server's five for up to 22 seconds, under an advisory lock, and the Manual Biometric reads beside it ran out of connections (5 second limit) and read again. The copy is read and written with two short queries; PCs asking the same day on one server share one read. Never hold a pooled connection across a call to another server.
- The day read asks Pulse-II for the one site only (`cut=site`, Pulse-II PR 582). It is still one day per request, two at a time: asking for more at once filled Pulse-II's report queue on 28 Nov 2026 (PR 158). HR Pulse still trims the answer with its own site rule; the other sites of the day come from `misSiteDays`.
- `server/mis-attendance.test.mjs` checks this.

# C-shift biometric OUT belongs to the shift's start date

Owner, 28 November 2026: drivers/operators rotate through three shifts. A C-shift evening IN and next morning OUT are one duty on the IN date; the OUT must not become a separate miss punch in either biometric roster or trip-card comparison. Applies to existing punches too.

- `server/attendance-register.mjs` pairs rotating and unscheduled overnight duties before rating them; raw timestamps remain unchanged. Day reads include adjacent punches, including across month boundaries. Configured overnight timings remain authoritative for late/early marks.
- `dutyVersion` identifies saved automatic biometric sheets calculated with this rule. Older sheets are bypassed and read from raw punches; saved manual locks and HR corrections remain intact. Manual roster reads already calculate from raw punches and then apply corrections.
- `server/attendance-register.test.mjs`, `server/site-register.test.mjs`, `server/biometric-day-store.test.mjs` and `src/nightShiftRoster.test.ts` cover pairing, existing snapshots and comparison. A genuinely missing IN or OUT still needs review.

# Removing a line of Employee Master, and the leaving date

Set by the owner on 23 November 2026: an employee is created, edited and deleted only in HR Pulse.

- Edit employee details has "Remove this line", for a line that should not be in Employee Master (Duplicate line, Wrong entry, Not our employee). Only a login with every HR site (head office, like the Excel import) sees it; it asks once more before removing. The whole line is kept in the audit (`REMOVE`), and a line with a transfer in progress is refused.
- A person who has left is not removed: Status is set to LEFT and the new "Leaving date" is filled, so the history stays and Pulse-II knows from which day the person no longer works.
- Pulse-II takes both within a minute through the change list: a removed person and a LEFT person are no longer matched on new cards there.
- `removeEmployeeMasterRegister` in `HR-Pulse-Full-Project/server/employee-master-register.mjs` and `EmployeeEditDialog` in `src/EmployeeMasterRegister.tsx` hold it; `server/employee-master-remove.test.mjs` and `src/EmployeeMasterRegister.test.tsx` check it.

# A site move made in Pulse-II corrects HR Pulse at once

Set by the owner on 23 November 2026: "it should be two-way ... anything which MIS changes during batch creation should get auto updated in HR employee master also", and no second approval in HR Pulse for it.

- In Pulse-II a card of one site can carry a driver of another site; the Project Manager of the site the worker is leaving gives an OTP and the worker moves from the card's date. Pulse-II sends that move to `POST /api/integrations/mis/site-move` (its own key).
- HR Pulse moves the Employee Master line, and the joined employee if there is one, to the new site; keeps the move as an approved Employee Transfer marked "Pulse-II OTP"; writes the audit; and tells the Site HR of both sites and the Regional HR Head on Telegram (Approval Master › Employee Transfer). Nobody is asked to approve again. If HR disagrees, HR raises a normal transfer.
- A move is taken once (its Pulse-II id). What cannot be placed is answered "held" with the reason and changes nothing: the number on two lines, another name on the number, a person or a site HR Pulse does not have.
- Pulse-II never changes a name, designation, category or status in HR Pulse.
- `HR-Pulse-Full-Project/server/mis-site-move.mjs` holds it; `server/mis-site-move.test.mjs` checks it (run by the deploy through `mis-employee-sync.test.mjs`).

# Pulse-II copies every Employee Master change within a minute

Set by the owner on 23 November 2026: "Pulse HR is now the final authority for employee master. All the creation, edit, and delete will only happen from Pulse HR", copied to Pulse-II "on minute to minute basis".

- Every change of a register line or of a joined employee (Active, Approved or Inactive) gets a running number in `hr_employee_changes`. Two database triggers write it (`HR-Pulse-Full-Project/server/employee-changes-schema.sql`), so no screen, import or later code can change an employee without a line. A trigger never blocks HR's own save, and HR Pulse starts even when the list cannot be made.
- Pulse-II asks `GET /api/integrations/mis/employee-changes?after=N` (its own key, read only) and gets the numbers that changed, the highest number read, and every line those people have now; no line left means the person was removed. The people changed in the last ten minutes are given again, because a change saved late can carry an earlier number.
- The copy carries work details only: Employee ID, name, region, site, department, designation, category, status, reporting to, contact, leaving date and working hours. Aadhaar, bank, salary and documents are never sent in this copy. The one exception is the salary details feed below, for Pulse-II's salary master only.
- A joining form replaces the register line of the same number only when it is the same person; a form on somebody else's number is sent beside that line, and Pulse-II then changes nobody.
- `server/mis-employee-sync.mjs` holds the feed; `server/mis-employee-sync.test.mjs` checks it. Do not change an employee by a path that the two triggers do not see (another table), and do not drop `hr_employee_changes`.

# One employee number, one person

Set by the owner on 23 November 2026: HR Pulse is the final authority for Employee Master, and Pulse-II books every trip card, attendance day and salary line by the employee number.

- A new joiner's number is the first one nobody holds above the old numbering (`NUMBER_FLOOR` 22500, so the first is CMLL22501). The Employee Master register, the joining forms and the reserved numbers all count, and CMPL123 = CMLL123 = 123. Before this, numbers were counted from the joining forms alone and landed on working drivers' numbers.
- The series stays five digits (owner, 27 Nov 2026: start at 22501). A form or reserved number longer than that (`NUMBER_CEILING` 99999; CMLL123456816 was typed by mistake and every new code became CMLL123456817) never moves the count, and such a reservation is given up when the same Aadhaar asks again.
- A joining form cannot be saved under a number that belongs to another person (the same person rejoining may keep the number). Forms saved before this rule are not blocked when edited without changing the number.
- A register line cannot be given an ID that is not a number ("CMLL6665/1" is refused) or a number another line or another person's form holds. An unchanged ID never blocks an edit, so a line can still be corrected.
- The register's Excel import does not add a second line for a number that is already on another line, or twice in the file; the message says how many were not added.
- `HR-Pulse-Full-Project/server/employee-number.mjs` holds the rule; `server/employee-number.test.mjs` checks it (run by the deploy through `employee-master-register.test.mjs`). Never count a new number from the joining forms alone again.

# Notifications go to the assigned user only, never to the sender

Set by the owner on 20 November 2026.

- Whoever submits, sends a result, approves or rejects a form never gets that form's notification: no Telegram message popup on screen and no Telegram message from the bot.
- The notification goes only to the users assigned to the next step (by Telegram, and by the "Waiting for your approval" popup when they open the form). The sender sees one short line, such as "Sent to PM on Telegram.", or the reason it could not be delivered.
- A Telegram preview may still open when the user presses a button for it on purpose (a candidate's "Telegram message", "Telegram: today's pass list").
- Vehicle trials: `notifySent` in `HR-Pulse-Full-Project/src/trial-workflow-preview/mount.ts` and `notSender` in `HR-Pulse-Full-Project/server/telegram.mjs` hold the rule; `workflow.test.ts` and `server/trial-routing.test.mjs` check it. New forms and approval flows follow the same rule.

# Vehicle trial approval route

Set by the owner on 20 November 2026: Site HR → Driver Trainer → PM → Office HR → Regional HR → Directors (final) → cleared to join, then the employee is made Active.

- Regional HR is fixed per region: NCL (Jayant, Dudhichua East, Dudhichua West) → Vinod Pinjarkar (CMPL3399); WCL (Sasti, Majri, Dhuptala, Gauri Pauni) → Virat Singh (CMPL18114). Directors (any one): Mohit, Manish, Rahul Chadda.
- `HR-Pulse-Full-Project/server/trial-routing.mjs` holds it for vehicle trials only; leave and joining approvals keep the saved site hierarchy.
- Owner, 21 Nov 2026: the PM approves directly, like the Driver Trainer, at every site: Approve / Reject in HRMS › Trial Status or Approve / Decline on the CALIBER Trial Status bot. There is no PM OTP and Office HR is not asked to request one.
- Owner, 21 Nov 2026: Directors approve two ways. Normally any one Director approves directly (Approve in HRMS › Trial Status, or Approve / Decline on the CALIBER Trial Status bot, sent to all three when Regional HR approves). The OTP is the backup for when they are out of station: Office HR is told at the same time, presses "Request OTP from Directors", a Director tells the OTP to Office HR, who enters it; the Approve buttons already sent stay valid. `OTP_ROLES` in `server/telegram.mjs` and `src/trial-workflow-preview/records.ts` lists who has the OTP backup; `server/trial-status-bot.test.mjs` and `src/trial-workflow-preview/workflow.test.ts` check it.

# Leave approval route and the CALIBER Leave Request bot

Set by the owner on 20 November 2026.

- Every site and office uses one leave route: the employee raises their own leave → HOD (concerned) → Directors (approve by OTP) → Regional HR (final approval). There is no PM step, and the site HR Manager no longer raises leave for others (OD and gate passes are unchanged).
- Directors approve two ways (owner, 21 Nov 2026): when the HOD approves, the Directors are told on the Leave Request bot and any one approves or rejects in HRMS › Approvals. The OTP is the backup when they are out of station: Regional HR is told at the same time and can press "Request OTP from Directors"; any one Director gets the OTP on the bot and tells it to Regional HR, who enters it. 15 minutes, single use, five wrong tries.
- Nobody approves their own leave: an HOD's own leave skips the HOD step; a Director's leave goes to the other Directors.
- Leave messages go out on @CMLLLeaveRequestBot (`TELEGRAM_LEAVE_REQUEST_BOT_TOKEN`, `_BOT_USERNAME`, `_WEBHOOK_SECRET`), only to the next step; the employee gets the final result. Before the token is set, the old leave bot route is used.
- Approval Master › Leave Request bot lists every employee with a Pulse login and every leave approver, and sends each a personal join link (through an HR bot they already use, or copied to forward on WhatsApp).
- `HR-Pulse-Full-Project/server/leave-request-bot.mjs` holds the route; `server/leave-request-bot.test.mjs` and `src/LeaveRequestFlow.test.tsx` check it.

# New employee route and the CALIBER Employee Track bot

Set by the owner on 21 November 2026. It replaces the joining routes of 20 November (Site HR → PM / HOD → Office HR → Regional HR → Directors, and office HR → office HR Manager → Directors) for every newly added employee: site staff, drivers / operators, Nagpur office and Chandrapur HO.

- Route: Site HR initiates the form → Regional HR → Directors (approve by OTP) → the employee becomes Active. No Driver Trainer step.
- OB / COAL sites (owner, 21 Nov 2026, evening; replaces "No PM / HOD or Office HR step" for them): Site HR initiates → Site PM → Office HR → Regional HR → Directors. Site PM ("Project Manager") and Office HR come from the site's Approval Master › Hierarchy and approve normally (Approve / Reject, like the vehicle trial form). While either is not set, Submit Employee stops with "Set the Site PM (Project Manager) and Office HR for <site> in Approval Master › Hierarchy…" instead of a draft. The two offices keep office HR → office HR Manager → Directors. `missingTrackApprovers` and `employeeTrackSteps` in `server/employee-track.mjs` hold it.
- Site HR is the site's "HR Manager" in Approval Master › Hierarchy; when that person submits, the submission is their step. Anyone else who submits still needs Site HR's approval first. For the two offices the office HR initiates and the office's HR Manager is Regional HR (Chandrapur HO: Virat Singh; Nagpur office: the saved HR Manager, default Vinod Pinjarkar).
- Regional HR is fixed per region (`server/site-staff-routing.mjs`): NCL → Vinod Pinjarkar, WCL → Virat Singh. Directors (any one): Mohit, Manish, Rahul Chadda.
- Directors approve two ways (owner, 21 Nov 2026): Regional HR's approval sends the Directors the form on the Employee Track bot with Approve / Reject buttons and an OTP. Any one Director taps Approve (or approves in HRMS › Approvals / the pop-up) and the employee becomes Active. The OTP is the backup when they are out of station: a Director tells it to Regional HR, who enters it in HRMS › Approvals (or the pop-up). 15 minutes, single use, five wrong tries, "Resend OTP".
- Messages go out on the CALIBER Employee Track bot (`TELEGRAM_EMPLOYEE_TRACK_BOT_TOKEN`, `_BOT_USERNAME`, `_WEBHOOK_SECRET`), only to the next step, never to the sender; Site HR gets the result. Before the token and username are set, the old Nagpur Employee Addition bot route is used.
- Approval Master › Employee Track bot lists everyone on the route and sends each a personal join link (through an HR bot they already use, or copied to forward on WhatsApp).
- Forms already in progress keep the route they were submitted with.
- `HR-Pulse-Full-Project/server/employee-track.mjs` holds the route; `server/employee-track.test.mjs` checks it.

# Batch trial approvals: Yes / No per candidate on Telegram

Set by the owner on 21 November 2026.

- When a vehicle trial batch (two or more candidates) reaches the PM, Office HR, Regional HR or the Directors on the CALIBER Trial Status bot, each candidate has its own ✅ Yes / ❌ No buttons and the message ends with "Submit". Every candidate starts on Yes; Submit sends the Yes candidates to the next step and rejects the No candidates.
- Each approver's ticks are kept apart, so two Directors ticking at once do not change each other's choice. One candidate keeps the plain Approve / Decline buttons, and batches above 45 candidates keep Approve / Decline for all (Telegram's button limit).
- HRMS › Trial Status already lets each approver select forms before Approve / Reject, and the Driver Trainer marks PASS / FAIL per candidate there.
- `trialGroupMarkup` and `parseTrialCallback` in `HR-Pulse-Full-Project/server/telegram.mjs` hold it; `server/trial-batch-picks.test.mjs` checks it.

# Directors' decision on a vehicle trial is final

Set by the owner on 21 November 2026.

- Once any Director approves (cleared to join) or rejects a candidate, that trial form is closed: nobody can change it, enter a new trial result or send it for approval again. The server refuses it with "The Directors have already given the final decision on this candidate."
- A candidate the Directors rejected cannot be sent through a fresh trial either (same Aadhaar number), on the server and in Site HR's Part 1 form. A rejection at an earlier step (PM, Office HR, Regional HR) still allows a new trial.
- `directorDecided` in `HR-Pulse-Full-Project/server/trial-review.mjs` and `src/trial-workflow-preview/records.ts` holds it; `server/trial-director-final.test.mjs` and `src/trial-workflow-preview/director-final.test.ts` check it.

# Smart Print on the vehicle trial form

Set by the owner on 21 November 2026: the trial form window (HRMS › Trial Status, a candidate's form) has a Smart Print button with the same features as Pulse's Smart Print.

- Tick the sections to print (Part 1 candidate details, photo, document check, Part 2 trial result, approvals, approval notes); all are ticked by default and the same selection is used for printing, PDF and Excel. Named layouts can be saved, printed and deleted (kept per login in this browser).
- Print asks the page size (A4 / A3, portrait or landscape), then pages, sides and copies. Print/Export downloads a PDF (page size asked) or Excel. Pages never cut a line in half.
- The printer is chosen in the browser's print window (HR has no print helper); copies and the page selection are applied to the pages sent there.
- `HR-Pulse-Full-Project/src/trial-workflow-preview/formSmartPrint.ts` holds it and reads the form's values from `views.ts` (`candidateDetails`, `resultDetails`, `approvalSigns`), so the print always matches the form; `formSmartPrint.test.ts` checks it.

# No separate joining OTP on Submit Employee

Set by the owner on 21 November 2026.

- Submit Employee (Document Checklist) saves the employee straight into the saved hierarchy route (Approval Master › Trial Hierarchy, Employee Track bot). It never opens the "Joining approval – Telegram" OTP pop-up.
- Approval Master has no "Joining Approval" tab; `joiningApprovers` in `HR-Pulse-Full-Project/server/telegram.mjs` always reports it switched off, whatever the old setting says.

# Completed Form shows every approved employee in the user's sites

Set by the owner on 21 November 2026.

- Employee Master › Completed Form lists every fully approved employee form in the sites the user's Pulse login covers, whoever submitted or approved it (up to the latest 2000). It still needs Approval Management access.
- Employee Verify lists only the user's own employee forms (submitted by them or waiting for them) that are not yet fully approved, so leave, OD and gate pass requests never push them out of its latest-200 list.
- `completedEmployees` and `employeeApprovals` in `HR-Pulse-Full-Project/server/service.mjs` (`/api/approvals/completed-employees`, `/api/approvals/employees`) hold it; `server/completed-employees.test.mjs` and `src/ApprovalReview.test.tsx` check it.

# Joining form takes region, site and department from the top selection

Set by the owner on 21 November 2026.

- On Employee Master › Add Temp. Employee, whatever is chosen in the top bar (region, site, department, sub-department, designation) is filled into the joining form as read-only text (Joining Category, Site, Department, Sub-department, Designation). The form shows a dropdown for one of these only while it is still empty at the top.
- For OB / COAL the top bar offers only the regions and sites in the login's Pulse site rights (`/api/telegram/trial-scope`, falling back to the session's site permission); a login with one region or one site gets it filled in by itself.
- `Field` (`locked`) and `permittedSites` in `HR-Pulse-Full-Project/src/EmployeeLocation.tsx` and `src/siteRights.ts` hold it; `src/EmployeeLocation.test.tsx` checks it.

# Submit Employee always reaches the approval route

Set by the owner on 21 November 2026.

- Submit Employee (Document Checklist) sends the new employee into approval whenever the site has a route: every NCL and WCL region site and the two offices use the new employee route; NCL / WCL sites need their Site PM and Office HR saved in Approval Master › Hierarchy (a clear message says so), the offices need no saved hierarchy; any other site needs an enabled saved hierarchy, else it stays a draft.
- A missing saved hierarchy never blocks a new employee on the fixed route (`employeeHierarchy(..., {optional:true})` in `server/joining-hierarchy.mjs`). Once the Directors approve, the form shows in Completed Form.
- `importEmployees` in `HR-Pulse-Full-Project/server/service.mjs` holds it; `server/joining-submit-route.test.mjs` checks it.

# Employee must be at least 18 years old

Set by the owner on 21 November 2026.

- On the joining form (Employee Master › Add Temp. Employee), the employee's own Date of Birth must give an age of at least 18 years as of today's date in India. A younger date, or a date after today, shows "Age must be at least 18 years as of today (born on or before DD/MM/YYYY)" under the box, blocks Next / Submit, and the calendar does not offer later dates.
- The server refuses the same on Submit Employee and trial handoff ("Date of Birth: age must be at least 18 years…"). Drafts still save. Family members' dates of birth have no age rule.
- `minimumAgeMessage` / `latestBirthDate` in `HR-Pulse-Full-Project/src/age.ts` (used through `minAge` on `FormInput`) and `underageBirthDate` in `server/joining-required.mjs` hold it; `src/dobMinimumAge.test.tsx` and `server/joining-min-age.test.mjs` check it.

# PM logins see only approval menus

Set by the owner on 21 November 2026.

- A PM (Project Manager) login sees one HRMS menu, Approval Management, with Trial Approvals (Trial Status queue), Employee Verify (new employees at the Site PM step), Transfer Approvals and All Approvals. No Dashboard, Employee Master (Add Temp. Employee, Rejoining, Leave / OD / Gatepass, Employee Transfer forms), masters, payroll or reports, whatever menus Pulse assigned.
- A login is a PM when its Pulse role is "PM" / "Project Manager", or every HR trial assignment it has is PM.
- `isProjectManager` in `HR-Pulse-Full-Project/src/pmAccess.ts` and `pmOnly` in `src/Workspace.tsx` hold it; `src/pmAccess.test.tsx` checks it.
- The server refuses employee creation, import, edits, submission, deletion and Aadhaar scanning from a PM login (403, "A PM login can only approve employees…"), whatever menus Pulse assigned; approvals need only Approval Management and stay open. `isProjectManager` in `HR-Pulse-Full-Project/server/pm-access.mjs` (used by `canWrite` in `server/modules.mjs`) holds it; `server/pm-employee-write.test.mjs` checks it.

# Every HR login sees every HRMS menu

Set by the owner on 22 November 2026 (latest), while the HRMS is still being built. It replaces that day's earlier rules "Site logins never see Corporate / HO" and "Site HR sees only OB / COAL, Trial Form, Leave / OD / Gatepass and Employee Transfer".

- Every HR login (site HR, the site's HR Manager, HR executives at the OB / COAL sites, office HR, regional HR) sees every HRMS menu and sub menu, whatever menus Pulse assigned: Dashboard, Employee Master with Corporate / HO, OB / COAL, Trial Form, Employee Management, Leave / OD / Gatepass and Employee Transfer, Attendance, Payroll, Master Configuration, Approval Master and the rest. A saved menu is kept; nothing forces OB / COAL.
- The server gives these logins every desktop menu at sign-in (`withAllHrMenus` in `HR-Pulse-Full-Project/server/hr-staff-access.mjs`, used by `server/auth.mjs`), so the pages work as well as show. Site rights are unchanged: a site login still sees only its sites' records, and edits that need unrestricted site access still need it.
- An HR login is any HRMS login that is not a PM, not leave-only, and has a Pulse HR menu other than Leave / OD / Gatepass, a role naming HR, or a Site HR / Office HR / Regional HR / HR Manager / Trial Admin trial assignment.
- PM logins keep their approvals-only menu. Leave-only logins and employees whose only Pulse menu is Leave / OD / Gatepass keep only their own request forms (`leaveMenuOnly` in `server/modules.mjs`).
- `server/hr-staff-access.test.mjs`, `src/siteHrMenus.test.tsx` and `src/siteOnlyCorporate.test.tsx` check it. `siteHrOnly` / `officeOrRegionalHr` in `src/siteHrAccess.ts` and `siteOnlyLogin` in `src/siteRights.ts` are no longer used by the sidebar; they stay for when the owner narrows site HR again.

# Top bar never overlaps

Set by the owner on 23 November 2026: with the side menu open, Sign out sat on top of the clock and date.

- The top bar (`workspace-header` in `HR-Pulse-Full-Project/src/Workspace.tsx`) measures its own width, because the side menu open, closed or on auto-hide all change it, and gives way in this order as it narrows: "Operations ›", a smaller clock, the menu button's words, Sign out's words (the door stays), then the clock moves to a second line. A long page name ends in "…" and shows in full on hover.
- Sign out, the clock and date, the page name and the Day / Night, search, directory and notification buttons never sit on top of each other and never run off the right edge, at any window width.
- The rules are the "Top bar" block in `HR-Pulse-Full-Project/src/styles.css` (`@container hr-header`); the widths there are the bar's own inner width, not the window's. Keep the `header-row` wrapper: the bar cannot restyle itself from its own width without it.
- After any change to the top bar, check every window width from 320 to 1920 px with the menu open and closed (a long and a short page name, Day and Night) in a browser. `src/headerLayout.test.tsx` keeps the `header-row` structure but cannot measure layout.

# No temperature sign

Set by the owner on 23 November 2026: "remove the temperature sign from all the websites. I don't require that."

- The top bar shows no temperature chip (it was a fixed "(28°C) 81.9°F", not a live reading). The same was removed from Pulse and Pulse-II.
- Do not add a temperature or weather sign back unless the owner asks. `src/App.test.tsx` checks the chip is gone.

# Deleting a biometric machine: no approval

Set by the owner on 23 November 2026: every saved machine in Attendance Management › Biometric machines has Delete. The same day the owner removed the Telegram approval / OTP that was first built for it ("No approval at all").

- Delete (HR administrators without a site restriction) opens a window with the machine's details; Delete machine removes it at once. Cancel deletes nothing. No Telegram message, no OTP, no approver setting (MACHINE_DELETE_APPROVERS is no longer read).
- Deleting removes the machine and cancels its open fetches. Punches already received, names on the machine and employee links stay. Every delete goes into the audit log (DELETE_ATTENDANCE_DEVICE).
- `HR-Pulse-Full-Project/server/machine-delete.mjs` and `src/MachineDeleteDialog.tsx` hold it. `server/machine-delete.test.mjs` and `src/BiometricMachines.test.tsx` check it. Do not add an approval back unless the owner asks.

# Trip card attendance has one master: Pulse-II

Set by the owner on 27 November 2026: "MIS will be the primary master for HR to fetch in the roster. And if MIS gives the data to HR, and if HR makes any changes, it has to be through OTP. If HR makes absent as present or present as absent, then the same has to be re-updated in MIS also." For present to absent on a card that is right: "Yes, keep the card".

Why: driver CMPL8812 (Majri OC, 8 Nov 2026) stood on a trip card in Pulse-II and was missing in the Attendance roster here. Pulse-II was sending his duties; HR Pulse was showing a copy it had saved earlier.

- Who was present on a trip card (person, site, date, shift) is decided only in Pulse-II. HR Pulse shows what Pulse-II sends and keeps no present / absent of its own. Biometric punches and their corrections stay HR Pulse's.
- A saved day (Save trip cards, `hr_trip_card_days`) is only a faster way to open the roster. Pulse-II signs every site-day it sends (`days` in the feed); the signature is kept with the saved day (`mis_signature`), and the roster shows a saved day only while Pulse-II still gives the same signature (`checkSavedTripCards` in `src/rosterData.ts`, one small question, `attendance/mis/days`). A day that changed in Pulse-II after it was saved is read from Pulse-II again by itself and the page says which days. A day saved before days were signed (before 27 Nov 2026) cannot be compared: it is shown as saved and named on the page until somebody presses Fetch again and Save trip cards once. Such days are not all read again by themselves: on 27 Nov that put twenty MIS reads beside the Manual Biometric read on M.B-Trip card Mismatch and the biometric read timed out. The question to Pulse-II is asked once, waits 15 seconds at most and is never retried; when it is not answered the saved days are shown and the page says they were not checked. Never add another stored copy of trip card attendance.
- A present / absent change is made in Pulse-II, with the OTP of the RHR of the site's region: Trip cards & driver logbooks has **Mark absent (OTP)** on a duty, **Take back (OTP)** on a change, and **Mark present (OTP)** for a person with no card (`src/MisAttendanceChange.tsx`; server `mis/change`, `mis/change/verify`, `mis/changes` in `server/mis-attendance.mjs`). HR Pulse only passes it on with the user's own grant and writes an audit line; what Pulse-II refuses is shown in its own words. Absent keeps the trip card in Pulse-II; present makes a Present entry there.
- Duty times too (owner, 28 Nov 2026, on times corrected only in HR Pulse: "Yes, send to MIS"): **Duty times (OTP)** on a present duty sends mark `times` with `start` / `end` to Pulse-II, and **Take back times (OTP)** sends `card-times`. Pulse-II keeps them and sends the duty on those times (`performance` start / end, `hrTimes` on the duty line, part of the day's signature, `supports` holds `duty-times`). HR Pulse never applies times of its own.
- `hr_mis_attendance_corrections` is no longer written: the server refuses every new correction (`mis/correction`). An old one, absent, pending or duty times, is shown on the duty ("Earlier HR-only … is not applied") and no longer changes anything; HR sets it again in Pulse-II with an OTP.
- A trip card code that differs from the register only in its prefix (CMPL8812 / CMLL8812) is the same person when the number, the name and the site agree, and two written forms of one code add their days together instead of the second replacing the first (`buildRoster` in `src/rosterModel.ts`).
- Pulse-II also names the days that changed (owner, 28 Nov 2026: "either re-read by itself, or any change made by MIS department, then upon update by them should auto update the hr saved days also", then "now build the MIS push and nightly check also"; `server/mis-trip-card-days.mjs`, tested in `server/trip-card-store.test.mjs`). Why: on 28 Nov 2026 the Trip card tab of Majri OC showed 781 employees from a copy saved on 22 Nov and 749 after a fresh read. Every two minutes Pulse-II sends the site-days whose cards, batches, Present entries or OTP changes moved (`POST /api/integrations/mis/trip-card-days/changed`), and once a night it reads the list of saved days (`GET /api/integrations/mis/trip-card-days`, no cards) and names every one that is not what it holds, or was saved before days were signed. Both use Pulse-II's key (`MIS_SYNC_KEY`). A named day gets `mis_changed_at`; `attendance/trip-cards` no longer hands such a day to the roster (it is listed under `changed`), so the roster reads it from Pulse-II like a day never saved, and Save trip cards stores the new copy and clears the mark. Never delete a saved day for this, and never read Pulse-II from these two routes. A signed day is found by the Pulse-II site key inside its signature; an unsigned one by `sameSite`.
- Works with a Pulse-II that does not sign yet: the saved days are then shown as before and the change buttons say Pulse-II is not ready.
- Not built yet: a list of the cards Pulse-II could not give to one person (the feed's `exceptions`) and of duties whose person has no line in HR Pulse.
- `server/mis-attendance-master.test.mjs` (run by the deploy), `src/MisAttendance.test.tsx` and `src/rosterModel.test.tsx` check this.

# Trip card batch approval bot

Asked for on 29 November 2026 and first tried as a bot on one PC: a trip card batch closed in Pulse-II is approved on Telegram by Site HR → Office HR → RHR → Director.

- One closing of one batch is one request, whatever the number of trip cards. Every notification is personal (the person's own chat with the bot), and only the people of the current step get it, with **Approve Request** / **Decline Request**. A step can have several people (the three Directors): each gets it and any one decides.
- After each approval only the next step is told. The Director's approval ends it and the closing notice goes to everyone of the four steps. A decline stops the chain and the people who had approved are told.
- The approval holds nothing back: attendance, the HR feed and the reports work as before. It is a record of who approved, kept in `hr_trip_batch_requests`.
- Pulse-II tells HR Pulse when a batch is closed or reopened: `POST /api/integrations/mis/trip-batch`, signed with `MIS_SYNC_KEY` as a site move is, taken once by its id. A reopened batch withdraws its request; closing it again raises a new one (the request is keyed by Pulse-II's batch id and its closing number).
- The bot is its own Telegram bot: `TELEGRAM_TRIP_BATCH_BOT_TOKEN` and `TELEGRAM_TRIP_BATCH_WEBHOOK_SECRET` (webhook `/api/telegram/trip-batch-webhook`, registered at start-up). Until both are set nothing is sent and Pulse-II is answered "skipped".
- Who approves for which site is the Azure setting `TRIP_BATCH_APPROVERS` (JSON: site, then `siteHr`, `officeHr`, `rhr`, `director` with a name and a mobile number each; the format is at the top of `server/trip-batch-bot.mjs`). A site that is not in it, or has a step with nobody, is not switched on. Jayant OB East and West are one site. Never put the names and numbers in the code or in git.
- The list is read with its double quotes, without them, with them escaped, or as base64 (`parseApproverText`): on 30 Nov 2026 the saved value was right and every approver was still told "not in the list". `/api/health` shows `tripBatch` in counts only (bot set up, how the list was read, sites, people); when no list could be read the bot says so instead of blaming the person's number.
- A bot cannot message a mobile number: each approver opens the bot once, presses Start and taps "Share my mobile number"; Telegram confirms the number is theirs (`hr_trip_batch_links`). Typing the number does not link. A batch closed before a person linked reaches them when they do.
- Two taps at the same moment: only one counts (the request is saved with its version before anyone is told). No pooled connection is held while Telegram is called.
- Not built: a screen for the approver list, a reminder when a request waits, and "approved from system" (Pulse-II has no such step).
- `server/trip-batch-flow.mjs` holds the rules, `server/trip-batch-bot.mjs` the database and Telegram; `server/trip-batch-bot.test.mjs` (run by the deploy) checks them.
