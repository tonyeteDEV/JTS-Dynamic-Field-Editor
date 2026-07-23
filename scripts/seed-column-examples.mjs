// Replaces the generic "N Column Demo" sample data with realistic categories that happen to
// have 4/6/9/16 fields, matching the 1/2/3/4 column example tabs on the Dynamic Field Demo form.
import { loadSecrets, createClient } from "./lib/dataverse-client.mjs";

const secrets = loadSecrets(import.meta.url);
const api = await createClient(secrets);

console.log("Removing any existing column-example data (safe to re-run)...");
const namesFilter = ["Quick Inquiry", "Vehicle Details", "Property Listing", "Employee Onboarding"]
  .map((n) => `jts_name eq '${n}'`)
  .concat(["contains(jts_name,'Column Demo')"]) // older name pattern, for upgrades
  .join(" or ");
const oldCategories = await api("GET", `/jts_categories?$select=jts_categoryid,jts_name&$filter=${namesFilter}`);
for (const cat of oldCategories.value) {
  const fields = await api("GET", `/jts_categoryfields?$select=jts_categoryfieldid&$filter=_jts_category_value eq ${cat.jts_categoryid}`);
  for (const f of fields.value) await api("DELETE", `/jts_categoryfields(${f.jts_categoryfieldid})`);
  const demos = await api("GET", `/jts_dynamicfielddemos?$select=jts_dynamicfielddemoid&$filter=_jts_category_value eq ${cat.jts_categoryid}`);
  for (const d of demos.value) await api("DELETE", `/jts_dynamicfielddemos(${d.jts_dynamicfielddemoid})`);
  await api("DELETE", `/jts_categories(${cat.jts_categoryid})`);
  console.log(`  removed "${cat.jts_name}"`);
}

// Boolean=1, Text=2, Number=5, Date=6
const examples = [
  {
    name: "Quick Inquiry",
    fields: [
      ["Full Name", 2],
      ["Interested In", 2],
      ["Callback Requested", 1],
      ["Preferred Date", 6],
    ],
  },
  {
    name: "Vehicle Details",
    fields: [
      ["Make", 2],
      ["Model", 2],
      ["Model Year", 5],
      ["Mileage", 5],
      ["Under Warranty", 1],
      ["Purchase Date", 6],
    ],
  },
  {
    name: "Property Listing",
    fields: [
      ["Street Address", 2],
      ["City", 2],
      ["Bedrooms", 5],
      ["Bathrooms", 5],
      ["Square Feet", 5],
      ["Listed Price", 5],
      ["Has Garage", 1],
      ["Is Furnished", 1],
      ["Available From", 6],
    ],
  },
  {
    name: "Employee Onboarding",
    fields: [
      ["First Name", 2],
      ["Last Name", 2],
      ["Job Title", 2],
      ["Department", 2],
      ["Manager Name", 2],
      ["Start Date", 6],
      ["Annual Salary", 5],
      ["Is Remote", 1],
      ["Laptop Provided", 1],
      ["Badge Issued", 1],
      ["Email Confirmed", 1],
      ["Background Check Passed", 1],
      ["Emergency Contact Name", 2],
      ["Emergency Contact Phone", 2],
      ["Orientation Date", 6],
      ["Probation End Date", 6],
    ],
  },
];

for (const example of examples) {
  console.log(`Creating "${example.name}" (${example.fields.length} fields)...`);
  const category = await api("POST", "/jts_categories", { jts_name: example.name });

  for (const [name, type] of example.fields) {
    await api("POST", "/jts_categoryfields", {
      jts_name: name,
      jts_fieldtype: type,
      jts_required: false,
      "jts_category@odata.bind": `/jts_categories(${category.jts_categoryid})`,
    });
  }
  console.log(`  done: category ${category.jts_categoryid}`);
}

console.log("\nDone. Now run: node scripts/seed-showcase-record.mjs");
