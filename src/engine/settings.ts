export type InstrumentMark = {
  tick: number;
  program: number;
  bank: number;
};

export type SongSettings = {
  transpose: number;
  tempoPercent: number;
  volume: number;
  instrument: number | null;
  instrumentBank: number;
  instrumentMarks: InstrumentMark[];
};

export function defaultSettings(partial?: Partial<SongSettings>): SongSettings {
  return {
    transpose: partial?.transpose ?? 0,
    tempoPercent: partial?.tempoPercent ?? 100,
    volume: partial?.volume ?? 0.85,
    instrument: partial?.instrument ?? null,
    instrumentBank: partial?.instrumentBank ?? 0,
    instrumentMarks: partial?.instrumentMarks ?? [],
  };
}

export function instrumentAtTick(settings: SongSettings, tick: number): { program: number; bank: number } | null {
  let choice = settings.instrument == null ? null : { program: settings.instrument, bank: settings.instrumentBank };
  for (const mark of settings.instrumentMarks) {
    if (mark.tick <= tick) choice = { program: mark.program, bank: mark.bank };
  }
  return choice;
}
