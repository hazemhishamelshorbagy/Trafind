/**
 * What: Small pieces every room uses: panels, figures, choices, and load states.
 * Why: Keeps the rooms consistent and short.
 */
import type { UseQueryResult } from "@tanstack/react-query";

export function Panel({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="panel">
      <h2>{title}</h2>
      {note && <p className="muted panel-note">{note}</p>}
      {children}
    </section>
  );
}

export function Figures({ items }: { items: { label: string; value: string; note?: string }[] }) {
  return (
    <dl className="figures">
      {items.map(({ label, value, note }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
          {note && <dd className="muted figure-note">{note}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Table({ columns, children }: { columns: readonly string[]; children: React.ReactNode }) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {columns.map((name) => (
              <th scope="col" key={name}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** Shows the last good data, or why there is none. */
export function Loaded<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => React.ReactNode;
}) {
  if (query.data !== undefined) {
    return children(query.data);
  }
  return query.isError ? (
    <p role="alert">
      {query.error.message}{" "}
      <button type="button" className="button" onClick={() => void query.refetch()}>
        Try again
      </button>
    </p>
  ) : (
    <p className="muted" role="status">
      Loading…
    </p>
  );
}
