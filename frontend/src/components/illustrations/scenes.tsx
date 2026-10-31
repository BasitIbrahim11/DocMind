import { Dot, Lines, Orb, Scene, Shadow, Sheet, Spark, Tile } from "./primitives";

/** One composition per section; none is reused. All are decorative SVG, 360 × 250. */
type P = { className?: string };

/** Ask & Reason: an AI orb reading document pages, with chat bubbles and a reasoning chain. */
export function AskArt({ className }: P) {
  return (
    <Scene className={className}>
      <Shadow cx={190} cy={230} rx={128} />
      <Sheet x={34} y={52} w={120} h={150} rot={-9}><rect x={50} y={72} width={52} height={8} rx={4} fill="url(#ia-violet)" /><Lines x={50} y={94} w={88} rows={6} /></Sheet>
      <Sheet x={92} y={70} w={128} h={148} rot={5}><rect x={108} y={90} width={60} height={8} rx={4} fill="url(#ia-blue)" /><rect x={108} y={110} width={92} height={7} rx={3.5} fill="#dcd2ff" /><Lines x={108} y={126} w={92} rows={5} /></Sheet>
      <ellipse cx={254} cy={100} rx={62} ry={19} fill="none" stroke="#c3b3ff" strokeWidth="2" strokeDasharray="3 7" transform="rotate(-18 254 100)" />
      <Orb cx={254} cy={98} r={42} />
      <Spark x={226} y={62} s={9} fill="#c8b8ff" /><Spark x={308} y={60} s={7} fill="#9cc3ff" /><Spark x={300} y={150} s={6} fill="#c8b8ff" />
      <g filter="url(#ia-lift)"><path d="M196 154h108a16 16 0 0 1 16 16v4a16 16 0 0 1-16 16h-72l-14 14 2-14h-24a16 16 0 0 1-16-16v-4a16 16 0 0 1 16-16z" fill="#fff" stroke="#d7ddf7" /></g>
      <Dot cx={236} cy={172} r={4} fill="#8b6cf0" /><Dot cx={252} cy={172} r={4} fill="#a78bfa" /><Dot cx={268} cy={172} r={4} fill="#c4b5fd" />
      <rect x={46} y={168} width={104} height={36} rx={14} fill="url(#ia-violet)" filter="url(#ia-lift)" /><rect x={54} y={176} width={70} height={5} rx={2.5} fill="#fff" opacity=".85" /><rect x={54} y={188} width={48} height={5} rx={2.5} fill="#fff" opacity=".6" />
    </Scene>
  );
}

/** Visual Intelligence: an image, a chart, a table and a donut floating together. */
export function VisualArt({ className }: P) {
  return (
    <Scene className={className}>
      <Shadow cx={190} cy={232} rx={130} />
      <Sheet x={30} y={44} w={142} h={108} rot={-5}>
        <rect x={42} y={56} width={118} height={66} rx={9} fill="url(#ia-sky)" /><circle cx={136} cy={72} r={9} fill="#ffe3a3" />
        <path d="M42 122l32-34 22 22 18-16 46 40z" fill="url(#ia-cyan)" /><path d="M42 122l22-20 26 20z" fill="url(#ia-teal)" opacity=".8" /><Lines x={44} y={132} w={90} rows={1} />
      </Sheet>
      <Sheet x={152} y={90} w={150} h={122} rot={4}>
        {[34, 54, 40, 70, 56].map((h, i) => <rect key={i} x={170 + i * 24} y={192 - h} width={16} height={h} rx={6} fill={["url(#ia-blue)", "url(#ia-violet)", "url(#ia-cyan)", "url(#ia-blue)", "url(#ia-teal)"][i]} />)}
        <path d="M172 164l24-16 24 8 24-26 24 12" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" opacity=".9" />
        <rect x={168} y={196} width={118} height={3} rx={1.5} fill="#d7ddf7" />
      </Sheet>
      <Sheet x={236} y={26} w={100} h={78} rot={-3}>
        <rect x={246} y={36} width={80} height={14} rx={5} fill="url(#ia-teal)" />
        {[0, 1, 2].map((r) => <g key={r}><rect x={246} y={56 + r * 14} width={22} height={7} rx={3.5} fill="#cfd6f6" /><rect x={274} y={56 + r * 14} width={22} height={7} rx={3.5} fill="#dfe4fb" /><rect x={302} y={56 + r * 14} width={24} height={7} rx={3.5} fill="#cfd6f6" /></g>)}
      </Sheet>
      <g transform="rotate(-90 74 196)"><circle cx={74} cy={196} r={24} fill="#fff" filter="url(#ia-lift)" /><circle cx={74} cy={196} r={18} fill="none" stroke="#8b6cf0" strokeWidth="10" strokeDasharray="52 200" /><circle cx={74} cy={196} r={18} fill="none" stroke="#4fd1c5" strokeWidth="10" strokeDasharray="34 200" strokeDashoffset="-52" /><circle cx={74} cy={196} r={18} fill="none" stroke="#7fb2ff" strokeWidth="10" strokeDasharray="27 200" strokeDashoffset="-86" /></g>
      <Spark x={196} y={52} s={8} fill="#9cc3ff" /><Spark x={338} y={150} s={7} fill="#a7f5e6" /><Spark x={24} y={150} s={6} fill="#c3b3ff" />
    </Scene>
  );
}

