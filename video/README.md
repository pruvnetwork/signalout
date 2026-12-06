# SignalOut demo video

The demo video (2:12, 1920×1080) is made in code with [Remotion](https://remotion.dev). Watch it at https://youtu.be/gwzFY9Kbj9A.

- `src/Film.tsx`: every scene, timed to the voice-over
- `src/captions.ts`: English subtitles, timed with whisper
- `scripts/audio.py`: synthesizes the music and sound effects with numpy (no licensed audio)
- `capture.mjs`: records the real app (`app.html`) on an X Layer fork with the network switched off, as two phones and a second courier
- `capture2.mjs`, `capture3.mjs`, `capture4.mjs`: capture the live site and the mainnet transactions on OKLink

```bash
npm install
python3 scripts/audio.py              # writes public/sfx/*.wav
npx remotion render SignalOut out/signalout.mp4
```

Voice-over: ElevenLabs (`public/vo.mp3`).
