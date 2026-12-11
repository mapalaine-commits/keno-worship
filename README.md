# Keno Worship

Slide deck configuration for Keno Christian Church. This Windows app is used before the service to check the slides and set the pitch, tempo, volume, and instrument for each song. The PowerPoint it creates is what is opened on Sunday.

The December 13, 2026 Advent Joy service is included: 89 slides and these songs.

1. Joyful, Joyful We Adore Thee
2. O Come, O Come, Emmanuel
3. Majesty
4. While Shepherds Watched Their Flocks
5. O Holy Night
6. Trust and Obey

## Open the Windows app

Unzip `Keno-Worship-1.0.0-win.zip`, open the folder, and double-click `Keno Worship.exe`. No account and no internet connection are required. Windows may say it does not recognize the app. Choose More info, then Run anyway.

The projector button opens a second window. Drag that window onto the projector. Black screen hides the slide there.

## What the service PowerPoint does

Advance the welcome and announcement slides by hand. On a song:

- The title slide does not start music.
- Advance to the first screen of words. The music has not started.
- The next click starts the music and leaves that screen up.
- The following click advances the words. Keep advancing by hand while the music plays.
- The music keeps playing through the blank slide after the song.
- The click that leaves that blank slide finishes the music.

Each song is recorded as a 128 kbps stereo MP3 from its MIDI file, using the pitch, tempo, volume, and instrument set in the app. Quiet time before the first note is trimmed so the sound starts immediately. Changing the instrument while a song is playing records that change at that moment, and the MP3 follows it.

Saving that PowerPoint keeps a copy on the device and commits another copy to this repository under `decks/`. The December 13 service already committed here stays the first version. Each later save is another commit on `main`. The phone and Windows app send the file to GitHub directly, so Git does not have to be installed.

## Instruments included

- `FluidR3_GM.sf2`, the large General MIDI soundfont (about 142 MB). Frank Wen, MIT license.
- `TimGM6mb.sf2`, a smaller General MIDI soundfont (about 6 MB).

Soundfonts (`.sf2`, `.sf3`) and WAV recordings can be added from the instrument list. Name a recording with its pitch, such as `Flute_C4.wav`, when one note should cover the keyboard.

## Develop

```bash
npm install
npm test
npm run dev
npm run dist:win
```

`npm run dist:win` writes `release/Keno-Worship-1.0.0-win.zip`.
