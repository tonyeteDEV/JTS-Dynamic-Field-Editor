import * as React from "react";
import * as ReactDOM from "react-dom";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { IInputs, IOutputs } from "./generated/ManifestTypes";
import { DynamicFieldEditor as DynamicFieldEditorComponent } from "./DynamicFieldEditorEditor";
import {
    FieldDefinition,
    FieldType,
    FieldValue,
    FieldValueMap,
    buildDisplayValue,
    buildStoredJson,
    mergeStoredValues,
    normalizeGuid,
    parseOptionsText,
    parseStoredJson,
} from "./models";

const OUTPUT_DEBOUNCE_MS = 600;

interface FieldConfiguration {
    tableName: string;
    primaryIdColumn: string;
    categoryLookupColumn: string;
    nameColumn: string;
    fieldKeyColumn: string;
    typeColumn: string;
    requiredColumn: string;
    optionsColumn: string;
}

export class DynamicFieldEditor implements ComponentFramework.StandardControl<IInputs, IOutputs> {
    private notifyOutputChanged!: () => void;
    private context!: ComponentFramework.Context<IInputs>;
    private container!: HTMLDivElement;

    private categoryId = "";
    private definitions: FieldDefinition[] = [];
    private values: FieldValueMap = {};
    private isLoading = false;
    private loadError: string | null = null;

    private outputJsonValue = "";
    private outputDisplayValue = "";
    private observedInputJsonValue: string | null = null;

    private requestVersion = 0;
    private outputTimerId: number | undefined;
    // Set right before notifyOutputChanged() so the resulting updateView pass can be recognized
    // as our own echo and skip a full re-merge/re-render instead of string-diffing raw JSON.
    private awaitingOwnUpdate = false;

    public init(
        context: ComponentFramework.Context<IInputs>,
        notifyOutputChanged: () => void,
        _state: ComponentFramework.Dictionary,
        container: HTMLDivElement
    ): void {
        this.notifyOutputChanged = notifyOutputChanged;
        this.context = context;
        this.container = container;
    }

    public updateView(context: ComponentFramework.Context<IInputs>): void {
        this.context = context;

        const rawCategory = context.parameters.category.raw;
        const categoryLookup = rawCategory && rawCategory.length > 0 ? rawCategory[0] : null;
        const nextCategoryId = normalizeGuid(categoryLookup?.id ? String(categoryLookup.id) : null);

        if (nextCategoryId !== this.categoryId) {
            this.categoryId = nextCategoryId;
            this.definitions = [];
            this.values = {};
            this.loadError = null;
            this.awaitingOwnUpdate = false;
            this.observedInputJsonValue = context.parameters.jsonValue.raw ?? null;
            if (this.categoryId) {
                void this.loadDefinitions(this.categoryId, ++this.requestVersion);
            }
        } else if (this.awaitingOwnUpdate) {
            // This pass is just the framework echoing back the value we just wrote via
            // notifyOutputChanged - skip re-parsing/re-merging, this.values is already current.
            this.awaitingOwnUpdate = false;
            this.observedInputJsonValue = context.parameters.jsonValue.raw ?? null;
        } else {
            const inputJsonValue = context.parameters.jsonValue.raw ?? null;
            if (inputJsonValue !== this.observedInputJsonValue) {
                this.observedInputJsonValue = inputJsonValue;
                const stored = parseStoredJson(inputJsonValue, this.categoryId);
                this.values = mergeStoredValues(this.definitions, stored);
            }
        }

        this.renderControl();
    }

    private renderControl(): void {
        const columnCount = Math.max(1, this.context.parameters.columnCount.raw ?? 2);

        ReactDOM.render(
            React.createElement(
                FluentProvider,
                // background: "none" so the provider doesn't paint over the form cell's own
                // background - Fluent themes otherwise apply an opaque page background here.
                { theme: webLightTheme, style: { background: "none" } },
                React.createElement(DynamicFieldEditorComponent, {
                    hasCategory: !!this.categoryId,
                    isLoading: this.isLoading,
                    loadError: this.loadError,
                    definitions: this.definitions,
                    values: this.values,
                    columnCount,
                    onValueChanged: this.handleValueChanged,
                    onValueCommitted: this.flushPendingOutput,
                })
            ),
            this.container
        );
    }

