import { useWindowDimensions } from "react-native";

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/**
 * Returns responsive layout metrics scaled cleanly for small to large mobile screens.
 */
export const useResponsive = () => {
  const { width, height } = useWindowDimensions();

  const isCompact = width < 360 || height < 700;
  const orbSize = clamp(Math.round(Math.min(width * 0.56, height * 0.3)), 186, 260);
  const horizontalPadding = clamp(Math.round(width * 0.048), 14, 24);
  const contentMaxWidth = Math.min(width, 520);

  return {
    width,
    height,
    isCompact,
    orbSize,
    horizontalPadding,
    contentMaxWidth,
  };
};
