// Creates (or updates) ONE Dynamic Field Demo record with all 4 example categories set on the
// 4 independent example column sets, so the 1/2/3/4 Column tabs each show a different category.
import { loadSecrets, createClient } from "./lib/dataverse-client.mjs";

const secrets = loadSecrets(import.meta.url);
const api = await createClient(secrets);

const names = ["Quick Inquiry", "Vehicle Details", "Property Listing", "Employee Onboarding"];
const categories = {};
for (const name of names) {
  const result = await api("GET", `/jts_categories?$select=jts_categoryid&$filter=jts_name eq '${name}'`);
  if (result.value.length === 0) throw new Error(`Category "${name}" not found - run seed-column-examples.mjs first.`);
  categories[name] = result.value[0].jts_categoryid;
}

const recordName = "Column Layout Showcase";
const existing = await api("GET", `/jts_dynamicfielddemos?$select=jts_dynamicfielddemoid&$filter=jts_name eq '${recordName}'`);

const payload = {
  jts_name: recordName,
  "jts_examplecategory1@odata.bind": `/jts_categories(${categories["Quick Inquiry"]})`,
  "jts_examplecategory2@odata.bind": `/jts_categories(${categories["Vehicle Details"]})`,
  "jts_examplecategory3@odata.bind": `/jts_categories(${categories["Property Listing"]})`,
  "jts_examplecategory4@odata.bind": `/jts_categories(${categories["Employee Onboarding"]})`,
};

if (existing.value.length > 0) {
  const id = existing.value[0].jts_dynamicfielddemoid;
  await api("PATCH", `/jts_dynamicfielddemos(${id})`, payload);
  console.log(`Updated existing "${recordName}" (${id}).`);
} else {
  const created = await api("POST", "/jts_dynamicfielddemos", payload);
  console.log(`Created "${recordName}" (${created.jts_dynamicfielddemoid}).`);
}

console.log("Open it and check the 1/2/3/4 Column tabs - each shows a different category's fields.");