/** Extract: a document turning into a structured JSON card and a data table. */
export function ExtractArt({ className }: P) {
  return (
    <Scene className={className}>
      <Shadow cx={190} cy={232} rx={130} />
      <Sheet x={22} y={56} w={112} h={146} rot={-6}>
        <rect x={36} y={72} width={50} height={8} rx={4} fill="url(#ia-teal)" /><Lines x={36} y={92} w={80} rows={3} />
        <rect x={34} y={122} width={76} height={9} rx={4.5} fill="#bff5ea" /><Lines x={36} y={140} w={80} rows={2} /><rect x={34} y={162} width={52} height={9} rx={4.5} fill="#c9e2ff" />
      </Sheet>
      <path d="M128 112c30-26 40 24 76-4" stroke="#4fd1c5" strokeWidth="3" fill="none" strokeLinecap="round" strokeDasharray="2 8" />
      <path d="M198 100l12 7-13 7" stroke="#4fd1c5" strokeWidth="3.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Tile x={150} y={146} w={30} h={22} fill="url(#ia-cyan)" r={7} rot={-8}><rect x={156} y={154} width={14} height={4} rx={2} fill="#fff" opacity=".9" /></Tile>
      <Sheet x={206} y={34} w={132} h={116} rot={3} fill="url(#ia-paper)">
        <text x={218} y={72} fontSize="34" fontWeight="800" fill="#b7a4ff" fontFamily="ui-monospace,Menlo,monospace">{"{"}</text>
        <text x={312} y={140} fontSize="34" fontWeight="800" fill="#b7a4ff" fontFamily="ui-monospace,Menlo,monospace">{"}"}</text>
        {[0, 1, 2, 3].map((r) => <g key={r}><rect x={240} y={56 + r * 20} width={28} height={9} rx={4.5} fill={["url(#ia-teal)", "url(#ia-blue)", "url(#ia-violet)", "url(#ia-cyan)"][r]} /><rect x={274} y={56 + r * 20} width={[40, 30, 46, 24][r]} height={9} rx={4.5} fill="#cfd6f6" /></g>)}
      </Sheet>
      <Sheet x={222} y={164} w={114} h={62} rot={-2}>
        <rect x={232} y={174} width={94} height={12} rx={5} fill="url(#ia-teal)" />
        {[0, 1].map((r) => <g key={r}><rect x={232} y={192 + r * 14} width={26} height={7} rx={3.5} fill="#cfd6f6" /><rect x={264} y={192 + r * 14} width={26} height={7} rx={3.5} fill="#dfe4fb" /><rect x={296} y={192 + r * 14} width={28} height={7} rx={3.5} fill="#cfd6f6" /></g>)}
      </Sheet>
      <Orb cx={188} cy={196} r={14} fill="url(#ia-orb-teal)" /><Spark x={176} y={60} s={8} fill="#a7f5e6" /><Spark x={346} y={18} s={6} fill="#c3b3ff" />
    </Scene>
  );
}

/** Compare: two documents with highlighted differences and a comparison badge between them. */
export function CompareArt({ className }: P) {
  return (
    <Scene className={className}>
      <Shadow cx={180} cy={232} rx={134} />
      <path d="M142 118c18-26 58-26 76 0M142 148c18 26 58 26 76 0" stroke="#b9c9ff" strokeWidth="2.5" fill="none" strokeDasharray="3 7" strokeLinecap="round" />
      <Sheet x={26} y={50} w={116} h={152} rot={-7}>
        <rect x={40} y={66} width={40} height={8} rx={4} fill="url(#ia-violet)" /><Lines x={40} y={86} w={84} rows={7} gap={13} />
        <rect x={38} y={111} width={90} height={9} rx={4.5} fill="#ffc9d9" /><rect x={38} y={150} width={70} height={9} rx={4.5} fill="#bff0d6" />
      </Sheet>
      <Sheet x={218} y={50} w={116} h={152} rot={7}>
        <rect x={232} y={66} width={40} height={8} rx={4} fill="url(#ia-blue)" /><Lines x={232} y={86} w={84} rows={7} gap={13} />
        <rect x={230} y={111} width={90} height={9} rx={4.5} fill="#ffc9d9" /><rect x={230} y={150} width={78} height={9} rx={4.5} fill="#bff0d6" />
      </Sheet>
      <Orb cx={180} cy={133} r={29} fill="url(#ia-orb-blue)" />
      <path d="M166 129h26m-7-7l7 7-7 7M194 141h-26m7-7l-7 7 7 7" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Tile x={44} y={20} w={26} h={26} fill="url(#ia-violet)" r={9} rot={-8}><text x={57} y={39} fontSize="15" fontWeight="800" fill="#fff" textAnchor="middle">A</text></Tile>
      <Tile x={292} y={20} w={26} h={26} fill="url(#ia-blue)" r={9} rot={8}><text x={305} y={39} fontSize="15" fontWeight="800" fill="#fff" textAnchor="middle">B</text></Tile>
      <Tile x={150} y={196} w={28} h={24} fill="url(#ia-mint)" r={8} rot={-6}><text x={164} y={214} fontSize="16" fontWeight="800" fill="#1f9d6b" textAnchor="middle">=</text></Tile>
      <Tile x={188} y={198} w={28} h={24} fill="url(#ia-lav)" r={8} rot={6}><text x={202} y={216} fontSize="16" fontWeight="800" fill="#7c5cf0" textAnchor="middle">≠</text></Tile>
      <Spark x={180} y={50} s={8} fill="#c3b3ff" />
    </Scene>
  );
}

/** Verify Claims: a document, a magnifier on a highlighted line, evidence pins and a validating shield. */
export function VerifyArt({ className }: P) {
  const pin = (x: number, y: number, fill: string) => (
    <g filter="url(#ia-lift)"><path d={`M${x} ${y + 22}c-9-10-13-16-13-22a13 13 0 0 1 26 0c0 6-4 12-13 22z`} fill={fill} /><circle cx={x} cy={y} r={5} fill="#fff" /></g>
  );
  return (
    <Scene className={className}>
      <Shadow cx={190} cy={232} rx={128} />
      <Sheet x={46} y={36} w={156} h={176} rot={-3}>
        <rect x={62} y={54} width={56} height={8} rx={4} fill="url(#ia-teal)" /><Lines x={62} y={74} w={110} rows={3} gap={13} />
        <rect x={60} y={116} width={118} height={10} rx={5} fill="#bff0d6" /><circle cx={190} cy={121} r={10} fill="url(#ia-mint)" /><path d="M185 121l4 4 7-8" stroke="#1f9d6b" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <Lines x={62} y={140} w={110} rows={2} gap={13} /><rect x={60} y={170} width={96} height={10} rx={5} fill="#ffc9d9" />
      </Sheet>
      {pin(78, 34, "#4fd1c5")}{pin(168, 24, "#8b6cf0")}
      <g filter="url(#ia-lift)"><circle cx={170} cy={128} r={30} fill="#fff" fillOpacity=".35" stroke="url(#ia-violet)" strokeWidth="7" /><path d="M192 150l26 28" stroke="#8b6cf0" strokeWidth="10" strokeLinecap="round" /></g>
      <path d="M150 112a26 26 0 0 1 22-10" stroke="#fff" strokeWidth="4" strokeLinecap="round" fill="none" opacity=".9" />
      <g filter="url(#ia-lift)"><path d="M272 62l54 18v40c0 34-22 54-54 68-32-14-54-34-54-68V80z" fill="url(#ia-teal)" /><path d="M272 62l54 18v40c0 34-22 54-54 68z" fill="#fff" opacity=".16" /></g>
      <path d="M248 124l17 17 32-36" stroke="#fff" strokeWidth="9" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <Spark x={330} y={46} s={8} fill="#a7f5e6" /><Spark x={226} y={40} s={6} fill="#c3b3ff" /><Spark x={338} y={176} s={6} fill="#9cc3ff" />
    </Scene>
  );
}

/** Insights: an analytics dashboard card with KPIs and a trend line, an AI orb and a key-finding note. */
export function InsightsArt({ className }: P) {
  return (
    <Scene className={className}>
      <Shadow cx={180} cy={232} rx={134} />
      <Sheet x={30} y={46} w={226} h={158} rot={-3}>
        <rect x={46} y={62} width={64} height={8} rx={4} fill="#cfd6f6" />
        {["url(#ia-violet)", "url(#ia-teal)", "url(#ia-blue)"].map((f, i) => <Tile key={i} x={46 + i * 70} y={80} w={60} h={36} fill={f} r={10}><rect x={54 + i * 70} y={90} width={26} height={6} rx={3} fill="#fff" opacity=".9" /><rect x={54 + i * 70} y={101} width={40} height={7} rx={3.5} fill="#fff" opacity=".6" /></Tile>)}
        <path d="M48 186l32-28 28 14 36-34 32 18 40-38v68z" fill="url(#ia-lav)" opacity=".7" />
        <path d="M48 186l32-28 28 14 36-34 32 18 40-38" stroke="#7c5cf0" strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        {[[80, 158], [108, 172], [144, 138], [176, 156], [216, 118]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={4.5} fill="#fff" stroke="#7c5cf0" strokeWidth="2.5" />)}
      </Sheet>
      <Orb cx={290} cy={86} r={36} /><Spark x={258} y={50} s={9} fill="#c8b8ff" /><Spark x={332} y={44} s={7} fill="#9cc3ff" />
      <Sheet x={246} y={140} w={96} h={60} rot={4}><rect x={258} y={152} width={14} height={14} rx={4} fill="url(#ia-mint)" /><path d="M261 160l3 3 5-6" stroke="#1f9d6b" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /><Lines x={278} y={154} w={52} rows={1} /><Lines x={258} y={176} w={70} rows={2} gap={10} /></Sheet>
      <Tile x={252} y={108} w={34} h={24} fill="url(#ia-mint)" r={9} rot={-6}><path d="M260 124l7-7 6 5 6-8" stroke="#1f9d6b" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" /></Tile>
    </Scene>
  );
}

/** Document Library: a folder of documents with floating file-format tiles. */
export function LibraryArt({ className }: P) {
  const chip = (x: number, y: number, rot: number, fill: string, label: string) => (
    <Tile x={x} y={y} w={52} h={52} fill={fill} r={14} rot={rot}><text x={x + 26} y={y + 31} fontSize="14" fontWeight="800" fill="#fff" textAnchor="middle">{label}</text></Tile>
  );
  return (
    <Scene className={className}>
      <Shadow cx={170} cy={232} rx={128} />
      <g filter="url(#ia-lift)"><path d="M44 88a14 14 0 0 1 14-14h50l14 16h96a14 14 0 0 1 14 14v94a14 14 0 0 1-14 14H58a14 14 0 0 1-14-14z" fill="url(#ia-violet)" /></g>
      <Sheet x={62} y={58} w={96} h={118} rot={-7}><Lines x={74} y={74} w={64} rows={4} /></Sheet>
      <Sheet x={104} y={50} w={104} h={124} rot={4}><rect x={118} y={66} width={44} height={8} rx={4} fill="url(#ia-blue)" /><Lines x={118} y={86} w={72} rows={4} /></Sheet>
      <path d="M44 124a14 14 0 0 1 14-14h166a14 14 0 0 1 14 14v70a14 14 0 0 1-14 14H58a14 14 0 0 1-14-14z" fill="url(#ia-lav)" stroke="#fff" strokeOpacity=".7" filter="url(#ia-lift)" />
      <rect x={48} y={114} width={186} height={26} rx={12} fill="#fff" opacity=".4" /><rect x={62} y={168} width={70} height={8} rx={4} fill="#fff" opacity=".85" /><rect x={62} y={184} width={46} height={6} rx={3} fill="#fff" opacity=".6" />
      {chip(250, 44, 8, "url(#ia-blue)", "PDF")}{chip(290, 112, -7, "url(#ia-teal)", "PNG")}{chip(238, 150, 6, "url(#ia-violet)", "TIFF")}
      <Spark x={296} y={56} s={7} fill="#c3b3ff" /><Spark x={28} y={60} s={7} fill="#9cc3ff" />
    </Scene>
  );
}

/** Timeline: dated events on a winding path, each with a date card, tied to the documents they came from. */
export function TimelineArt({ className }: P) {
  const pts: [number, number, string][] = [[34, 176, "url(#ia-orb-blue)"], [112, 128, "url(#ia-orb)"], [188, 166, "url(#ia-orb-teal)"], [262, 108, "url(#ia-orb-blue)"], [330, 140, "url(#ia-orb)"]];
  const cards: [number, number, string][] = [[84, 44, "url(#ia-violet)"], [236, 30, "url(#ia-blue)"], [158, 178, "url(#ia-teal)"]];
  return (
    <Scene className={className}>
      <Shadow cx={184} cy={236} rx={140} />
      <polyline points={pts.map(([x, y]) => `${x},${y + 6}`).join(" ")} fill="none" stroke="#4b57b8" strokeOpacity=".16" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" filter="url(#ia-blur)" />
      <polyline points={pts.map(([x, y]) => `${x},${y}`).join(" ")} fill="none" stroke="url(#ia-blue)" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <polyline points={pts.map(([x, y]) => `${x},${y - 2}`).join(" ")} fill="none" stroke="#fff" strokeOpacity=".4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      {cards.map(([x, y, f], i) => {
        const node = pts[[1, 3, 2][i]];
        const below = y > node[1];
        return (
          <g key={i}>
            <path d={below ? `M${x + 30} ${y}L${node[0]} ${node[1] + 12}` : `M${x + 30} ${y + 68}L${node[0]} ${node[1] - 12}`} stroke="#b9c3f2" strokeWidth="2" strokeDasharray="3 5" strokeLinecap="round" />
            <Sheet x={x} y={y} w={62} h={62} r={12} rot={i % 2 ? 4 : -4}><rect x={x + 1} y={y + 1} width={60} height={20} rx={11} fill={f} /><text x={x + 31} y={y + 15.5} fontSize="10" fontWeight="800" fill="#fff" textAnchor="middle">{["MAR", "JUN", "NOV"][i]}</text><text x={x + 31} y={y + 46} fontSize="21" fontWeight="800" fill="#4b57b8" textAnchor="middle">{[3, 15, 20][i]}</text></Sheet>
          </g>
        );
      })}
      {pts.map(([x, y, f], i) => <Orb key={i} cx={x} cy={y} r={i === 1 || i === 3 ? 13 : 10} fill={f} />)}
      <Tile x={296} y={44} w={36} h={44} fill="url(#ia-lav)" r={9} rot={6}><Lines x={303} y={54} w={20} rows={3} gap={8} h={3.5} color="#fff" /></Tile>
      <Spark x={30} y={80} s={7} fill="#c3b3ff" /><Spark x={338} y={206} s={6} fill="#9cc3ff" />
    </Scene>
  );
}
