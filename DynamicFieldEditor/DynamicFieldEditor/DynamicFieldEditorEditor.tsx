import * as React from "react";
import {
    Field,
    Input,
    MessageBar,
    MessageBarBody,
    Select,
    Spinner,
    Switch,
    Text,
    Textarea,
} from "@fluentui/react-components";
import { FieldDefinition, FieldType, FieldValue, FieldValueMap, validateValues } from "./models";

export interface IDynamicFieldEditorProps {
    hasCategory: boolean;
    isLoading: boolean;
    loadError: string | null;
    definitions: FieldDefinition[];
    values: FieldValueMap;
    columnCount: number;
    onValueChanged: (definition: FieldDefinition, value: FieldValue) => void;
    onValueCommitted: () => void;
}

interface IFieldRowProps {
    definition: FieldDefinition;
    value: FieldValue;
    isMissing: boolean;
    onValueChanged: (definition: FieldDefinition, value: FieldValue) => void;
    onValueCommitted: () => void;
}

// Text-like inputs keep their own local draft state instead of rendering straight from props.
// Typing then never depends on a re-render coming back down from index.ts/the PCF framework -
// each keystroke only touches this one field's own state, and upstream state stays in sync via
// onValueChanged without the input itself waiting on that round-trip to show what was typed.
function useDraftValue(committedValue: FieldValue, onValueChanged: (value: FieldValue) => void) {
    const [draft, setDraft] = React.useState(committedValue);
    const lastPushedRef = React.useRef(committedValue);

    React.useEffect(() => {
        // Only resync from props when the change came from somewhere else (category switch,
        // record reload, ...) - if it just matches what we ourselves last pushed up, keep typing.
        if (committedValue !== lastPushedRef.current) {
            setDraft(committedValue);
            lastPushedRef.current = committedValue;
        }
    }, [committedValue]);

    const onChange = React.useCallback(
        (value: FieldValue) => {
            lastPushedRef.current = value;
            setDraft(value);
            onValueChanged(value);
        },
        [onValueChanged]
    );

    return [draft, onChange] as const;
}

function renderControl(props: IFieldRowProps, draft: FieldValue, onDraftChange: (value: FieldValue) => void): React.ReactElement {
    const { definition, value, onValueChanged, onValueCommitted } = props;

    switch (definition.type) {
        case FieldType.Boolean:
            return (
                <Switch
                    checked={!!value}
                    onChange={(_ev, data) => {
                        onValueChanged(definition, data.checked);
                        onValueCommitted();
                    }}
                />
            );
        case FieldType.Text:
            return (
                <Input
                    className="jts-dynamic-field-editor__control"
                    value={typeof draft === "string" ? draft : ""}
                    onChange={(_ev, data) => onDraftChange(data.value)}
                    onBlur={onValueCommitted}
                />
            );
        case FieldType.Number:
            return (
                <Input
                    className="jts-dynamic-field-editor__control"
                    type="number"
                    value={typeof draft === "string" ? draft : ""}
                    onChange={(_ev, data) => onDraftChange(data.value)}
                    onBlur={onValueCommitted}
                />
            );
        case FieldType.Date:
            return (
                <input
                    type="date"
                    className="jts-dynamic-field-editor__date-input jts-dynamic-field-editor__control"
                    value={typeof value === "string" ? value : ""}
                    onChange={(ev) => {
                        onValueChanged(definition, ev.target.value);
                        onValueCommitted();
                    }}
                />
            );
        case FieldType.MultilineText:
            return (
                <Textarea
                    className="jts-dynamic-field-editor__field--wide jts-dynamic-field-editor__control"
                    value={typeof draft === "string" ? draft : ""}
                    onChange={(_ev, data) => onDraftChange(data.value)}
                    onBlur={onValueCommitted}
                />
            );
        case FieldType.Options:
            return (
                <Select
                    className="jts-dynamic-field-editor__control"
                    value={typeof value === "string" ? value : ""}
                    onChange={(_ev, data) => {
                        onValueChanged(definition, data.value);
                        onValueCommitted();
                    }}
                >
                    <option value="">--</option>
                    {definition.options.map((option) => (
                        <option key={option.id} value={String(option.id)}>
                            {option.label}
                        </option>
                    ))}
                </Select>
            );
        default:
            return <Input className="jts-dynamic-field-editor__control" disabled value="Unsupported field type" />;
    }
}

