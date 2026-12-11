export type ServiceSlide = {
  number: number;
  image: string;
  cue: string;
  detail: string;
  songId: string | null;
};

export type ServiceSong = {
  id: string;
  title: string;
  file: string;
  slideStart: number;
  slideEnd: number;
  tempoPercent: number;
  volume: number;
  instrument: number | null;
  instrumentName: string;
};

export type ServiceFile = {
  id: string;
  church: string;
  title: string;
  pptxName: string;
  slides: ServiceSlide[];
  songs: ServiceSong[];
};
