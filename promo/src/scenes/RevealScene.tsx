import React from "react";
import {
  AbsoluteFill,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {
  ACT_TIMING,
  BRAND,
  MEDIA_PATHS,
  PromoFormat,
  getBeatImpulse,
} from "../design/tokens";
import { FONTS } from "../design/fonts";
import { HelixLogo } from "../components/HelixLogo";
import {
  BadgePill,
  BeatFlash,
  KineticHeadline,
  SceneContainer,
  SceneFade,
  WindowFrame,
  useLayoutMode,
} from "../components/SharedMotion";

export interface RevealSceneProps {
  format?: PromoFormat;
}

const HERO_PILLS = [
  { label: "12+ ACP Agents", color: BRAND.electricCyan },
  { label: "100% Local Voice", color: BRAND.emerald },
  { label: "Multi-Model Teamwork", color: BRAND.violet },
] as const;

export const RevealScene: React.FC<RevealSceneProps> = ({ format }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const layout = useLayoutMode();
  const isVertical = format ? format === "vertical" : layout.isVertical;
  const { safeX, safeY } = layout;

  const duration = ACT_TIMING.act2.duration; // 180 frames (6.0s)
  const beatImpulse = getBeatImpulse(frame, 5.5);

  // Beat-drop shockwave ring (frames 0..32)
  const ringProgress = interpolate(frame, [0, 32], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const ringScale = interpolate(ringProgress, [0, 1], [0.2, isVertical ? 2.4 : 2.9]);
  const ringOpacity = interpolate(ringProgress, [0, 0.25, 1], [0.95, 0.65, 0]);

  // Helix double-helix stroke draw-in (frames 0..24)
  const drawProgress = interpolate(frame, [0, 24], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Logo pop-in spring on bass drop
  const logoPop = spring({
    frame,
    fps,
    config: { damping: 13, stiffness: 170, mass: 0.75 },
  });

  // Bloom halo behind logo
  const bloomScale = interpolate(logoPop, [0, 1], [0.4, 1]) + beatImpulse * 0.14;
  const bloomOpacity = interpolate(frame, [0, 14, 70], [0.2, 0.95, 0.62], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Phase transition: Hero lockup glides up at frame 54 as 3D workspace rises
  const revealDock = spring({
    frame: Math.max(0, frame - 54),
    fps,
    config: { damping: 18, stiffness: 110, mass: 0.9 },
  });

  // Header vertical glide & slight scale down to make room for the 3D workspace
  const headerTranslateY = interpolate(
    revealDock,
    [0, 1],
    [isVertical ? 360 : 190, 0],
  );
  const headerScale = interpolate(
    revealDock,
    [0, 1],
    [1.1, isVertical ? 0.92 : 0.86],
  );

  // 3D perspective rise of `shot-getting-started-workspace.png`
  const workspaceSpring = spring({
    frame: Math.max(0, frame - 64),
    fps,
    config: { damping: 16, stiffness: 95, mass: 1.0 },
  });
  const workspaceOpacity = interpolate(frame, [62, 82], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const workspaceRotateX = interpolate(workspaceSpring, [0, 1], [28, 5]);
  const workspaceTranslateY = interpolate(workspaceSpring, [0, 1], [190, 0]);
  const workspaceScale = interpolate(workspaceSpring, [0, 1], [0.88, 1]);
  // Gentle continuous float once settled
  const floatY = Math.sin(frame * 0.065) * 4 * workspaceSpring;

  const sublineOpacity = interpolate(frame, [26, 42], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <SceneFade durationInFrames={duration} fadeInFrames={0} fadeOutFrames={10}>
      <SceneContainer
        background={BRAND.bgDeep}
        accentColor={BRAND.electricCyan}
        secondaryColor={BRAND.cobaltStrong}
        gridOpacity={0.14}
      >
        {/* Radial bloom aura behind the logo */}
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: isVertical ? "28%" : "30%",
            width: isVertical ? 680 : 880,
            height: isVertical ? 680 : 880,
            borderRadius: "50%",
            transform: `translate(-50%, -50%) scale(${bloomScale})`,
            background: `radial-gradient(circle, ${BRAND.electricCyan}38 0%, ${BRAND.cobaltStrong}22 38%, transparent 72%)`,
            opacity: bloomOpacity,
            pointerEvents: "none",
          }}
        />

        {/* Bass-drop expanding shockwave ring */}
        {ringOpacity > 0.01 && (
          <div
            style={{
              position: "absolute",
              left: "50%",
              top: "50%",
              width: 420,
              height: 420,
              borderRadius: "50%",
              border: `3px solid ${BRAND.electricCyan}`,
              boxShadow: `0 0 42px ${BRAND.electricCyan}, inset 0 0 28px ${BRAND.cobalt}`,
              transform: `translate(-50%, -50%) scale(${ringScale})`,
              opacity: ringOpacity,
              pointerEvents: "none",
            }}
          />
        )}

        <AbsoluteFill
          style={{
            padding: `${safeY}px ${safeX}px`,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          {/* Hero Logo + Tagline Lockup */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: isVertical ? 22 : 16,
              transform: `translateY(${headerTranslateY}px) scale(${headerScale})`,
              transformOrigin: "top center",
              zIndex: 2,
            }}
          >
            <div style={{ transform: `scale(${logoPop})` }}>
              <HelixLogo
                size={isVertical ? 116 : 92}
                drawProgress={drawProgress}
                pulseOnBeat
                showWordmark
                layout="horizontal"
                wordmarkSize={isVertical ? 76 : 64}
                subtitle="ACP WORKSPACE"
              />
            </div>

            <BadgePill
              label="INTRODUCING HELIX"
              accentColor={BRAND.electricCyan}
              delay={14}
            />

            <KineticHeadline
              lines={["One Harness.", "Every AI Agent."]}
              accentLineIndex={1}
              delay={18}
              staggerFrames={6}
              fontSize={isVertical ? 72 : 66}
            />

            <div
              style={{
                fontFamily: FONTS.sans,
                fontSize: isVertical ? 24 : 21,
                fontWeight: 500,
                color: BRAND.textSecondary,
                textAlign: "center",
                maxWidth: isVertical ? 820 : 760,
                lineHeight: 1.4,
                opacity: sublineOpacity,
              }}
            >
              Native desktop speed in Rust &amp; Tauri. Zero vendor lock-in.
            </div>
          </div>

          {/* 3D Perspective Rise of Helix Workspace Screenshot */}
          <div
            style={{
              width: "100%",
              maxWidth: isVertical ? 952 : 1240,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: isVertical ? 28 : 18,
              opacity: workspaceOpacity,
              perspective: 1400,
              zIndex: 1,
            }}
          >
            <div
              style={{
                width: "100%",
                transform: `translateY(${workspaceTranslateY + floatY}px) rotateX(${workspaceRotateX}deg) scale(${workspaceScale})`,
                transformOrigin: "center bottom",
              }}
            >
              <WindowFrame
                title="Helix — Workspace · Unified ACP Harness"
                badge="RUST · TAURI v2"
                accentColor={BRAND.electricCyan}
                style={{
                  width: "100%",
                  boxShadow: `0 40px 110px rgba(0, 0, 0, 0.78), 0 0 ${48 + beatImpulse * 28}px ${BRAND.electricCyan}2e`,
                }}
              >
                <div
                  style={{
                    width: "100%",
                    aspectRatio: isVertical ? "16 / 10.5" : "16 / 9.2",
                    backgroundColor: "#080d18",
                    overflow: "hidden",
                    position: "relative",
                  }}
                >
                  <Img
                    src={staticFile(MEDIA_PATHS.shotWorkspace)}
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      objectPosition: "top center",
                      display: "block",
                    }}
                  />
                  {/* Subtle glass specular sweep */}
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      background:
                        "linear-gradient(125deg, rgba(255,255,255,0.08) 0%, transparent 32%, transparent 100%)",
                      pointerEvents: "none",
                    }}
                  />
                </div>
              </WindowFrame>
            </div>

            {/* Feature callout chips below the workspace */}
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "center",
                gap: isVertical ? 14 : 18,
              }}
            >
              {HERO_PILLS.map((pill, idx) => {
                const pillSpring = spring({
                  frame: Math.max(0, frame - 92 - idx * 8),
                  fps,
                  config: { damping: 16, stiffness: 190, mass: 0.7 },
                });
                return (
                  <div
                    key={pill.label}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 10,
                      padding: isVertical ? "12px 20px" : "9px 18px",
                      borderRadius: 999,
                      backgroundColor: "rgba(11, 17, 30, 0.85)",
                      border: `1px solid ${pill.color}55`,
                      fontFamily: FONTS.mono,
                      fontSize: isVertical ? 17 : 14,
                      fontWeight: 600,
                      color: BRAND.textPrimary,
                      letterSpacing: "0.04em",
                      opacity: pillSpring,
                      transform: `translateY(${interpolate(pillSpring, [0, 1], [16, 0])}px)`,
                    }}
                  >
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 999,
                        backgroundColor: pill.color,
                        boxShadow: `0 0 10px ${pill.color}`,
                      }}
                    />
                    {pill.label}
                  </div>
                );
              })}
            </div>
          </div>
        </AbsoluteFill>

        {/* Bass-drop flash on frame 0 */}
        <BeatFlash
          triggerFrame={0}
          durationFrames={18}
          color={BRAND.electricCyan}
          maxOpacity={0.62}
        />
      </SceneContainer>
    </SceneFade>
  );
};