// Memoized so editing one field doesn't re-render every other field on the form.
const FieldRow = React.memo(function FieldRow(props: IFieldRowProps): React.ReactElement {
    const { definition, value, isMissing, onValueChanged } = props;
    const handleChanged = React.useCallback((v: FieldValue) => onValueChanged(definition, v), [definition, onValueChanged]);
    // Called unconditionally (rules of hooks) even for field types that don't use the draft value.
    const [draft, onDraftChange] = useDraftValue(value, handleChanged);

    const isWide = definition.type === FieldType.MultilineText;
    return (
        <div className={isWide ? "jts-dynamic-field-editor__field jts-dynamic-field-editor__field--wide" : "jts-dynamic-field-editor__field"}>
            <Field
                label={definition.label}
                required={definition.required}
                validationState={isMissing ? "error" : "none"}
                validationMessage={isMissing ? "This field is required." : undefined}
            >
                {renderControl(props, draft, onDraftChange)}
            </Field>
        </div>
    );
});

function DynamicFieldEditorInner(props: IDynamicFieldEditorProps): React.ReactElement {
    const { hasCategory, isLoading, loadError, definitions, values, columnCount, onValueChanged, onValueCommitted } = props;

    const missing = React.useMemo(() => validateValues(definitions, values), [definitions, values]);

    if (!hasCategory) {
        return (
            <div className="jts-dynamic-field-editor jts-dynamic-field-editor--empty">
                <Text>Select a Category to configure its fields.</Text>
            </div>
        );
    }

    if (isLoading) {
        return (
            <div className="jts-dynamic-field-editor jts-dynamic-field-editor--status">
                <Spinner size="small" label="Loading fields..." />
            </div>
        );
    }

    if (loadError) {
        return (
            <div className="jts-dynamic-field-editor jts-dynamic-field-editor--status">
                <MessageBar intent="error">
                    <MessageBarBody>{loadError}</MessageBarBody>
                </MessageBar>
            </div>
        );
    }

    if (definitions.length === 0) {
        return (
            <div className="jts-dynamic-field-editor jts-dynamic-field-editor--empty">
                <Text>This Category has no fields configured yet.</Text>
            </div>
        );
    }

    // Sets a CSS custom property rather than grid-template-columns directly, so the
    // container-query fallback in the stylesheet can still collapse to 1 column on narrow forms.
    const gridStyle = { "--jts-column-count": columnCount } as React.CSSProperties;

    return (
        <div className="jts-dynamic-field-editor">
            <div className="jts-dynamic-field-editor__grid" style={gridStyle}>
                {definitions.map((definition) => (
                    <FieldRow
                        key={definition.fieldKey || definition.definitionId}
                        definition={definition}
                        value={values[definition.fieldKey]}
                        isMissing={missing.has(definition.fieldKey)}
                        onValueChanged={onValueChanged}
                        onValueCommitted={onValueCommitted}
                    />
                ))}
            </div>
        </div>
    );
}

// Memoized at the top level too: index.ts passes a stable `values`/`definitions` reference
// whenever nothing actually changed (see the awaitingOwnUpdate echo guard in index.ts), so this
// skips reconciling the whole tree on every framework round-trip, not just field-level renders.
const MemoizedDynamicFieldEditor = React.memo(DynamicFieldEditorInner);

interface IErrorBoundaryState {
    error: Error | null;
}

// Surfaces render-time crashes directly on the form (as text) instead of leaving a blank area -
// a plain try/catch around React.createElement can't catch these, since component functions only
// run later during React's reconciliation, not at element-construction time.
class DynamicFieldEditorErrorBoundary extends React.Component<IDynamicFieldEditorProps, IErrorBoundaryState> {
    constructor(props: IDynamicFieldEditorProps) {
        super(props);
        this.state = { error: null };
    }

    static getDerivedStateFromError(error: Error): IErrorBoundaryState {
        return { error };
    }

    render(): React.ReactElement {
        if (this.state.error) {
            return (
                <MessageBar intent="error">
                    <MessageBarBody>
                        DynamicFieldEditor crashed: {this.state.error.message}
                        {this.state.error.stack ? <pre style={{ whiteSpace: "pre-wrap", fontSize: 11 }}>{this.state.error.stack}</pre> : null}
                    </MessageBarBody>
                </MessageBar>
            );
        }
        return <MemoizedDynamicFieldEditor {...this.props} />;
    }
}

export const DynamicFieldEditor = DynamicFieldEditorErrorBoundary;
