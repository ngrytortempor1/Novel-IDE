import React from "react";
type Field = { id: string; name: string; type: string; options?: string[] };
export function FieldValue({
  field,
  value,
  change,
  label = "値",
}: {
  field?: Field;
  value: any;
  change: (v: any) => void;
  label?: string;
}) {
  if (field?.type === "checkbox")
    return (
      <label>
        {label}
        <select
          value={String(value === true)}
          onChange={(e) => change(e.target.value === "true")}
        >
          <option value="true">チェックあり</option>
          <option value="false">チェックなし</option>
        </select>
      </label>
    );
  if (field?.type === "list")
    return (
      <label>
        {label}
        <select value={value ?? ""} onChange={(e) => change(e.target.value)}>
          <option value="">選んでください</option>
          {field.options?.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
    );
  return (
    <label>
      {label}
      <input
        type={
          field?.type === "date"
            ? "date"
            : field?.type === "number"
              ? "number"
              : "text"
        }
        value={value ?? ""}
        onChange={(e) =>
          change(
            field?.type === "number" && e.target.value !== ""
              ? Number(e.target.value)
              : e.target.value,
          )
        }
      />
    </label>
  );
}
export function PredicateEditor({
  fields,
  value,
  change,
  depth = 0,
}: {
  fields: Field[];
  value: any;
  change: (v: any) => void;
  depth?: number;
}) {
  const initial = (f?: Field) =>
    f?.type === "checkbox" ? false : f?.type === "number" ? 0 : "";
  const field = fields.find((f) => f.id === value.field),
    leaf = () => ({
      op: "eq",
      field: fields[0]?.id || "",
      value: initial(fields[0]),
    });
  return (
    <fieldset className="predicate-editor">
      <label>
        条件
        <select
          value={value.op}
          onChange={(e) => {
            const op = e.target.value;
            change(
              op === "and" || op === "or"
                ? { op, args: [leaf(), leaf()] }
                : op === "not"
                  ? { op, arg: leaf() }
                  : {
                      op,
                      field: fields[0]?.id || "",
                      ...(op === "exists"
                        ? {}
                        : op === "range"
                          ? { min: initial(fields[0]), max: initial(fields[0]) }
                          : op === "in"
                            ? { values: [] }
                            : { value: initial(fields[0]) }),
                    },
            );
          }}
        >
          <option value="eq">値が一致</option>
          <option value="in">候補のどれか</option>
          <option value="range">範囲</option>
          <option value="exists">値がある</option>
          {depth < 7 && (
            <>
              <option value="and">すべて満たす</option>
              <option value="or">いずれか満たす</option>
              <option value="not">条件を除く</option>
            </>
          )}
        </select>
      </label>
      {value.op === "and" || value.op === "or" ? (
        <>
          {value.args.map((arg: any, i: number) => (
            <div key={i}>
              <PredicateEditor
                fields={fields}
                value={arg}
                depth={depth + 1}
                change={(next) =>
                  change({
                    ...value,
                    args: value.args.map((a: any, j: number) =>
                      j === i ? next : a,
                    ),
                  })
                }
              />
              <button
                disabled={value.args.length < 2}
                onClick={() =>
                  change({
                    ...value,
                    args: value.args.filter((_: any, j: number) => i !== j),
                  })
                }
              >
                この条件を削除
              </button>
            </div>
          ))}
          <button
            disabled={value.args.length >= 16}
            onClick={() => change({ ...value, args: [...value.args, leaf()] })}
          >
            条件を追加
          </button>
        </>
      ) : value.op === "not" ? (
        <PredicateEditor
          fields={fields}
          value={value.arg}
          depth={depth + 1}
          change={(arg) => change({ ...value, arg })}
        />
      ) : (
        <>
          <label>
            対象項目
            <select
              value={value.field}
              onChange={(e) => {
                const f = fields.find((f) => f.id === e.target.value);
                change({
                  op: value.op,
                  field: e.target.value,
                  ...(value.op === "exists"
                    ? {}
                    : value.op === "range"
                      ? { min: initial(f), max: initial(f) }
                      : value.op === "in"
                        ? { values: [] }
                        : { value: initial(f) }),
                });
              }}
            >
              <option value="">選んでください</option>
              {fields.map((f) => (
                <option value={f.id} key={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          {value.op === "eq" && (
            <FieldValue
              field={field}
              value={value.value}
              change={(v) => change({ op: "eq", field: value.field, value: v })}
            />
          )}
          {value.op === "range" && (
            <>
              <FieldValue
                field={field}
                label="下限"
                value={value.min}
                change={(min) =>
                  change({
                    op: "range",
                    field: value.field,
                    min,
                    max: value.max,
                  })
                }
              />
              <FieldValue
                field={field}
                label="上限"
                value={value.max}
                change={(max) =>
                  change({
                    op: "range",
                    field: value.field,
                    min: value.min,
                    max,
                  })
                }
              />
            </>
          )}
          {value.op === "in" && (
            <label>
              候補（1行に1つ）
              <textarea
                value={(value.values || []).join("\n")}
                onChange={(e) =>
                  change({
                    op: "in",
                    field: value.field,
                    values: e.target.value
                      .split(/\r?\n/)
                      .filter(Boolean)
                      .map((v) =>
                        field?.type === "number"
                          ? Number(v)
                          : field?.type === "checkbox"
                            ? v === "true"
                            : v,
                      ),
                  })
                }
              />
            </label>
          )}
        </>
      )}
    </fieldset>
  );
}
