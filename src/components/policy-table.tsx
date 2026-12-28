/** A table in the privacy policy: scrolls on its own, and folds into cards on a phone (globals.css). */
export function PolicyTable({ caption, head, rows }: { caption: string; head: string[]; rows: string[][] }) {
  return (
    <div className="policy-table-wrap" role="region" aria-label={caption} tabIndex={0}>
      <table className="policy-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {head.map(h => (
              <th scope="col" key={h}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row[0]}>
              {row.map((cell, i) => (
                <td key={i} data-label={head[i]}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
