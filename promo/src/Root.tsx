import React from "react";
import { Composition } from "remotion";
import { FORMAT_SPECS, FPS, TOTAL_FRAMES } from "./design/tokens";
import { HelixPromo, HelixPromoProps } from "./HelixPromo";
import {
  HelixTeamworkSocial,
  TEAMWORK_SOCIAL_FRAMES,
} from "./HelixTeamworkSocial";

const defaultLandscapeProps: HelixPromoProps = {
  format: "landscape",
  enableAudio: true,
};

const defaultVerticalProps: HelixPromoProps = {
  format: "vertical",
  enableAudio: true,
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id={FORMAT_SPECS.landscape.id}
        component={HelixPromo as unknown as React.FC<Record<string, unknown>>}
        durationInFrames={TOTAL_FRAMES}
        fps={FPS}
        width={FORMAT_SPECS.landscape.width}
        height={FORMAT_SPECS.landscape.height}
        defaultProps={defaultLandscapeProps as unknown as Record<string, unknown>}
      />
      <Composition
        id={FORMAT_SPECS.vertical.id}
        component={HelixPromo as unknown as React.FC<Record<string, unknown>>}
        durationInFrames={TOTAL_FRAMES}
        fps={FPS}
        width={FORMAT_SPECS.vertical.width}
        height={FORMAT_SPECS.vertical.height}
        defaultProps={defaultVerticalProps as unknown as Record<string, unknown>}
      />
      <Composition
        id="HelixTeamworkSocial"
        component={HelixTeamworkSocial}
        durationInFrames={TEAMWORK_SOCIAL_FRAMES}
        fps={FPS}
        width={1920}
        height={1080}
      />
    </>
  );
};
