export enum FieldType {
    Boolean = 1,
    Text = 2,
    MultilineText = 3,
    Options = 4,
    Number = 5,
    Date = 6,
}

export type FieldValue = boolean | string | null;

export interface FieldOption {
    id: number;
    label: string;
}

export interface FieldDefinition {
    definitionId: string;
    fieldKey: string;
    label: string;
    type: FieldType;
    required: boolean;
    optionsRaw: string | null;
    // Parsed once when definitions are loaded, so rendering never re-parses this on every keystroke.
    options: FieldOption[];
}

export interface StoredFieldValue {
    fieldKey: string;
    definitionId: string;
    label: string;
    type: FieldType;
    value: FieldValue;
}

export interface StoredJson {
    version: 1;
    categoryId: string;
    fields: StoredFieldValue[];
}

export type FieldValueMap = Record<string, FieldValue>;

export function normalizeGuid(value: string | null | undefined): string {
    if (!value) return "";
    return value.replace(/[{}]/g, "").toLowerCase();
}

// Splits "id=label" lines into options. Splits on the first "=" only, so labels may contain "=".
export function parseOptionsText(raw: string | null | undefined): FieldOption[] {
    if (!raw) return [];
    const options: FieldOption[] = [];
    for (const rawLine of raw.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        const separatorIndex = line.indexOf("=");
        if (separatorIndex <= 0) continue;
        const idText = line.slice(0, separatorIndex).trim();
        const label = line.slice(separatorIndex + 1).trim();
        const id = Number.parseInt(idText, 10);
        if (Number.isNaN(id) || !label) continue;
        options.push({ id, label });
    }
    return options;
}

export function resolveOptionLabel(options: FieldOption[], idText: string | null | undefined): string {
    if (!idText) return "";
    const id = Number.parseInt(idText, 10);
    const match = options.find((option) => option.id === id);
    return match ? match.label : "";
}

export function defaultValueFor(type: FieldType): FieldValue {
    switch (type) {
        case FieldType.Boolean:
            return false;
        default:
            return "";
    }
}

export function parseStoredJson(rawValue: string | null | undefined, expectedCategoryId: string): StoredJson | null {
    if (!rawValue) return null;
    try {
        const parsed = JSON.parse(rawValue) as Partial<StoredJson>;
        if (parsed.version !== 1) return null;
        if (normalizeGuid(parsed.categoryId) !== normalizeGuid(expectedCategoryId)) return null;
        if (!Array.isArray(parsed.fields)) return null;
        return parsed as StoredJson;
    } catch {
        return null;
    }
}

// Reconciles live field definitions with previously stored values. Matches by fieldKey first,
// then falls back to definitionId (guids are not guaranteed portable across environments/recreated rows).
export function mergeStoredValues(definitions: FieldDefinition[], stored: StoredJson | null): FieldValueMap {
    const values: FieldValueMap = {};
    for (const definition of definitions) {
        const storedField =
            stored?.fields.find((f) => f.fieldKey && f.fieldKey === definition.fieldKey) ??
            stored?.fields.find((f) => normalizeGuid(f.definitionId) === normalizeGuid(definition.definitionId));

        if (!storedField) {
            values[definition.fieldKey] = defaultValueFor(definition.type);
            continue;
        }

        if (definition.type === FieldType.Options) {
            const stillExists = typeof storedField.value === "string" && definition.options.some((o) => String(o.id) === storedField.value);
            values[definition.fieldKey] = stillExists ? storedField.value : "";
            continue;
        }

        values[definition.fieldKey] = storedField.value ?? defaultValueFor(definition.type);
    }
    return values;
}

export function validateValues(definitions: FieldDefinition[], values: FieldValueMap): Set<string> {
    const missing = new Set<string>();
    for (const definition of definitions) {
        if (!definition.required || definition.type === FieldType.Boolean) continue; // a checkbox has no "empty" state
        const value = values[definition.fieldKey];
        const isEmpty = value === null || value === undefined || value === "";
        if (isEmpty) missing.add(definition.fieldKey);
    }
    return missing;
}

export function buildStoredJson(categoryId: string, definitions: FieldDefinition[], values: FieldValueMap): string {
    const payload: StoredJson = {
        version: 1,
        categoryId,
        fields: definitions.map((definition) => ({
            fieldKey: definition.fieldKey,
            definitionId: definition.definitionId,
            label: definition.label,
            type: definition.type,
            value: values[definition.fieldKey] ?? defaultValueFor(definition.type),
        })),
    };
    return JSON.stringify(payload);
}

export function buildDisplayValue(definitions: FieldDefinition[], values: FieldValueMap): string {
    const lines: string[] = [];
    for (const definition of definitions) {
        const value = values[definition.fieldKey];
        let text: string;
        if (definition.type === FieldType.Boolean) {
            text = value ? "Yes" : "No";
        } else if (definition.type === FieldType.Options) {
            text = resolveOptionLabel(definition.options, typeof value === "string" ? value : "");
        } else {
            text = typeof value === "string" ? value : "";
        }
        if (text) lines.push(`${definition.label}: ${text}`);
    }
    return lines.join("\n");
}
