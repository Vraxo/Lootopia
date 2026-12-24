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
  /** Seconds until the eye next shrinks. */
  storm: number;
  stormRadius: number;
  /** Metres the player stands beyond the storm wall; negative inside the eye. */
  stormDepth: number;
  /** Name of the area the player is in. */
  place: string;
}

export type GameEventKind = 'hit' | 'elim' | 'damage' | 'reload' | 'storm';
export type HudCallback = (state: HudState) => void;
export type EventCallback = (kind: GameEventKind, message: string) => void;
export type FinishCallback = (won: boolean) => void;
