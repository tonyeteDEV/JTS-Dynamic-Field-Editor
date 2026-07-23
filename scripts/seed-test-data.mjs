// Creates sample Category + Category Field + Dynamic Field Demo records to sanity-check the schema end to end.
import { loadSecrets, createClient } from "./lib/dataverse-client.mjs";

const secrets = loadSecrets(import.meta.url);
const api = await createClient(secrets);

console.log("Creating Category...");
const category = await api("POST", "/jts_categories", { jts_name: "Client Onboarding" });
console.log("  category id:", category.jts_categoryid);

console.log("Creating Category Fields...");
const fields = [
  { jts_name: "Is VIP", jts_fieldtype: 1, jts_required: false },
  { jts_name: "Notes", jts_fieldtype: 3, jts_required: false },
  { jts_name: "Client Type", jts_fieldtype: 4, jts_required: true, jts_options: "1=Comercial\n2=Particular\n3=Otro" },
  { jts_name: "Annual Budget", jts_fieldtype: 5, jts_required: false },
  { jts_name: "Start Date", jts_fieldtype: 6, jts_required: false },
];
const createdFields = [];
for (const f of fields) {
  const created = await api("POST", "/jts_categoryfields", {
    ...f,
    "jts_category@odata.bind": `/jts_categories(${category.jts_categoryid})`,
  });
  console.log(`  ${f.jts_name} -> ${created.jts_categoryfieldid} (fieldkey ${created.jts_fieldkey})`);
  createdFields.push(created);
}

console.log("Creating Dynamic Field Demo record...");
const clientTypeField = createdFields.find((f) => f.jts_name === "Client Type");
const jsonValue = JSON.stringify({
  version: 1,
  categoryId: category.jts_categoryid,
  fields: [
    { fieldKey: createdFields[0].jts_fieldkey, definitionId: createdFields[0].jts_categoryfieldid, label: "Is VIP", type: 1, value: true },
    { fieldKey: clientTypeField.jts_fieldkey, definitionId: clientTypeField.jts_categoryfieldid, label: "Client Type", type: 4, value: "1" },
  ],
});
const demo = await api("POST", "/jts_dynamicfielddemos", {
  jts_name: "Test Record 1",
  jts_jsonvalue: jsonValue,
  jts_displayvalue: "Is VIP: Yes\nClient Type: Comercial",
  "jts_category@odata.bind": `/jts_categories(${category.jts_categoryid})`,
});
console.log("  demo id:", demo.jts_dynamicfielddemoid);

console.log("\nAll test data created successfully.");
