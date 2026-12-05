import type { Workspace } from './api/types';
import { workspaceSlotNumber } from './booking';

export interface CellCoord {
  row: number; // от 1 до rows
  col: number; // от 1 до cols
}

export interface FloorplanConfig {
  rows: number;
  cols: number;
  /** Привязка ID рабочего места к клетке сетки */
  desks: Record<number, CellCoord>;
  /** Координаты зон отдыха (можно переставлять или скрывать, если null) */
  restLeft: CellCoord | null;
  restRight: CellCoord | null;
}

const STORAGE_KEY = 'tviyhub_floorplan_v1';

// Стандартная расстановка для первых 8 слотов (как было изначально)
const DEFAULT_SLOT_COORDS: Record<number, CellCoord> = {
  1: { row: 1, col: 2 },
  2: { row: 1, col: 3 },
  3: { row: 1, col: 4 },
  4: { row: 2, col: 2 },
  5: { row: 2, col: 3 },
  6: { row: 3, col: 4 },
  7: { row: 3, col: 1 },
  8: { row: 4, col: 1 },
};

export function loadFloorplan(
  workspaces: Workspace[],
  remoteConfig?: Partial<FloorplanConfig> | null,
): FloorplanConfig {
  let saved: Partial<FloorplanConfig> | null = remoteConfig ?? null;
  if (!saved) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch {
      // ignore storage errors
    }
  }

  const desks = workspaces.filter(w => w.type === 'DESK');
  const mappedDesks: Record<number, CellCoord> = {};
  const occupied = new Set<string>();

  const restLeft: CellCoord | null =
    saved && 'restLeft' in saved ? (saved.restLeft ?? null) : { row: 1, col: 1 };
  const restRight: CellCoord | null =
    saved && 'restRight' in saved ? (saved.restRight ?? null) : { row: 2, col: 4 };

  if (restLeft) occupied.add(`${restLeft.row}:${restLeft.col}`);
  if (restRight) occupied.add(`${restRight.row}:${restRight.col}`);

  let rows = Math.max(3, Math.min(10, Number(saved?.rows) || 3));
  let cols = Math.max(2, Math.min(8, Number(saved?.cols) || 4));

  // 1. Сначала расставляем столы, у которых уже есть сохранённые координаты
  for (const desk of desks) {
    const pos = saved?.desks?.[desk.id];
    if (pos && pos.row >= 1 && pos.col >= 1) {
      mappedDesks[desk.id] = pos;
      occupied.add(`${pos.row}:${pos.col}`);
      if (pos.row > rows) rows = pos.row;
      if (pos.col > cols) cols = pos.col;
    }
  }

  // 2. Для новых или ещё не расставленных столов подбираем позицию
  for (const desk of desks) {
    if (mappedDesks[desk.id]) continue;

    // Пробуем стандартную позицию по номеру (только если конфигурация ещё не сохранялась)
    if (!saved) {
      const slot = workspaceSlotNumber(desk);
      const def = DEFAULT_SLOT_COORDS[slot];
      if (def && !occupied.has(`${def.row}:${def.col}`)) {
        mappedDesks[desk.id] = def;
        occupied.add(`${def.row}:${def.col}`);
        if (def.row > rows) rows = def.row;
        if (def.col > cols) cols = def.col;
        continue;
      }
    }

    // Иначе ищем первую свободную клетку
    let placed = false;
    for (let r = 1; r <= rows && !placed; r++) {
      for (let c = 1; c <= cols && !placed; c++) {
        if (!occupied.has(`${r}:${c}`)) {
          mappedDesks[desk.id] = { row: r, col: c };
          occupied.add(`${r}:${c}`);
          placed = true;
        }
      }
    }

    // Если вся сетка забита — автоматически добавляем ряд
    if (!placed) {
      rows += 1;
      mappedDesks[desk.id] = { row: rows, col: 1 };
      occupied.add(`${rows}:1`);
    }
  }

  return { rows, cols, desks: mappedDesks, restLeft, restRight };
}

export function saveFloorplan(config: FloorplanConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}