    public getOutputs(): IOutputs {
        return {
            jsonValue: this.outputJsonValue,
            displayValue: this.outputDisplayValue,
        };
    }

    public destroy(): void {
        if (this.outputTimerId !== undefined) {
            window.clearTimeout(this.outputTimerId);
        }
        this.requestVersion += 1;
        ReactDOM.unmountComponentAtNode(this.container);
    }

    private readonly handleValueChanged = (definition: FieldDefinition, value: FieldValue): void => {
        this.values = { ...this.values, [definition.fieldKey]: value };

        if (definition.type === FieldType.Text || definition.type === FieldType.MultilineText || definition.type === FieldType.Number) {
            this.scheduleDebouncedOutput();
        } else {
            this.publishOutput();
        }
        // Debounced types don't call notifyOutputChanged() (and so don't trigger updateView) on
        // every keystroke - re-render directly so required-field validation still updates live.
        this.renderControl();
    };

    private readonly flushPendingOutput = (): void => {
        if (this.outputTimerId !== undefined) {
            window.clearTimeout(this.outputTimerId);
            this.outputTimerId = undefined;
        }
        this.publishOutput();
    };

    private scheduleDebouncedOutput(): void {
        if (this.outputTimerId !== undefined) {
            window.clearTimeout(this.outputTimerId);
        }
        this.outputTimerId = window.setTimeout(() => {
            this.outputTimerId = undefined;
            this.publishOutput();
        }, OUTPUT_DEBOUNCE_MS);
    }

    private publishOutput(): void {
        const json = buildStoredJson(this.categoryId, this.definitions, this.values);
        this.outputJsonValue = json;
        this.outputDisplayValue = buildDisplayValue(this.definitions, this.values);
        this.awaitingOwnUpdate = true;
        this.notifyOutputChanged();
    }

    private getConfiguration(): FieldConfiguration {
        const p = this.context.parameters;
        return {
            tableName: p.fieldDefinitionTable.raw || "jts_categoryfield",
            primaryIdColumn: p.fieldDefinitionPrimaryIdColumn.raw || "jts_categoryfieldid",
            categoryLookupColumn: p.categoryLookupColumn.raw || "jts_category",
            nameColumn: p.nameColumn.raw || "jts_name",
            fieldKeyColumn: p.fieldKeyColumn.raw || "jts_fieldkey",
            typeColumn: p.typeColumn.raw || "jts_fieldtype",
            requiredColumn: p.requiredColumn.raw || "jts_required",
            optionsColumn: p.optionsColumn.raw || "jts_options",
        };
    }

    private async loadDefinitions(categoryId: string, thisRequestVersion: number): Promise<void> {
        this.isLoading = true;
        this.loadError = null;
        this.renderControl();

        const config = this.getConfiguration();
        const select = [
            config.primaryIdColumn,
            config.nameColumn,
            config.fieldKeyColumn,
            config.typeColumn,
            config.requiredColumn,
            config.optionsColumn,
        ].join(",");
        const query = `?$select=${select}&$filter=statecode eq 0 and _${config.categoryLookupColumn}_value eq ${categoryId}&$orderby=${config.nameColumn} asc`;

        try {
            const response = await this.context.webAPI.retrieveMultipleRecords(config.tableName, query, 5000);
            if (thisRequestVersion !== this.requestVersion) return;

            const definitions: FieldDefinition[] = response.entities.map((entity) => {
                const optionsRaw = (entity[config.optionsColumn] as string | null) ?? null;
                return {
                    definitionId: String(entity[config.primaryIdColumn]),
                    fieldKey: String(entity[config.fieldKeyColumn] ?? ""),
                    label: String(entity[config.nameColumn] ?? ""),
                    type: Number(entity[config.typeColumn]) as FieldType,
                    required: !!entity[config.requiredColumn],
                    optionsRaw,
                    options: parseOptionsText(optionsRaw),
                };
            });

            const stored = parseStoredJson(this.observedInputJsonValue, categoryId);
            this.definitions = definitions;
            this.values = mergeStoredValues(definitions, stored);
            this.isLoading = false;
        } catch (error) {
            if (thisRequestVersion !== this.requestVersion) return;
            this.isLoading = false;
            this.loadError = error instanceof Error ? error.message : String(error);
        }

        this.renderControl();
    }
}
