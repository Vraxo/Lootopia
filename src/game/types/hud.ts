// HUD state pushed to the DOM layer and the game-event callback types.
export interface HudState {
  health: number;
  shield: number;
  ammo: number;
  reserve: number;
  weapon: number;
  remaining: number;
  elims: number;
  time: number;
  storm: number;
}

export type GameEventKind = 'hit' | 'elim' | 'damage' | 'reload' | 'storm';
export type HudCallback = (state: HudState) => void;
export type EventCallback = (kind: GameEventKind, message: string) => void;
export type FinishCallback = (won: boolean) => void;
