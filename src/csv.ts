export function parseCsv(text: string) {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') (cell += '"'), i++;
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',' || ch === '\n') {
      rows.at(-1)!.push(cell);
      cell = '';
      if (ch === '\n') rows.push([]);
    } else if (ch !== '\r') cell += ch;
  }
  rows.at(-1)!.push(cell);
  return rows;
}

export const STATUS = /^(Live from Argo Order|Frozen .+?)\. .*\/c\/([a-z2-9]{10})$/;

export function blocks(grid: string[][]) {
  return grid.flatMap((cells, row) =>
    cells.flatMap((text, col) => {
      const id = text.match(STATUS)?.[2];
      if (!id) return [];
      let top = Math.max(row - 2, 0);
      while (top > 0 && grid[top - 1]!.slice(col).some(Boolean)) top--;
      const rows = grid.slice(top, row - 1);
      let right = col;
      while (rows.some((r) => r[right + 1])) right++;
      return [{ id, text, row, col, top, right }];
    }),
  );
}
