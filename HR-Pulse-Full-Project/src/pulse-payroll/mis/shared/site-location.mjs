export const SITE_ALIASES = new Map([
  ["sasti ii", "sasti ob"],
  ["sasti", "sasti ob"],
  ["majri", "majri ob"],
  ["majri ii", "majri ob"],
  ["majri o b", "majri ob"],
  ["dhoptala ii", "dhoptala ob 2nd"],
  ["dhoptala ob", "dhoptala ob 2nd"],
  ["gauri pauni", "gauri pauni ob 2nd"],
  // "Gauri Pauni OC" without "(2nd)" is the same mine, as "Dhoptala OB" is Dhoptala OB (2nd): there is one Gauri Pauni
  // site. HR Pulse's Site Master writes it so, and a worker who joined through HR Pulse's joining form was added here
  // under that name; a card of Gauri Pauni OC (2nd) then refused the person as being of another site (owner, 18 Dec
  // 2026, CMLL22675 on an ELB card: "This number is not at gauri pauni ob 2nd").
  ["gauri pauni ob", "gauri pauni ob 2nd"],
  ["gouri pauni ob", "gauri pauni ob 2nd"],
  ["gouri pouni ob", "gauri pauni ob 2nd"],
  ["gouri ob", "gauri pauni ob 2nd"],
  ["gouri pouni", "gauri pauni ob 2nd"],
  ["gouri pouni ob 2nd", "gauri pauni ob 2nd"],
  ["lalpeth", "lalpeth ob"],
  ["lalpeth ii", "lalpeth ob"],
  ["jayant", "jayant ob"],
  // "Jayant OB 2nd" was merged into "Jayant OB" on 2026-09-16; every old spelling of it now resolves there.
  ["jayant ob 2nd", "jayant ob"],
  ["jayant 2nd", "jayant ob"],
  ["jayant ob 2", "jayant ob"],
  ["jayant ii", "jayant ob"],
  ["jayant ob ii", "jayant ob"],
  ["dudhichua west", "dudhichua ob"],
  ["dudichua ob west", "dudhichua ob"],
  ["dudhichua east", "dudhichua east ob"],
  ["dudhicua east", "dudhichua east ob"],
  ["dudhicua east ob", "dudhichua east ob"],
  // HR's master writes the two Dudhichua sites as "Dudhichua OB East" and "Dudhichua OB West".
  ["dudhichua ob east", "dudhichua east ob"],
  ["dudhichua ob west", "dudhichua ob"],
]);

// The answer for a text is remembered (6 Dec 2026): the report builds ask for the same few site names once or more for
// every card and line, and the five replacements below were 16 to 19% of the time of a week's attendance build. The same
// text always gives the same answer (nothing changes SITE_ALIASES while the server runs), so remembering it changes none.
const canonicalNames = new Map();
const CANONICAL_NAMES_KEPT = 5000;

export function canonicalSiteName(value = "") {
  if (typeof value === "string") {
    const held = canonicalNames.get(value);
    if (held !== undefined) return held;
    const name = canonicalSiteNameOf(value);
    if (canonicalNames.size >= CANONICAL_NAMES_KEPT) canonicalNames.clear();
    canonicalNames.set(value, name);
    return name;
  }
  return canonicalSiteNameOf(value);
}

function canonicalSiteNameOf(value) {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\(\s*2nd\s*\)/g, " 2nd")
    .replace(/[^a-z0-9]+/g, " ")
    // Preserve stable site identity while accepting the renamed OC labels.
    .replace(/\boc\b/g, "ob")
    .trim()
    .replace(/\s+/g, " ");
  return SITE_ALIASES.get(normalized) || normalized;
}

const firstSiteValue = (...values) => values.map((value) => String(value ?? "").trim()).find(Boolean) || "";

// Equipment follows its current master location. User assignment is a separate,
// site-first concept; neither helper changes the stored source fields.
export function equipmentSiteName(record = {}) {
  return firstSiteValue(record?.currentLocation, record?.location, record?.site);
}

export function assignedUserSiteName(user = {}) {
  return firstSiteValue(user?.site, user?.location, user?.currentLocation);
}

export function userSessionLocationName(user = {}, roleLabel = "") {
  const accessLevel = firstSiteValue(roleLabel, user?.adminLevel, user?.permissions?.adminLevel).toLowerCase();
  const designation = [user?.designation, user?.role, user?.assignedRole, user?.userGroup, user?.department, user?.managerRole]
    .flatMap((value) => Array.isArray(value) ? value : [value])
    .map((value) => String(value ?? "").trim().toLowerCase())
    .filter(Boolean)
    .join(" ");
  if (["admin", "super admin"].includes(accessLevel) || designation.includes("director")) return "All locations";

  const assignedSite = assignedUserSiteName(user);
  if (assignedSite) return assignedSite;

  const managerSites = (Array.isArray(user?.managerSites) ? user.managerSites : String(user?.managerSites ?? "").split("|"))
    .map((value) => String(value ?? "").trim())
    .filter(Boolean);
  if (managerSites.length) return managerSites.join(" | ");

  const region = firstSiteValue(user?.managerRegion, user?.region);
  if (region && region.toLowerCase() !== "all") return `${region} region`;

  return region.toLowerCase() === "all" ? "All locations" : "Not assigned";
}

export function recordBelongsToSite(record, site) {
  const selectedSite = canonicalSiteName(site);
  return Boolean(selectedSite) && canonicalSiteName(equipmentSiteName(record)) === selectedSite;
}

export function recordsForSite(records = [], site = "") {
  const sites = (Array.isArray(site) ? site : String(site || "").split("|")).map(canonicalSiteName).filter(Boolean);
  return records.filter((record) => sites.some((selectedSite) => recordBelongsToSite(record, selectedSite)));
}
