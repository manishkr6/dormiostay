import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { tokens as t } from '../theme';

// The hills fade into the page itself, so the banner has no visible edge.
const PAGE = t.colors.surface;
const WALL = '#f6f3fe';
const SHADE = '#e2dcf9';
const LILAC = '#cfc5f5';
const ROOF = '#b9adeb';

/** Hill contours, in the 400 x 200 drawing. Buildings are drawn first, so a hill hides their base. */
const HILLS = {
  backLeft: 'M0 84 C28 82 44 94 74 99 S118 117 150 121 S196 138 212 152 S238 172 250 200 L0 200 Z',
  backRight:
    'M400 72 C374 74 354 92 328 97 C306 101 300 122 276 134 S222 158 196 184 L190 200 L400 200 Z',
  frontLeft: 'M0 136 C26 133 44 146 72 150 S116 160 138 172 S172 190 192 200 L0 200 Z',
  frontRight: 'M400 124 C374 126 356 143 328 149 S282 163 258 176 S226 192 206 200 L400 200 Z',
} as const;

function Pine({ x, y, h }: { x: number; y: number; h: number }) {
  const tier = (top: number, bottom: number, half: number) =>
    `M${x} ${y - h * top} L${x + h * half} ${y - h * bottom} L${x - h * half} ${y - h * bottom} Z`;
  return (
    <G fill={ROOF} opacity={0.85}>
      <Rect x={x - h * 0.03} y={y - h * 0.14} width={h * 0.06} height={h * 0.2} />
      <Path d={tier(1, 0.62, 0.13)} />
      <Path d={tier(0.78, 0.36, 0.2)} />
      <Path d={tier(0.54, 0.1, 0.26)} />
    </G>
  );
}

/** A hillside PG block: front wall, shaded side wall, pitched or flat roof, rows of windows. */
function House({
  x,
  y,
  w,
  floors,
  columns,
  flat = false,
}: {
  x: number;
  /** Eaves height; the wall runs down into the hill. */
  y: number;
  w: number;
  floors: number;
  columns: number;
  flat?: boolean;
}) {
  const floor = 8;
  const side = w * 0.24;
  const front = w - side;
  const step = front / columns;
  return (
    <G>
      <Rect x={x} y={y} width={front} height={floors * floor + 14} fill={WALL} />
      <Rect x={x + front} y={y} width={side} height={floors * floor + 14} fill={SHADE} />
      {flat ? (
        <Rect x={x - 1.5} y={y - 2} width={w + 3} height={2.6} fill={ROOF} />
      ) : (
        <Path
          d={`M${x - 2.5} ${y + 1} L${x + 3.5} ${y - 6.5} L${x + w - 4} ${y - 6.5} L${x + w + 2.5} ${y + 1} Z`}
          fill={ROOF}
        />
      )}
      {Array.from({ length: floors * columns }, (_, i) => (
        <Rect
          key={i}
          x={x + step * (i % columns) + step / 2 - 1.5}
          y={y + 3 + floor * Math.floor(i / columns)}
          width={3}
          height={3.6}
          fill={LILAC}
        />
      ))}
    </G>
  );
}

function Mountains() {
  return (
    <G>
      <Path
        d="M48 124 L72 102 L90 86 L102 94 L112 90 L134 68 L146 75 L158 71 L176 86 L192 70 L204 62 L217 46 L229 58 L238 61 L252 78 L264 86 L282 70 L296 82 L308 87 L330 106 L352 124 Z"
        fill="url(#far)"
      />
      {/* Shaded faces, then the snow on the ridges. */}
      <G fill="#d5cdf6" opacity={0.75}>
        <Path d="M217 46 L204 62 L192 70 L176 86 L190 84 L200 92 L206 78 L212 72 Z" />
        <Path d="M134 68 L112 90 L102 100 L118 97 L126 84 Z" />
        <Path d="M282 70 L264 86 L254 98 L270 95 L277 83 Z" />
        <Path d="M90 86 L72 102 L64 112 L80 106 Z" />
      </G>
      <G fill={PAGE}>
        <Path d="M217 46 L229 58 L238 61 L252 78 L262 92 L250 86 L246 94 L236 78 L233 90 L224 74 L219 84 L213 68 Z" />
        <Path d="M134 68 L146 75 L158 71 L176 86 L184 98 L170 90 L164 98 L156 84 L149 94 L141 82 L135 90 L129 78 Z" />
        <Path d="M282 70 L296 82 L308 87 L322 100 L306 95 L300 102 L292 90 L285 96 L279 80 Z" />
        <Path d="M90 86 L102 94 L110 104 L99 101 L93 107 L88 95 Z" />
      </G>
      <Path
        d="M72 102 L90 86 L102 94 L112 90 L134 68 L146 75 L158 71 L176 86 L192 70 L204 62 L217 46 L229 58 L238 61 L252 78 L264 86 L282 70 L296 82 L308 87 L330 106"
        fill="none"
        stroke={LILAC}
        strokeWidth={0.8}
        strokeLinejoin="round"
      />
    </G>
  );
}

function Monastery() {
  return (
    <G>
      <Rect x={133} y={105} width={34} height={22} fill={WALL} />
      <Rect x={146} y={111} width={8} height={14} fill={LILAC} />
      <Rect x={137.5} y={111} width={4} height={5} fill={LILAC} />
      <Rect x={158.5} y={111} width={4} height={5} fill={LILAC} />
      <Rect x={141} y={91} width={18} height={8} fill={WALL} />
      <Path
        d="M125 104 Q135 103 139 97 L161 97 Q165 103 175 104 Q170 108 163 107.5 L137 107.5 Q130 108 125 104 Z"
        fill={ROOF}
      />
      <Path
        d="M133 90 Q142 89 145 83 L155 83 Q158 89 167 90 Q162 93.5 157 93 L143 93 Q138 93.5 133 90 Z"
        fill={ROOF}
      />
      <Path d="M150 83 L150 76" stroke={ROOF} strokeWidth={1.4} strokeLinecap="round" />
      <Circle cx={150} cy={79.5} r={1.5} fill={ROOF} />
    </G>
  );
}

