import Svg, { Circle, Path, Line, Rect } from "react-native-svg";

/**
 * Cohesive dual-tone custom vector SVG icon set for all 27 FlowOS avatar emotes
 * (24x24 viewBox, 1.75px stroke, soft accent fills). Zero raw emoji fallback!
 */
export default function EmoteSvgIcon({ id = "wave", size = 24, active = false, color, accent }) {
  const stroke = color || (active ? "#38bdf8" : "#cbd5e1");
  const fill = accent || (active ? "rgba(56, 189, 248, 0.22)" : "rgba(148, 163, 184, 0.12)");
  const pink = active ? "#f472b6" : "#ec4899";
  const amber = "#f59e0b";
  const sw = 1.75;

  const renderGlyph = () => {
    switch (id) {
      case "wink_left":
        return (
          <>
            <Circle cx="12" cy="12" r="9" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Path d="M7.5 10.5c.8-.9 2.2-.9 3 0" stroke={pink} strokeWidth={sw} strokeLinecap="round" fill="none" />
            <Circle cx="15.5" cy="10" r="1.2" fill={stroke} />
            <Path d="M8.5 15c1.1 1.5 5.9 1.5 7 0" stroke={stroke} strokeWidth={sw} strokeLinecap="round" fill="none" />
          </>
        );
      case "wink_right":
        return (
          <>
            <Circle cx="12" cy="12" r="9" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Circle cx="8.5" cy="10" r="1.2" fill={stroke} />
            <Path d="M13.5 10.5c.8-.9 2.2-.9 3 0" stroke={pink} strokeWidth={sw} strokeLinecap="round" fill="none" />
            <Path d="M8.5 15c1.1 1.5 5.9 1.5 7 0" stroke={stroke} strokeWidth={sw} strokeLinecap="round" fill="none" />
          </>
        );
      case "flying_kiss":
        return (
          <>
            <Circle cx="10.5" cy="12.5" r="8" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Circle cx="8" cy="10.5" r="1" fill={stroke} />
            <Path d="M12.2 11c.7-.8 1.8-.8 2.5 0" stroke={pink} strokeWidth={sw} strokeLinecap="round" fill="none" />
            <Circle cx="11.5" cy="15.5" r="1.2" fill={pink} />
            <Path d="M19.5 6.5c-1.2-1.4-3-.3-2.1 1.4.4.7 2.1 2.1 2.1 2.1s1.7-1.4 2.1-2.1c.9-1.7-.9-2.8-2.1-1.4z" fill={pink} />
          </>
        );
      case "shy_smile":
        return (
          <>
            <Circle cx="12" cy="12" r="9" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Circle cx="7.3" cy="13.5" r="1.7" fill="rgba(244, 114, 182, 0.45)" />
            <Circle cx="16.7" cy="13.5" r="1.7" fill="rgba(244, 114, 182, 0.45)" />
            <Path d="M7.8 10.5c.7-.7 1.7-.7 2.4 0M13.8 10.5c.7-.7 1.7-.7 2.4 0" stroke={stroke} strokeWidth={sw} strokeLinecap="round" fill="none" />
            <Path d="M9.5 15.2c1 1 4 1 5 0" stroke={stroke} strokeWidth={sw} strokeLinecap="round" fill="none" />
          </>
        );
      case "finger_heart":
        return (
          <Path
            d="M12 20s-7.5-4.7-9-9.1C1.8 7.5 4.2 4.5 7.4 4.5c2 0 3.6 1.1 4.6 2.8 1-1.7 2.6-2.8 4.6-2.8 3.2 0 5.6 3 4.4 6.4C19.5 15.3 12 20 12 20z"
            fill="rgba(244, 114, 182, 0.28)"
            stroke={pink}
            strokeWidth={sw}
            strokeLinejoin="round"
          />
        );
      case "peace":
        return (
          <>
            <Path d="M9.5 12V4.5a1.5 1.5 0 0 1 3 0V11" stroke={stroke} strokeWidth={sw} strokeLinecap="round" fill={fill} />
            <Path d="M12.5 11.5l2.2-6.2a1.45 1.45 0 0 1 2.7 1L15 13" stroke={stroke} strokeWidth={sw} strokeLinecap="round" fill={fill} />
            <Path d="M8 12.5h8.2a2 2 0 0 1 2 2v1.2a5.5 5.5 0 0 1-5.5 5.5h-1.2a5 5 0 0 1-5-5V14a1.5 1.5 0 0 1 1.5-1.5z" fill={fill} stroke={stroke} strokeWidth={sw} />
          </>
        );
      case "wave":
        return (
          <>
            <Path d="M7.5 13.5l-2-4.8a1.4 1.4 0 0 1 2.6-1.1l1.5 3.6M10 11V4.8a1.4 1.4 0 0 1 2.8 0V11M12.8 11V5.6a1.4 1.4 0 0 1 2.8 0V12M15.6 12V8.2a1.3 1.3 0 0 1 2.6 0v5.5a6 6 0 0 1-11.5 2.4l-1-2.2" fill={fill} stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
            <Path d="M3.5 5.5c.4-1.1 1.2-2 2.2-2.5M19.5 4.2c1 .5 1.6 1.4 2 2.5" stroke={active ? "#38bdf8" : "#94a3b8"} strokeWidth={1.4} strokeLinecap="round" fill="none" />
          </>
        );
      case "raise_hand":
        return (
          <>
            <Circle cx="12" cy="6.8" r="2.6" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Path d="M8.5 20v-5.5a3.5 3.5 0 0 1 7 0V20M15.5 14l2.5-7a1.2 1.2 0 1 1 2.2.8l-3 8.2" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </>
        );
      case "nod_yes":
        return (
          <>
            <Circle cx="12" cy="11.5" r="7.5" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Path d="M8.5 10.5v1M15.5 10.5v1" stroke={stroke} strokeWidth={sw} strokeLinecap="round" />
            <Path d="M9.5 14.2c1.2 1 3.8 1 5 0" stroke={stroke} strokeWidth={sw} strokeLinecap="round" fill="none" />
            <Path d="M12 19.5v2.5M10 20.3l2 2 2-2" stroke="#34d399" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </>
        );
      case "shake_no":
        return (
          <>
            <Circle cx="12" cy="12" r="7.5" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Path d="M9.2 10.5v1M14.8 10.5v1M9.5 15h5" stroke={stroke} strokeWidth={sw} strokeLinecap="round" />
            <Path d="M3 12h2M4.3 10.2L2.5 12l1.8 1.8M21 12h-2M19.7 10.2l1.8 1.8-1.8 1.8" stroke="#f87171" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </>
        );
      case "bow":
        return (
          <>
            <Circle cx="15.5" cy="7.5" r="2.6" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Path d="M6.5 19.5v-5.5c0-2 1.8-3.8 4-4.2l4 1.2M6.5 14l4.5 2.5v3" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </>
        );
      case "shrug":
        return (
          <>
            <Circle cx="12" cy="7.2" r="2.8" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Path d="M3.5 11.5l3.2 2.8h10.6l3.2-2.8M7 14.3V20M17 14.3V20" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </>
        );
      case "think_chin":
        return (
          <>
            <Circle cx="12" cy="11" r="8" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Circle cx="9.2" cy="9.5" r="1" fill={stroke} />
            <Circle cx="14.8" cy="9.5" r="1" fill={stroke} />
            <Path d="M9.5 14h4.2" stroke={stroke} strokeWidth={sw} strokeLinecap="round" />
            <Path d="M8.5 20l2-4.2h2.2l1.3 4.2" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill={fill} />
          </>
        );
      case "cross_arms":
        return (
          <>
            <Circle cx="12" cy="6.2" r="2.8" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Path d="M6.5 15.5l11-3.2M17.5 15.5l-11-3.2M7 12v8M17 12v8" stroke={stroke} strokeWidth={sw} strokeLinecap="round" />
          </>
        );
      case "salute":
        return (
          <>
            <Circle cx="11" cy="12" r="7.5" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Path d="M8.5 11v.8M13.5 11v.8M9 14.5h4" stroke={stroke} strokeWidth={sw} strokeLinecap="round" />
            <Path d="M13 8l7-2.2a1.3 1.3 0 0 1 .8 2.5L15 10" stroke={amber} strokeWidth={sw} strokeLinecap="round" fill={fill} />
          </>
        );
      case "clap":
        return (
          <>
            <Path d="M8 14l-3.2-5a1.5 1.5 0 0 1 2.5-1.6L11 13M16 14l3.2-5a1.5 1.5 0 0 0-2.5-1.6L13 13" stroke={stroke} strokeWidth={sw} strokeLinecap="round" fill={fill} />
            <Path d="M7.5 14.5a4.5 4.5 0 0 0 9 0V12h-9v2.5z" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Path d="M12 2.5v2M7 4l1.2 1.6M17 4l-1.2 1.6" stroke={amber} strokeWidth={1.5} strokeLinecap="round" />
          </>
        );
      case "thumbs_up":
        return (
          <>
            <Rect x="3.5" y="10.5" width="4" height="9" rx="1.2" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Path d="M7.5 11.5l3.5-7a2 2 0 0 1 3.7 1.1L14 10h4.5a2 2 0 0 1 1.9 2.5l-1.3 5.2a2.2 2.2 0 0 1-2.1 1.8H7.5z" fill={fill} stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />
          </>
        );
      case "cheer_pump":
        return (
          <>
            <Circle cx="12" cy="8.5" r="2.6" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Path d="M5.5 4.5L8.5 12h7l3-7.5M9 12v8M15 12v8" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <Path d="M12 2.2v1.6M4 9l-1.4.8M20 9l1.4.8" stroke={amber} strokeWidth={1.5} strokeLinecap="round" />
          </>
        );
      case "dance_groove":
        return (
          <>
            <Circle cx="12" cy="5.5" r="2.5" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Path d="M5.5 10l4.5-1 4 2 4.5-3M10.5 9l-1.5 5 4.5 1.5L15 21M9 14l-3.5 6" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <Path d="M19 14v4M19 14l2.5-1" stroke={pink} strokeWidth={1.5} strokeLinecap="round" />
          </>
        );
      case "facepalm":
        return (
          <>
            <Circle cx="12" cy="12" r="8.5" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Path d="M8 9.5l3 3.5M11 9.5l-3 3.5" stroke={stroke} strokeWidth={1.5} strokeLinecap="round" />
            <Path d="M14.5 6.5c2 .5 3 2.8 2.5 6.5l-1 4h-3.5l1-6.5" fill={fill} stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case "laugh_bounce":
        return (
          <>
            <Circle cx="12" cy="12" r="9" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Path d="M7.5 10l2-1.5L11 10M13 10l1.5-1.5 2 1.5" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <Path d="M7.5 13.5c1 4.2 8 4.2 9 0z" fill={pink} stroke={stroke} strokeWidth={1.4} strokeLinejoin="round" />
          </>
        );
      case "sad_pout":
        return (
          <>
            <Circle cx="12" cy="12" r="9" fill={fill} stroke={stroke} strokeWidth={sw} />
            <Circle cx="8.8" cy="10.2" r="1.5" fill={stroke} />
            <Circle cx="15.2" cy="10.2" r="1.5" fill={stroke} />
            <Path d="M9 16.2c1.2-1.5 4.8-1.5 6 0" stroke={stroke} strokeWidth={sw} strokeLinecap="round" fill="none" />
          </>
        );
      case "flex_muscle":
        return (
          <>
            <Path d="M5 17.5h11.5a3.5 3.5 0 0 0 2-6.4l-2.5-1.6" stroke={stroke} strokeWidth={sw} strokeLinecap="round" fill={fill} />
            <Path d="M5 17.5V11l2.8-5.2a1.8 1.8 0 0 1 3.2.5l1 3.7" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill={fill} />
            <Path d="M9 13.5c1.5-1.4 3.5-1.4 5 0" stroke={amber} strokeWidth={1.5} strokeLinecap="round" fill="none" />
          </>
        );
      case "jump":
        return (
          <>
            <Circle cx="12" cy="5.5" r="2.2" fill={fill} stroke={amber} strokeWidth={sw} />
            <Path d="M7.5 10l4.5-1 4.5 1M12 9v4.5l-3.2 3M12 13.5l3.2 3M6.5 21h11" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </>
        );
      case "backflip":
        return (
          <>
            <Path d="M18.5 12a6.5 6.5 0 1 0-2 4.7" stroke={amber} strokeWidth={sw} strokeLinecap="round" fill="none" />
            <Path d="M18.5 8.5v3.5H15" stroke={amber} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <Circle cx="12" cy="12" r="2.3" fill={fill} stroke={stroke} strokeWidth={sw} />
          </>
        );
      case "frontflip":
        return (
          <>
            <Path d="M5.5 12a6.5 6.5 0 1 1 2 4.7" stroke={amber} strokeWidth={sw} strokeLinecap="round" fill="none" />
            <Path d="M5.5 8.5v3.5H9" stroke={amber} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <Circle cx="12" cy="12" r="2.3" fill={fill} stroke={stroke} strokeWidth={sw} />
          </>
        );
      case "spin_360":
        return (
          <>
            <Path d="M3.5 12c0-2.2 3.8-4 8.5-4s8.5 1.8 8.5 4-3.8 4-8.5 4" stroke={amber} strokeWidth={sw} strokeLinecap="round" fill="none" />
            <Path d="M14.5 13.8L12 16l2.5 2.2" stroke={amber} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <Line x1="12" y1="3.5" x2="12" y2="20.5" stroke={stroke} strokeWidth={1.5} strokeLinecap="round" strokeDasharray="2 2.5" />
          </>
        );
      default:
        return <Circle cx="12" cy="12" r="8" fill={fill} stroke={stroke} strokeWidth={sw} />;
    }
  };

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {renderGlyph()}
    </Svg>
  );
}
