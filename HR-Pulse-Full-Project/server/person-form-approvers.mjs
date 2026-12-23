/* Who gives the OTPs of the employee form (person-form.mjs). Owner, 22–23 Dec 2026, on the mockup "Employees and where
   their data came from" (Sr 3 Form & OTP approvals, Sr 4 Site HR & RHR), with Site_HR_List.xlsx:
     "any hr user can fill and site hr otp will send to rhr otp and only rhr can do multiple sanction with single otp"
     "if site hr fills then he can take direct otp from rhr no dual otp required. only if their junior fills a form then
      site hr will give otp and then rhr."
     "Nagpur CO will be vinod and for, Lalpet and Chandrapur Site HR is Virat" (the RHR is the Site HR there: one OTP)
     "Vinod - CMLL3399 / Virat - CMPL18114 (ERP ID)" … "also pull thier mobile no from system caliber id"
   The Site HR of a mine is found by the site's code; the names in the list are the owner's (Excel) names of the mines.
   The mobile shown is the one in the Employee Master for the Caliber ID. The list's mobile numbers are not kept here:
   this file is in a public repository. */
export const PERSON_FORM_SITE_HR = Object.freeze([
  {employeeId: 'CMLL17814', name: 'Adapa Lakshmana Rao', username: 'adapalakshmanarao', site: 'Dhoptala OC (2nd)', sites: ['WCL-DHOPTALA']},
  {employeeId: 'CMLL9600', name: 'Deepak Noriya', username: 'deepaknoriya', site: 'Sasti OC', sites: ['WCL-SASTI']},
  {employeeId: 'CMLL13410', name: 'Ankit Tiwari', username: 'ankittiwari', site: 'Dudhichua East OC', sites: ['NCL-DUDE']},
  {employeeId: 'CMLL3922', name: 'Yogesh Laxman Sorte', username: 'yogeshlaxmansorte', site: 'Dudhichua OC', sites: ['NCL-DUDW']},
  {employeeId: 'CMLL8151', name: 'Manohar Sheshrao Deoke', username: 'manoharsheshraodeoke', site: 'Majri OC', sites: ['WCL-MAJRI']},
  {employeeId: 'CMLL5209', name: 'Amit Singh Raghuwanshi', username: 'amitsinghraghuwanshi', site: 'Jayant OC', sites: ['NCL-JAYANT', 'NCL-JAYANT-W']},
  {employeeId: 'CMLL15630', name: 'Dhananjay Jaiswal', username: 'dhananjayjaiswal', site: 'Gauri Pauni OC (2nd)', sites: ['WCL-GAURI', 'WCL-GAURI-PAUNI']},
]);

/* The two RHRs, with their Caliber IDs. Their mobiles are read from the Employee Master by that ID. */
export const PERSON_FORM_RHR = Object.freeze({
  vinodpinjarkar: {name: 'Vinod Pinjarkar', username: 'vinodpinjarkar', employeeId: 'CMLL3399'},
  viratsingh: {name: 'Virat Singh', username: 'viratsingh', employeeId: 'CMPL18114'},
});
/* The offices and Lalpet have no Site HR of their own: the RHR is their Site HR, so his one OTP is enough. */
export const RHR_IS_SITE_HR = Object.freeze({'CMLL-CO': 'vinodpinjarkar', 'CMLL-HO': 'viratsingh', 'WCL-LALPETH': 'viratsingh'});

const norm = value => String(value ?? '').trim().toLowerCase();
/** The Site HR of a site code, or null (an office or Lalpet, or a site not on the list). */
export const personFormSiteHr = code => PERSON_FORM_SITE_HR.find(one => one.sites.includes(String(code || '').toUpperCase())) || null;
/** The RHR of an office or Lalpet, or null. */
export const officeRhr = code => PERSON_FORM_RHR[RHR_IS_SITE_HR[String(code || '').toUpperCase()]] || null;
/** Is this login the Site HR of the site? */
export const isSiteHrOf = (actor, code) => norm(personFormSiteHr(code)?.username) === norm(actor) && Boolean(norm(actor));

/* CMLL3399, CMPL18114 and 18114 name the same person: the number decides. */
const idNumber = value => String(value || '').toUpperCase().replace(/^(CMLL|CMPL)/, '').replace(/^0+/, '');
/** The mobile of a Caliber ID on the Employee Master (people from loadPeople), else the fallback. */
export function mobileOf(people, employeeId, fallback = '') {
  const want = idNumber(employeeId);
  if (want && people) for (const person of people) if (idNumber(person.code) === want && /\d{10}/.test(String(person.mobile || '').replace(/\D/g, ''))) return String(person.mobile).replace(/\D/g, '').slice(-10);
  return fallback;
}
