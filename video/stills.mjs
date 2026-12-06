import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
const frames = process.argv.slice(2).map(Number);
const serveUrl = await bundle({ entryPoint: "src/index.ts" });
const browserExecutable = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const composition = await selectComposition({ serveUrl, id: "SignalOut", browserExecutable });
for (const frame of frames) {
  await renderStill({ composition, serveUrl, frame, output: `stills/s${String(frame).padStart(4, "0")}.png`, browserExecutable, scale: 0.5 });
  process.stdout.write(frame + " ");
}
