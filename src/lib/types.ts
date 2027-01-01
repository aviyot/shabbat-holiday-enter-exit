export type ShabatRecordSource = "gov" | "hebcal";

export interface ShabatRecord {
  heb_date: string;
  date: string;
  parasha: string;
  type: string;
  Jerusalem_in: string;
  Jerusalem_out: string;
  TelAviv_in: string;
  TelAviv_out: string;
  BeerSheva_in: string;
  BeerSheva_out: string;
  Hayfa_in: string;
  Hayfa_out: string;
  source?: ShabatRecordSource;
}

/** @deprecated Use ShabatRecord instead. */
export type ShabatEnteExit = ShabatRecord;

export interface IsraeliCity {
  geonameId: number;
  displayName: string;
  searchNames: string[];
}

export interface IsraeliCityTimes {
  enter: string;
  exit: string;
}
