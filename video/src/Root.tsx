import React from "react";
import { Composition } from "remotion";
import { FPS, TOTAL, SignalOutFilm } from "./Film";
export const RemotionRoot: React.FC = () => (
  <Composition id="SignalOut" component={SignalOutFilm} durationInFrames={TOTAL} fps={FPS} width={1920} height={1080} />
);
