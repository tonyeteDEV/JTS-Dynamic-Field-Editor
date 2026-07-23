# Dynamic Field Editor (PCF)

A reusable [PowerApps Component Framework](https://learn.microsoft.com/power-apps/developer/component-framework/overview) control for Dataverse / Dynamics 365 that renders a form's fields **dynamically**, driven by two configuration tables (`Category` and `Category Field`) instead of hardcoded columns. Entered values are stored as a single versioned JSON blob on a bound text column.

The control is a React 16 / Fluent UI v9 **standard control** with React and Fluent bundled directly into its own `bundle.js` (no `<platform-library>` dependency on the host app's shared React/Fluent). The repo ships both the source and ready-to-import solution packages, plus a working demo app (2 tables to configure fields, 1 table to try them out).

## Why

Configuration-driven fields ("let an admin add a new field without a developer touching the schema") come up often enough that it's worth having a clean, reusable reference implementation instead of rebuilding this from scratch each time.

### Design decisions worth knowing about

- **Stable field key, not the record GUID or the label.** Every `Category Field` row gets an autonumber `Field Key` (`jts_fieldkey`, format `000001`, ...). The control's JSON envelope stores `{ fieldKey, definitionId, label, type, value }` per field and matches existing saved values by `fieldKey` first, falling back to the GUID. This means **renaming a field's label never loses previously-saved data** — only the mutable label changes, the stable key doesn't.
- **Options stored as `id=label` per line**, e.g.:
  ```
  1=Comercial
  2=Particular
  3=Otro
  ```
  The **selected option's id** (not its label) is what gets saved in the JSON. Fixing a typo in an option's label is then a one-line edit on the `Category Field` record and never invalidates historical data.
- **Config-table-agnostic control.** Every Dataverse column/table name the control talks to is an overridable *input* property with a sane default (see `ControlManifest.Input.xml`). You can point the same control at a differently-named schema without recompiling.
- **Configurable column layout.** The `columnCount` input property (default 2) lays fields out in a CSS grid with that many columns; it only collapses further on genuinely narrow forms (under ~320px), so an explicit value is respected everywhere else.
- **A form cell is normally capped at ~300-350px wide, even for PCF controls.** The only officially supported way around that is the Client API's `tab.setContentType("singleComponent")`, which maximizes a tab's *first and only* control to the full form width/height — this repo deliberately doesn't use it. It requires a form-load web resource (no declarative FormXml equivalent exists), and it hides every other control in that tab, which conflicts with wanting a Category lookup visible next to the fields. The column-count demo tabs (below) render at the standard cell width as a result — that's an accepted tradeoff here, not a bug. If you need genuine full-width layout for your own use of the control, `setContentType("singleComponent")` is still the right tool, just budget for the JS and a dedicated single-control tab.
- **Column-count comparison tabs.** The demo form has 4 extra tabs (**1 Column** / **2 Columns** / **3 Columns** / **4 Columns**), each with its own Category lookup + control instance bound to independent columns (`jts_examplecategoryN` / `jts_examplejsonN` / `jts_exampledisplayN`, `N` = 1-4) with a static `columnCount` matching the tab. Run `node scripts/seed-column-examples.mjs` for 4 realistic categories sized to fill each layout (Quick Inquiry: 4 fields, Vehicle Details: 6, Property Listing: 9, Employee Onboarding: 16), then `node scripts/seed-showcase-record.mjs` to create one record with all 4 wired up so you can flip between tabs and compare.
- **Rendering performance.** A few things add up when a form field re-renders on every keystroke: (1) the `FieldRow` component and the editor's root are wrapped in `React.memo`, so editing one field doesn't re-render the rest; (2) `index.ts` tracks when it's about to write its own value (`awaitingOwnUpdate`) so the framework's next `updateView` call — which is really just an echo of what the control just wrote — is recognized and skipped instead of re-parsing the whole JSON envelope; (3) `Options` fields parse their `id=label` text once when field definitions load, not on every render; (4) text/number/multiline inputs keep local draft state (`useDraftValue` in `DynamicFieldEditorEditor.tsx`) so typing never waits on a round trip through the framework at all.
- **Bundled, not platform-library.** Earlier versions declared `<platform-library name="React">`/`<platform-library name="Fluent">` in the manifest (`control-type="virtual"`) so the host app's own shared copies were reused instead of shipping React/Fluent in the control's bundle. That's the normal recommendation, but it means the control's rendering depends on the host successfully fetching those shared libraries at runtime — in this environment that dependency was unreliable enough to cause intermittent failed/very slow loads on any form containing the control, while plain non-PCF forms loaded instantly. Switching to `control-type="standard"` with React/Fluent compiled directly into `bundle.js` removes that external dependency entirely, at the cost of a larger bundle (~300 KB minified, versus a near-empty one when React/Fluent are externalized) and having to call `ReactDOM.render`/`ReactDOM.unmountComponentAtNode` manually instead of returning a React element from `updateView`. Bundling Fluent UI v9 this way requires a small webpack tweak — `webpack.config.js` + `featureconfig.json` (`pcfAllowCustomWebpack: "on"`) alias the bare `react/jsx-runtime` specifier to its actual file, working around a webpack5 strict-ESM resolution error inside `@griffel/react`'s `exports` map. `index.ts` also wraps the rendered tree in a `FluentProvider`/`webLightTheme` itself now, since Fluent's theming context is no longer supplied by the platform.
- **Required-field validation is per-field only.** Each required field shows its own inline error state and message (via Fluent's `Field` `validationState`) when empty; there's deliberately no page-level "please fill in all required fields" summary banner. A summary banner just repeats information already visible on every offending field and adds noise once more than one or two fields are missing.
- **A programmatically-created `appmodule` defaults `clienttype` to a legacy value.** Creating an app via `POST /appmodules` with just `name`/`uniquename`/`webresourceid` (as Microsoft's own docs example does) leaves `clienttype` at `2`, which renders the app in a degraded legacy-web-client compatibility mode — the "designed for the legacy web client" banner, and PCF virtual controls not laying out or resizing correctly, are symptoms of this, not separate bugs. Real Unified Interface apps have `clienttype: 4`. There's no documented list of valid values; the reliable way to find the right one is to read it off an existing working app (`GET /appmodules?$select=clienttype,formfactor`) rather than guess.

## Dataverse schema

All logical/schema names are lowercase, prefixed with the publisher's customization prefix (`jts_` in this example).

| Table | Purpose | Key columns |
|---|---|---|
| **Category** (`{prefix}_category`) | Grouping that selects which fields render | `Name`; main form includes a **Category Fields** subgrid so you can see every field configured for a category without leaving the record |
| **Category Field** (`{prefix}_categoryfield`) | One row per dynamic field | `Name` (label), `Category` (lookup), `Field Type` (choice: Boolean / Text / Multiline Text / Options / Number / Date), `Required`, `Options` (`id=label` per line), `Field Key` (autonumber, stable JSON key) |
| **Dynamic Field Demo** (`{prefix}_dynamicfielddemo`) | Example table to try the control on | `Name`, `Category`/`Field Values`/`Field Summary` (a single-category example set — present on the table, not currently on the demo form), plus 4 more independent Category/JSON/Summary column sets (`jts_examplecategoryN`/`jts_examplejsonN`/`jts_exampledisplayN`, `N`=1-4) that back the 4 tabs on the demo form |

Each of the 4 column-demo tabs also shows the underlying `Field Values` (JSON) and `Field Summary` columns as plain, read-only text side by side beneath the control, so you can watch the stored JSON and the human-readable summary update live as you edit fields — useful for understanding what the control actually persists, without opening dev tools.

A demo model-driven app ships too, with a single-area sitemap ("Dynamic Fields") split into two groups: **Configuration** (Categories, Category Fields) and **Testing** (Dynamic Field Demos).

## Repository layout

```
DynamicFieldEditor/                     PCF control source (pcfproj)
  webpack.config.js                     merged into pcf-scripts' build (needs featureconfig.json below) — aliases react/jsx-runtime so bundling Fluent UI v9 doesn't hit a webpack5 ESM resolution error
  featureconfig.json                    turns on pcf-scripts' pcfAllowCustomWebpack flag so webpack.config.js above gets picked up
  DynamicFieldEditor/
    ControlManifest.Input.xml           bound props (jsonValue, displayValue, category) + input props (column name overrides)
    index.ts                            control lifecycle: loads field definitions via Web API, debounces output, ReactDOM.render/unmount
    models.ts                           domain logic: FieldType enum, options parsing, JSON envelope, validation
    DynamicFieldEditorEditor.tsx         presentational React component (Fluent UI v9)
    css/DynamicFieldEditor.css
solutions/
  DynamicFieldEditorFullSolution/       everything: the 3 tables, forms, views, the demo app + sitemap, and the control
  DynamicFieldEditorComponentSolution/  just the PCF control, for dropping into your own schema
dist/                                   ready-to-import zips built from the two solution projects above
  DynamicFieldEditorFullSolution_unmanaged.zip
  DynamicFieldEditorFullSolution_managed.zip
  DynamicFieldEditorComponentSolution_unmanaged.zip
  DynamicFieldEditorComponentSolution_managed.zip
scripts/
  config.json                           points at your local secrets file
  lib/dataverse-client.mjs              shared client-credentials auth + Web API fetch helper used by all scripts below
  seed-test-data.mjs                    creates a sample Category + fields + a demo record after import
  seed-column-examples.mjs              creates 4 realistic categories (4/6/9/16 fields) matching the 1/2/3/4 column tabs
  seed-showcase-record.mjs              creates 1 demo record with all 4 example categories wired up (run after seed-column-examples.mjs)
.secrets/                               gitignored — your client secret goes here, see Setup
```

## Quick start (recommended): import the prebuilt solution

1. In the Maker Portal, import [`dist/DynamicFieldEditorFullSolution_unmanaged.zip`](dist/DynamicFieldEditorFullSolution_unmanaged.zip) (or the `_managed` build for a production-style install) into your environment. This creates the 3 tables, the control, the forms/views, and the demo app in one step.
2. Add sample data (see [Setup](#setup) below for the one-time credential setup this needs):
   ```bash
   node scripts/seed-column-examples.mjs
   node scripts/seed-showcase-record.mjs
   ```
   Dataverse doesn't support shipping table row data inside a plain solution zip (only a handful of Microsoft first-party tables like Environment Variables support that) — these scripts are the extra step to get sample data in. `seed-test-data.mjs` is also available for a single extra Category/Category Field example if you want one, independent of the column demo.
3. Open the "Dynamic Field Test App" that the solution created, then open the **Column Layout Showcase** record under Dynamic Field Demos. Its form has 4 tabs (**1 Column** / **2 Columns** / **3 Columns** / **4 Columns**), each with its own Category lookup and its own instance of the control, so you can compare all 4 layouts side by side on one record.

Just want the control, not the demo schema/app? Import `dist/DynamicFieldEditorComponentSolution_unmanaged.zip` (or `_managed`) instead, and wire it up to your own tables — see `ControlManifest.Input.xml` for the input properties that let you point it at differently-named columns.

## Setup (only needed for the `scripts/seed-*.mjs` scripts, or if you want to build from source)

### Prerequisites

- Node.js 20+
- [Power Platform CLI](https://learn.microsoft.com/power-platform/developer/cli/introduction) (`pac`) and .NET SDK 8+ — only if you want to rebuild the solutions from source instead of using the `dist/` zips
- An Azure AD **app registration** with a client secret, added as an **Application User** in your environment (Power Platform Admin Center → Environment → Settings → Users + permissions → Application users) with a security role that can read/write the tables (System Administrator is simplest for a dev/demo environment)

### Configure

```bash
cp .secrets/jtsdemo.local.json.example .secrets/jtsdemo.local.json
```

Edit `.secrets/jtsdemo.local.json` with your tenant ID, app registration (client) ID, client secret, and org URL. This file is gitignored — never commit it.

### Rebuilding the solutions from source (optional)

```bash
cd DynamicFieldEditor && npm install && npm run build -- --buildMode production && cd ..

cd solutions/DynamicFieldEditorFullSolution && dotnet build -p:PcfBuildMode=production && cd ../..
cd solutions/DynamicFieldEditorComponentSolution && dotnet build -p:PcfBuildMode=production && cd ../..
```

Each `dotnet build` produces both a managed and an unmanaged zip under `bin/Debug/` (see each project's `.cdsproj`, `<SolutionPackageType>Both</SolutionPackageType>`).

> **Always pass `-p:PcfBuildMode=production` to `dotnet build`, and `--buildMode production` to `npm run build`.** Without it, webpack can ship an unminified ~4 MB dev bundle (eval-based source maps and all) instead of the ~300 KB production one — it still runs, just far larger than necessary over the wire. In practice this is *not* reliably self-correcting: whether `dotnet build`'s pcfproj step re-invokes webpack at all (and in which mode) depends on the state already sitting in `DynamicFieldEditor/out/controls/`, and has been observed to silently repackage a stale dev-mode bundle even after a clean, explicit `npm run build -- --buildMode production`. Passing `-p:PcfBuildMode=production` explicitly is the one combination confirmed to produce the small bundle reliably — don't rely on the default. After importing, unzip the produced `bin/Debug/*.zip` and check `Controls/*/bundle.js` is a few hundred KB, not several MB, before trusting an import.

> **Bump `version` in `ControlManifest.Input.xml` after any change that should reach an already-imported environment.** Dataverse doesn't reliably refresh a custom control's registered resources (including `bundle.js` itself) on `pac solution import` if the manifest `version` string is unchanged from what's already there — the import reports success, but the environment can keep serving the old bundle indefinitely. This project bumps the patch version on every control change as a habit; if a reimport ever "does nothing," check this first.

To pull your own schema changes back out of an environment into `DynamicFieldEditorFullSolution`:

```bash
pac auth create --name MyEnvServicePrincipal --applicationId <appId> --clientSecret "<secret>" --tenant <tenantId> --environment <orgUrl>
pac solution export --name JTSDynamicField --path _export.zip --managed false
pac solution unpack --zipfile _export.zip --folder solutions/DynamicFieldEditorFullSolution/src --packagetype Unmanaged --allowDelete true
```

`pac solution export` always resets `<Managed>` to `0` in the unpacked `src/Other/Solution.xml` — set it back to `2` before the next `dotnet build`, or the build fails with *"Solution package type did not match requested type"* (the `.cdsproj` is configured to produce `Both` managed and unmanaged, which requires the source to claim to be managed).

## License

MIT — see [LICENSE](LICENSE).
