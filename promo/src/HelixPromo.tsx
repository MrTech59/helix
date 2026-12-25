import React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile } from "remotion";
import {
  ACT_TIMING,
  BRAND,
  MEDIA_PATHS,
  PromoFormat,
} from "./design/tokens";
import { BeatFlash } from "./components/SharedMotion";
import { AgitateScene } from "./scenes/AgitateScene";
import { RevealScene } from "./scenes/RevealScene";
import { AgentHubScene } from "./scenes/AgentHubScene";
import { VoiceScene } from "./scenes/VoiceScene";
import { ThemesScene } from "./scenes/ThemesScene";
import { TeamworkScene } from "./scenes/TeamworkScene";
import { CaptainScene } from "./scenes/CaptainScene";
import { OutroScene } from "./scenes/OutroScene";

export interface HelixPromoProps {
  format?: PromoFormat;
  /**
   * Enable the generated 120 BPM soundtrack (`promo/public/audio/soundtrack.wav`).
   * Enabled by default for full promo playback and rendering.
   */
  enableAudio?: boolean;
}

/**
 * Beat-aligned transition accents at Act 3–7 downbeats.
 * Act 1 -> Act 2 (frame 360) is intentionally handled by Act 1's hard silence
 * (frames 345–360) and Act 2's dedicated bass-drop shockwave + flash.
 */
const ACT_TRANSITION_FLASHES: readonly {
  frame: number;
  color: string;
  intensity: number;
}[] = [
  { frame: ACT_TIMING.act3.start, color: BRAND.electricCyan, intensity: 0.24 },
  { frame: ACT_TIMING.act4.start, color: BRAND.emerald, intensity: 0.22 },
  { frame: ACT_TIMING.act5.start, color: BRAND.violet, intensity: 0.24 },
  { frame: ACT_TIMING.act6.start, color: BRAND.cyan, intensity: 0.24 },
  { frame: ACT_TIMING.act7.start, color: BRAND.emerald, intensity: 0.22 },
  { frame: ACT_TIMING.act8.start, color: BRAND.electricCyan, intensity: 0.26 },
];

export const HelixPromo: React.FC<HelixPromoProps> = ({
  format,
  enableAudio = true,
}) => {
  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.bgDeep }}>
      {enableAudio && <Audio src={staticFile(MEDIA_PATHS.soundtrack)} />}

      {/* Act 1: Agitate (0–360, 0:00–0:12, hard silence 345–360) */}
      <Sequence
        name={`Act 1: ${ACT_TIMING.act1.name}`}
        from={ACT_TIMING.act1.start}
        durationInFrames={ACT_TIMING.act1.duration}
      >
        <AgitateScene format={format} />
      </Sequence>

      {/* Act 2: Reveal (360–540, 0:12–0:18, bass drop at 360) */}
      <Sequence
        name={`Act 2: ${ACT_TIMING.act2.name}`}
        from={ACT_TIMING.act2.start}
        durationInFrames={ACT_TIMING.act2.duration}
      >
        <RevealScene format={format} />
      </Sequence>

      {/* Act 3: Agent Hub (540–840, 0:18–0:28) */}
      <Sequence
        name={`Act 3: ${ACT_TIMING.act3.name}`}
        from={ACT_TIMING.act3.start}
        durationInFrames={ACT_TIMING.act3.duration}
      >
        <AgentHubScene format={format} />
      </Sequence>

      {/* Act 4: Local Voice (840–1080, 0:28–0:36) */}
      <Sequence
        name={`Act 4: ${ACT_TIMING.act4.name}`}
        from={ACT_TIMING.act4.start}
        durationInFrames={ACT_TIMING.act4.duration}
      >
        <VoiceScene format={format} />
      </Sequence>

      {/* Act 5: Themes & AI Theme Builder (1080–1440, 0:36–0:48) */}
      <Sequence
        name={`Act 5: ${ACT_TIMING.act5.name}`}
        from={ACT_TIMING.act5.start}
        durationInFrames={ACT_TIMING.act5.duration}
      >
        <ThemesScene durationInFrames={ACT_TIMING.act5.duration} />
      </Sequence>

      {/* Act 6: Multi-Model Agent Teamwork (1440–1740, 0:48–0:58) */}
      <Sequence
        name={`Act 6: ${ACT_TIMING.act6.name}`}
        from={ACT_TIMING.act6.start}
        durationInFrames={ACT_TIMING.act6.duration}
      >
        <TeamworkScene durationInFrames={ACT_TIMING.act6.duration} />
      </Sequence>

      {/* Act 7: Captain Mode & Simple View — Chaos to Bliss (1740–2040, 0:58–1:08) */}
      <Sequence
        name={`Act 7: ${ACT_TIMING.act7.name}`}
        from={ACT_TIMING.act7.start}
        durationInFrames={ACT_TIMING.act7.duration}
      >
        <CaptainScene format={format} durationInFrames={ACT_TIMING.act7.duration} />
      </Sequence>

      {/* Act 8: Power Bento & Outro CTA (2040–2340, 1:08–1:18) */}
      <Sequence
        name={`Act 8: ${ACT_TIMING.act8.name}`}
        from={ACT_TIMING.act8.start}
        durationInFrames={ACT_TIMING.act8.duration}
      >
        <OutroScene durationInFrames={ACT_TIMING.act8.duration} />
      </Sequence>

      {/* Crisp beat-aligned transition accents on Act 3–7 downbeats */}
      {ACT_TRANSITION_FLASHES.map((flash) => (
        <BeatFlash
          key={flash.frame}
          triggerFrame={flash.frame}
          durationFrames={8}
          color={flash.color}
          maxOpacity={flash.intensity}
        />
      ))}
    </AbsoluteFill>
  );
};

export { ACT_TIMING };