function Stupa() {
  return (
    <G
      fill={PAGE}
      stroke={ROOF}
      strokeWidth={0.8}
      strokeLinejoin="round"
      transform="translate(-2 -8)"
    >
      <Path d="M190 104 L193 118 L187 118 Z" />
      <Rect x={187} y={117.5} width={6} height={3.5} />
      <Path d="M183 131 Q180.5 121 190 121 Q199.5 121 197 131 Z" />
      <Rect x={181} y={131} width={18} height={3.5} />
      <Rect x={178.5} y={134.5} width={23} height={18} />
    </G>
  );
}

function CableCar() {
  return (
    <G stroke={ROOF} strokeWidth={0.8} fill="none">
      <Path d="M212 152 Q268 130 322 82" />
      {/* Pylon on the far ridge. */}
      <Path d="M322 82 L318 101 M322 82 L326 101 M320.5 89 L324 89 M319.4 95 L325 95 M317 82 L327 82" />
      {[
        [256.5, 130.2],
        [289.4, 108.5],
      ].map(([x = 0, y = 0]) => (
        <G key={x}>
          <Path d={`M${x} ${y} L${x} ${y + 4.5}`} />
          <Rect x={x - 4} y={y + 4.5} width={8} height={7} rx={2} fill={WALL} />
          <Path d={`M${x - 4} ${y + 8.5} L${x + 4} ${y + 8.5} M${x} ${y + 4.5} L${x} ${y + 8.5}`} />
        </G>
      ))}
    </G>
  );
}

/** Drawn in code: a Sikkim hillside under Kanchenjunga. Purely decorative. */
function Skyline() {
  const fade = (id: string, color: string, from: number, to: number) => (
    <LinearGradient id={id} gradientUnits="userSpaceOnUse" x1={0} y1={from} x2={0} y2={to}>
      <Stop offset="0" stopColor={color} />
      <Stop offset="1" stopColor={PAGE} />
    </LinearGradient>
  );
  return (
    <Svg width="100%" height="100%" viewBox="0 0 400 200">
      <Defs>
        {fade('far', '#dcd6f7', 46, 126)}
        {fade('back', '#dcd6f7', 76, 186)}
        {fade('front', LILAC, 128, 198)}
      </Defs>
      <G fill="none" stroke={ROOF} strokeWidth={1.1} strokeLinecap="round">
        <Path d="M243 34 Q247 31 250 35.5 Q254 31.5 259 33.5" />
        <Path d="M262 43 Q265 41 267 44 Q270 41.5 273.5 42.5" />
      </G>
      <Mountains />

      <Pine x={12} y={86} h={19} />
      <Pine x={22} y={88} h={14} />
      <House x={32} y={76} w={27} floors={2} columns={3} />
      <House x={66} y={85} w={24} floors={2} columns={3} />
      <Pine x={102} y={110} h={16} />
      <Pine x={111} y={113} h={12} />
      <House x={340} y={74} w={20} floors={2} columns={2} />
      <House x={365} y={61} w={24} floors={2} columns={3} />
      <Pine x={394} y={75} h={18} />
      <Monastery />
      <Stupa />
      <Path d={HILLS.backLeft} fill="url(#back)" />
      <Path d={HILLS.backRight} fill="url(#back)" />
      <CableCar />

      <Pine x={9} y={138} h={28} />
      <Pine x={21} y={139} h={20} />
      <House x={31} y={117} w={36} floors={3} columns={4} />
      <House x={75} y={131} w={29} floors={2} columns={3} />
      <Pine x={114} y={163} h={24} />
      <Pine x={125} y={167} h={17} />
      <Pine x={274} y={169} h={18} />
      <Pine x={285} y={165} h={25} />
      <House x={296} y={132} w={25} floors={2} columns={3} />
      <House x={325} y={113} w={29} floors={4} columns={3} flat />
      <House x={359} y={106} w={29} floors={3} columns={3} />
      <Pine x={394} y={127} h={26} />
      <Path d={HILLS.frontLeft} fill="url(#front)" />
      <Path d={HILLS.frontRight} fill="url(#front)" />
    </Svg>
  );
}

/** Sign-off at the end of Home. The copy sits above the art, so larger text pushes the art down. */
export function HomeFooterBanner() {
  return (
    <View style={styles.banner}>
      <View style={styles.copy}>
        <Text style={styles.title}>
          From campus{'\n'}
          <Text style={{ color: t.colors.violet }}>to home.</Text>
        </Text>
        <View style={styles.line} />
        <Text style={styles.caption}>Crafted for students in Sikkim</Text>
      </View>
      <View
        testID="home-skyline"
        style={styles.art}
        pointerEvents="none"
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Skyline />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { width: '100%', marginTop: 28, backgroundColor: PAGE },
  copy: { alignItems: 'flex-start', paddingHorizontal: 20 },
  title: { fontFamily: t.fonts.bold, fontSize: 32, lineHeight: 39, color: t.colors.navy },
  line: { width: 44, height: 2, marginTop: 14, marginBottom: 12, backgroundColor: t.colors.violet },
  caption: { fontFamily: t.fonts.body, fontSize: 13, lineHeight: 18, color: t.colors.slate },
  // The drawing keeps empty sky at its top, which gives the copy its room.
  art: { width: '100%', aspectRatio: 2 },
});
