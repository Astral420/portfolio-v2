/**
 * Theme-aware architecture and sequence diagrams for case study pages and cards.
 * Every color maps to the site's CSS custom properties so diagrams adapt
 * cleanly to both light and dark modes with crisp vector scaling.
 */

const v = {
  box: "var(--surface-card)",
  boxStroke: "var(--surface-border-hover)",
  zoneBg: "var(--surface-muted)",
  zoneStroke: "var(--stroke-edge)",
  text: "var(--text-primary)",
  secondary: "var(--text-secondary)",
  muted: "var(--text-muted)",
  faint: "var(--text-faint)",
  accent: "var(--accent)",
  accentText: "var(--accent-strong)",
  arrow: "var(--text-muted)",
  labelBg: "var(--surface-card)",
};

function Zone({
  x,
  y,
  w,
  h,
  label,
  bg = v.zoneBg,
  bgOpacity = 0.55,
  fontSize = 9.5,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  bg?: string;
  bgOpacity?: number;
  fontSize?: number;
}) {
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx="12"
        fill={bg}
        fillOpacity={bgOpacity}
        stroke={v.zoneStroke}
        strokeDasharray="4 4"
      />
      <text
        x={x + 12}
        y={y + 18}
        fontSize={fontSize}
        fontWeight="600"
        letterSpacing="0.08em"
        fill={v.muted}
      >
        {label}
      </text>
    </g>
  );
}

function Box({
  x,
  y,
  w,
  h,
  label,
  sub,
  accent,
  labelSize = 12,
  subSize = 9.8,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  sub?: string;
  accent?: boolean;
  labelSize?: number;
  subSize?: number;
}) {
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx="8"
        fill={accent ? v.accent : v.box}
        fillOpacity={accent ? 0.14 : 1}
        stroke={accent ? v.accent : v.boxStroke}
        strokeOpacity={accent ? 0.78 : 1}
      />
      <text
        x={x + w / 2}
        y={sub ? y + h / 2 - 3.5 : y + h / 2 + 4}
        textAnchor="middle"
        fontSize={labelSize}
        fontWeight="600"
        fill={accent ? v.accentText : v.text}
      >
        {label}
      </text>
      {sub && (
        <text
          x={x + w / 2}
          y={y + h / 2 + 12}
          textAnchor="middle"
          fontSize={subSize}
          fill={v.secondary}
        >
          {sub}
        </text>
      )}
    </g>
  );
}

function EdgeLabel({
  x,
  y,
  text,
  width,
  bg = v.labelBg,
  color = v.secondary,
  fontSize = 9.5,
}: {
  x: number;
  y: number;
  text: string;
  width: number;
  bg?: string;
  color?: string;
  fontSize?: number;
}) {
  const h = 16;
  return (
    <g>
      <rect
        x={x - width / 2}
        y={y - h / 2}
        width={width}
        height={h}
        rx="4"
        fill={bg}
        fillOpacity={0.94}
      />
      <text
        x={x}
        y={y + 3.2}
        textAnchor="middle"
        fontSize={fontSize}
        fontWeight="500"
        fill={color}
      >
        {text}
      </text>
    </g>
  );
}

function ArrowH({
  x1,
  x2,
  y,
  accent,
  dashed,
}: {
  x1: number;
  x2: number;
  y: number;
  accent?: boolean;
  dashed?: boolean;
}) {
  const dir = x2 > x1 ? 1 : -1;
  const stroke = accent ? v.accent : v.arrow;
  return (
    <g>
      <line
        x1={x1}
        y1={y}
        x2={x2 - dir * 6}
        y2={y}
        stroke={stroke}
        strokeWidth={accent ? "1.8" : "1.5"}
        strokeDasharray={dashed ? "4 3" : undefined}
      />
      <path d={`M ${x2} ${y} l ${-dir * 7} -3.5 v 7 z`} fill={stroke} />
    </g>
  );
}

function ArrowV({
  x,
  y1,
  y2,
  accent,
  dashed,
}: {
  x: number;
  y1: number;
  y2: number;
  accent?: boolean;
  dashed?: boolean;
}) {
  const dir = y2 > y1 ? 1 : -1;
  const stroke = accent ? v.accent : v.arrow;
  return (
    <g>
      <line
        x1={x}
        y1={y1}
        x2={x}
        y2={y2 - dir * 6}
        stroke={stroke}
        strokeWidth={accent ? "1.8" : "1.5"}
        strokeDasharray={dashed ? "4 3" : undefined}
      />
      <path d={`M ${x} ${y2} l -3.5 ${-dir * 7} h 7 z`} fill={stroke} />
    </g>
  );
}

function BiArrowH({ x1, x2, y }: { x1: number; x2: number; y: number }) {
  return (
    <g>
      <line x1={x1 + 6} y1={y} x2={x2 - 6} y2={y} stroke={v.arrow} strokeWidth="1.5" />
      <path d={`M ${x1} ${y} l 7 -3.5 v 7 z`} fill={v.arrow} />
      <path d={`M ${x2} ${y} l -7 -3.5 v 7 z`} fill={v.arrow} />
    </g>
  );
}

/* ============================================================
   Sequence diagram primitives
   ============================================================ */

function SeqFrame({
  x,
  y,
  w,
  h,
  kind,
  condition,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: "par" | "alt";
  condition: string;
}) {
  const tabW = 38;
  const tabH = 19;
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx="8"
        fill={kind === "alt" ? v.box : v.zoneBg}
        fillOpacity={kind === "alt" ? 0.65 : 0.45}
        stroke={v.zoneStroke}
        strokeWidth="1"
      />
      <path
        d={`M ${x} ${y + 8} q 0 -8 8 -8 h ${tabW - 8} v ${tabH - 5} l -5 5 h ${-tabW + 5} z`}
        fill={v.zoneBg}
        stroke={v.zoneStroke}
        strokeWidth="1"
      />
      <text
        x={x + tabW / 2 - 1}
        y={y + 13}
        textAnchor="middle"
        fontSize="10"
        fontWeight="700"
        fill={v.text}
      >
        {kind}
      </text>
      <text
        x={x + tabW + 8}
        y={y + 13.5}
        fontSize="10.2"
        fontWeight="600"
        fill={v.secondary}
      >
        {condition}
      </text>
    </g>
  );
}

function SeqMsg({
  x1,
  x2,
  y,
  label,
  dashed,
  accent,
  labelBg = v.box,
}: {
  x1: number;
  x2: number;
  y: number;
  label: string;
  dashed?: boolean;
  accent?: boolean;
  labelBg?: string;
}) {
  const dir = x2 > x1 ? 1 : -1;
  const stroke = accent ? v.accent : v.arrow;
  const midX = (x1 + x2) / 2;
  const approxW = Math.min(Math.abs(x2 - x1) - 14, label.length * 5.25 + 10);
  return (
    <g>
      <line
        x1={x1}
        y1={y}
        x2={x2 - dir * 5}
        y2={y}
        stroke={stroke}
        strokeWidth={accent ? "1.6" : "1.3"}
        strokeDasharray={dashed ? "4 3" : undefined}
      />
      <path d={`M ${x2} ${y} l ${-dir * 6.5} -3.2 v 6.4 z`} fill={stroke} />
      <rect
        x={midX - approxW / 2}
        y={y - 16}
        width={approxW}
        height={13}
        rx="3"
        fill={labelBg}
        fillOpacity={0.92}
      />
      <text
        x={midX}
        y={y - 6.5}
        textAnchor="middle"
        fontSize="9.8"
        fontWeight={accent ? "600" : "500"}
        fill={accent ? v.accentText : v.text}
      >
        {label}
      </text>
    </g>
  );
}

function SeqSelfMsg({
  x,
  y,
  label,
}: {
  x: number;
  y: number;
  label: string;
}) {
  const loopW = 28;
  const loopH = 14;
  return (
    <g>
      <path
        d={`M ${x} ${y} H ${x + loopW} V ${y + loopH} H ${x + 5}`}
        fill="none"
        stroke={v.arrow}
        strokeWidth="1.3"
      />
      <path d={`M ${x} ${y + loopH} l 6.5 -3.2 v 6.4 z`} fill={v.arrow} />
      <text
        x={x + loopW + 8}
        y={y + loopH / 2 + 3.5}
        fontSize="9.8"
        fontWeight="500"
        fill={v.text}
      >
        {label}
      </text>
    </g>
  );
}

/* ============================================================
   Project diagrams
   ============================================================ */

export function KnockSenseDiagram() {
  return (
    <svg
      viewBox="0 0 680 184"
      className="w-full h-auto"
      role="img"
      aria-label="KnockSense IoT architecture diagram"
    >
      <Zone x={6} y={10} w={204} h={164} label="HARDWARE / EDGE" />
      <Box x={22} y={38} w={172} h={46} label="ESP32 + RFID" sub="Arduino firmware" accent />
      <ArrowV x={108} y1={84} y2={112} />
      <Box x={22} y={114} w={172} h={46} label="LittleFS Web UI" sub="React + TailwindCSS" />

      <Zone x={238} y={10} w={204} h={164} label="CLOUD" />
      <Box x={254} y={38} w={172} h={46} label="Firebase RTDB" sub="real-time state sync" accent />
      <ArrowV x={340} y1={114} y2={86} />
      <Box x={254} y={114} w={172} h={46} label="Cloud Scheduler" sub="GCP cron jobs" />

      <Zone x={470} y={10} w={204} h={164} label="CLIENTS" />
      <Box x={486} y={38} w={172} h={46} label="Flutter App" sub="Dart mobile client" />
      <ArrowV x={572} y1={84} y2={112} />
      <Box x={486} y={114} w={172} h={46} label="Faculty & Admin" sub="attendance + schedules" />

      <BiArrowH x1={196} x2={252} y={61} />
      <BiArrowH x1={428} x2={484} y={61} />
    </svg>
  );
}

export function CardFlowDiagram() {
  return (
    <svg
      viewBox="0 0 680 184"
      className="w-full h-auto"
      role="img"
      aria-label="CardFlow asynchronous pipeline diagram"
    >
      <Zone x={6} y={10} w={138} h={164} label="CLIENT" />
      <Box x={18} y={38} w={114} h={46} label="React + TS" sub="Vercel" />

      <Zone x={164} y={10} w={332} h={164} label="API & ASYNC PIPELINE" />
      <Box x={180} y={38} w={298} h={46} label="FastAPI" sub="auth · batch ingest · review endpoints" />
      <ArrowV x={232} y1={84} y2={112} />
      <Box x={180} y={114} w={104} h={46} label="Redis" sub="task broker" />
      <ArrowH x1={284} x2={308} y={137} />
      <Box x={310} y={114} w={168} h={46} label="Celery Workers" sub="OpenCV · rotate · dedupe" accent />

      <Zone x={516} y={10} w={158} h={164} label="DATA & STORAGE" />
      <Box x={528} y={38} w={134} h={46} label="PostgreSQL" sub="SQLAlchemy" />
      <Box x={528} y={114} w={134} h={46} label="Cloudflare R2" sub="raw + crops" />

      <ArrowH x1={134} x2={178} y={61} />
      <ArrowH x1={480} x2={526} y={61} />
      <ArrowH x1={480} x2={526} y={137} />
    </svg>
  );
}

export function JobSwipeDiagram() {
  return (
    <svg
      viewBox="0 0 680 184"
      className="w-full h-auto"
      role="img"
      aria-label="JobSwipe architecture diagram"
    >
      <Zone x={6} y={10} w={138} h={164} label="MOBILE" />
      <Box x={18} y={38} w={114} h={46} label="React Native" sub="Expo · TypeScript" />

      <Zone x={164} y={10} w={322} h={164} label="LARAVEL BACKEND · EC2" />
      <Box x={180} y={38} w={146} h={46} label="Laravel API" sub="auth + matching" />
      <ArrowH x1={326} x2={352} y={61} />
      <Box x={354} y={38} w={116} h={46} label="Redis" sub="cache + queues" />
      <ArrowV x={253} y1={84} y2={112} />
      <Box x={180} y={114} w={132} h={46} label="Horizon" sub="queue monitor" />
      <ArrowV x={412} y1={84} y2={112} />
      <Box x={338} y={114} w={132} h={46} label="Reverb" sub="WebSockets" accent />

      <Zone x={506} y={10} w={168} h={164} label="DATA & MEDIA" />
      <Box x={520} y={34} w={140} h={36} label="PostgreSQL" sub="core records" />
      <Box x={520} y={80} w={140} h={36} label="MongoDB" sub="profiles + content" />
      <Box x={520} y={126} w={140} h={36} label="Cloudflare R2" sub="media storage" />

      <BiArrowH x1={134} x2={178} y={61} />
      <ArrowH x1={486} x2={506} y={98} />
    </svg>
  );
}

export function RyzenHvArchitectureDiagram() {
  return (
    <svg
      viewBox="0 0 940 416"
      className="w-full h-auto"
      role="img"
      aria-label="RyzenHV native Docker Desktop integration architecture diagram"
    >
      {/* Phase 1: Install time */}
      <Zone x={10} y={10} w={920} h={96} label="INSTALL TIME — HYPERKIT PREPARATION" />
      <Box x={34} y={42} w={256} h={48} label="Docker HyperKit" sub="original binary" />
      <ArrowH x1={290} x2={340} y={66} />
      <Box x={342} y={42} w={256} h={48} label="rhv-hkpatch" sub="Mach-O pattern patch" />
      <ArrowH x1={598} x2={648} y={66} />
      <Box x={650} y={42} w={256} h={48} label="Patched copy" sub="ad-hoc re-signed" />

      {/* Phase 2: Runtime host */}
      <Zone x={10} y={140} w={920} h={264} label="MACOS HOST — RUNTIME" bgOpacity={0.35} />

      {/* User space */}
      <Zone x={24} y={166} w={574} h={224} label="USER SPACE" bg={v.box} bgOpacity={0.45} />
      <Box x={38} y={194} w={144} h={48} label="Docker Desktop" sub="Intel build 4.97.0" labelSize={11.5} />
      <ArrowV x={110} y1={242} y2={260} />
      <Box x={38} y={262} w={144} h={44} label="com.docker.backend" labelSize={11} />
      <ArrowV x={110} y1={306} y2={324} />
      <Box x={38} y={326} w={144} h={44} label="HyperKit wrapper" labelSize={11.5} />

      {/* Wrapper -> HyperKit orthogonal path */}
      <path
        d="M 182 348 H 199 V 218 H 210"
        fill="none"
        stroke={v.arrow}
        strokeWidth="1.5"
      />
      <path d="M 216 218 l -7 -3.5 v 7 z" fill={v.arrow} />

      <Box x={214} y={194} w={130} h={48} label="HyperKit" sub="patched copy" labelSize={11.5} />
      <ArrowV x={279} y1={242} y2={290} dashed />
      <EdgeLabel x={279} y={266} text="runs guest VM" width={78} bg={v.zoneBg} />
      <Box x={214} y={292} w={130} h={48} label="Linux VM guest" sub="Docker Engine" labelSize={11.5} />

      <ArrowH x1={344} x2={442} y={218} accent />
      <EdgeLabel x={393} y={204} text="calls public API" width={82} bg={v.zoneBg} color={v.accentText} fontSize={9.2} />
      <Box
        x={444}
        y={194}
        w={142}
        h={48}
        label="Hypervisor.framework"
        sub="user-space API"
        labelSize={10.8}
        accent
      />

      {/* macOS kernel */}
      <Zone x={616} y={166} w={148} h={224} label="MACOS KERNEL" bg={v.box} bgOpacity={0.45} />
      <Box x={628} y={194} w={124} h={48} label="XNU hypervisor" sub="interface" labelSize={11} />
      <ArrowV x={690} y1={242} y2={290} />
      <Box x={628} y={292} w={124} h={48} label="RyzenHV.kext" sub="native provider" labelSize={11.5} accent />

      {/* Hardware */}
      <Zone x={782} y={166} w={134} h={224} label="HARDWARE" bg={v.box} bgOpacity={0.45} />
      <Box x={792} y={292} w={114} h={48} label="AMD Ryzen CPU" sub="AMD SVM" labelSize={11} />

      {/* Cross-zone runtime arrows */}
      <ArrowH x1={584} x2={626} y={218} />
      <ArrowH x1={752} x2={790} y={316} />

      {/* Cross-phase dashed launch arrow */}
      <path
        d="M 778 90 V 122 H 279 V 188"
        fill="none"
        stroke={v.arrow}
        strokeWidth="1.5"
        strokeDasharray="4 3"
      />
      <path d="M 279 194 l -3.5 -7 h 7 z" fill={v.arrow} />
      <EdgeLabel x={528} y={122} text="patched copy is launched" width={136} bg={v.labelBg} />
    </svg>
  );
}

/**
 * Compact stacked architecture diagram sized for small portrait/square bento tiles
 * where the full 940×416 landscape architecture diagram would shrink too much.
 */
export function RyzenHvCompactDiagram() {
  return (
    <svg
      viewBox="0 0 320 264"
      className="w-full h-auto"
      role="img"
      aria-label="RyzenHV Docker Desktop architecture overview"
    >
      {/* Install time */}
      <Zone x={6} y={6} w={308} h={74} label="INSTALL TIME" fontSize={9} />
      <Box x={16} y={32} w={84} h={38} label="HyperKit" sub="original" labelSize={10.5} subSize={8.5} />
      <ArrowH x1={100} x2={116} y={51} />
      <Box x={118} y={32} w={84} h={38} label="rhv-hkpatch" sub="Mach-O" labelSize={10.2} subSize={8.5} />
      <ArrowH x1={202} x2={218} y={51} />
      <Box x={220} y={32} w={84} h={38} label="Signed copy" sub="ad-hoc" labelSize={10.5} subSize={8.5} />

      {/* Runtime arrow */}
      <path
        d="M 262 70 V 88 H 233 V 118"
        fill="none"
        stroke={v.arrow}
        strokeWidth="1.3"
        strokeDasharray="3.5 2.5"
      />
      <path d="M 233 122 l -3 -6 h 6 z" fill={v.arrow} />

      {/* Runtime */}
      <Zone x={6} y={96} w={308} h={162} label="MACOS HOST · RUNTIME" fontSize={9} bgOpacity={0.4} />
      <Box x={16} y={122} w={132} h={36} label="Docker Desktop" sub="Intel 4.97.0" labelSize={10.5} subSize={8.5} />
      <ArrowH x1={148} x2={170} y={140} />
      <Box x={172} y={122} w={132} h={36} label="HyperKit" sub="patched copy" labelSize={10.5} subSize={8.5} />

      <ArrowV x={238} y1={158} y2={172} accent />
      <Box
        x={16}
        y={173}
        w={288}
        h={30}
        label="Apple Hypervisor.framework · XNU"
        labelSize={10.5}
        accent
      />
      <ArrowV x={160} y1={203} y2={216} accent />

      <Box x={16} y={217} w={140} h={32} label="RyzenHV.kext" labelSize={10.5} accent />
      <ArrowH x1={156} x2={176} y={233} />
      <Box x={178} y={217} w={126} h={32} label="AMD Ryzen SVM" labelSize={10.5} />
    </svg>
  );
}

const SEQ_LIFELINES = [
  { x: 64, w: 94, label: "HyperKit" },
  { x: 196, w: 112, label: "vCPU thread 0" },
  { x: 328, w: 112, label: "vCPU thread 1" },
  { x: 496, w: 162, label: "RyzenHV kernel ext." },
  { x: 716, w: 122, label: "vCPU slot table" },
] as const;

export function RyzenHvVcpuSequenceDiagram() {
  const [h, t1, t2, k, s] = SEQ_LIFELINES;
  const lineTop = 52;
  const lineBottom = 924;

  return (
    <svg
      viewBox="0 0 804 980"
      className="w-full h-auto"
      role="img"
      aria-label="Sequence diagram of HyperKit requesting virtual CPU slots and RyzenHV validating and returning matching slots"
    >
      {/* Lifelines behind frames and messages */}
      {SEQ_LIFELINES.map((ll) => (
        <line
          key={ll.label}
          x1={ll.x}
          y1={lineTop}
          x2={ll.x}
          y2={lineBottom}
          stroke={v.zoneStroke}
          strokeWidth="1.2"
          strokeDasharray="4 4"
        />
      ))}

      {/* Frames */}
      <SeqFrame x={20} y={66} w={364} h={74} kind="par" condition="[Concurrent vCPU creation]" />
      <SeqFrame x={144} y={152} w={424} h={74} kind="par" condition="[Each thread requests its slot]" />
      <SeqFrame x={464} y={238} w={296} h={134} kind="par" condition="[Read caller-provided hints]" />
      <SeqFrame x={448} y={384} w={336} h={476} kind="par" condition="[Validate and assign]" />

      {/* Alt block 1: thread 0 */}
      <SeqFrame x={464} y={436} w={304} h={188} kind="alt" condition="[Hint valid and slot free]" />
      <line x1={464} y1={512} x2={768} y2={512} stroke={v.zoneStroke} strokeWidth="1" strokeDasharray="4 3" />
      <text x={474} y={525} fontSize="9.2" fontWeight="600" fill={v.muted}>
        [Hint unclear, out of range, or occupied]
      </text>

      {/* Alt block 2: thread 1 */}
      <SeqFrame x={464} y={660} w={304} h={188} kind="alt" condition="[Hint valid and slot free]" />
      <line x1={464} y1={736} x2={768} y2={736} stroke={v.zoneStroke} strokeWidth="1" strokeDasharray="4 3" />
      <text x={474} y={749} fontSize="9.2" fontWeight="600" fill={v.muted}>
        [Hint unclear, out of range, or occupied]
      </text>

      {/* Participant headers */}
      {SEQ_LIFELINES.map((ll) => (
        <Box
          key={ll.label}
          x={ll.x - ll.w / 2}
          y={12}
          w={ll.w}
          h={40}
          label={ll.label}
          labelSize={11.5}
          accent={ll.label === "RyzenHV kernel ext."}
        />
      ))}

      {/* Messages 1-2 */}
      <SeqMsg x1={h.x} x2={t1.x} y={102} label={'1. Start "vcpu:0"'} labelBg={v.zoneBg} />
      <SeqMsg x1={h.x} x2={t2.x} y={128} label={'2. Start "vcpu:1"'} labelBg={v.zoneBg} />

      {/* Messages 3-4 */}
      <SeqMsg x1={t1.x} x2={k.x} y={188} label="3. hv_vcpu_create()" labelBg={v.zoneBg} />
      <SeqMsg x1={t2.x} x2={k.x} y={214} label="4. hv_vcpu_create()" labelBg={v.zoneBg} />

      {/* Messages 5-8 (self-calls on kernel ext.) */}
      <SeqSelfMsg x={k.x} y={266} label="5. copyin caller stack window" />
      <SeqSelfMsg x={k.x} y={292} label={'6. Parse "vcpu:0" hint'} />
      <SeqSelfMsg x={k.x} y={318} label="7. copyin caller stack window" />
      <SeqSelfMsg x={k.x} y={344} label={'8. Parse "vcpu:1" hint'} />

      {/* Messages 9-15 (slot 0 validation + assignment) */}
      <SeqMsg x1={k.x} x2={s.x} y={424} label="9. Check slot 0: in range & free?" labelBg={v.zoneBg} />
      <SeqMsg x1={s.x} x2={k.x} y={474} label="10. Slot 0 available" dashed accent />
      <SeqMsg x1={k.x} x2={s.x} y={499} label="11. Assign slot 0 to thread 0" accent />
      <SeqMsg x1={s.x} x2={k.x} y={547} label="12. Hint unusable" dashed />
      <SeqMsg x1={k.x} x2={s.x} y={570} label="13. Find next free slot (fallback)" />
      <SeqMsg x1={s.x} x2={k.x} y={593} label="14. Return next free slot" dashed />
      <SeqMsg x1={k.x} x2={s.x} y={615} label="15. Assign fallback to thread 0" />

      {/* Messages 16-22 (slot 1 validation + assignment) */}
      <SeqMsg x1={k.x} x2={s.x} y={648} label="16. Check slot 1: in range & free?" labelBg={v.zoneBg} />
      <SeqMsg x1={s.x} x2={k.x} y={698} label="17. Slot 1 available" dashed accent />
      <SeqMsg x1={k.x} x2={s.x} y={723} label="18. Assign slot 1 to thread 1" accent />
      <SeqMsg x1={s.x} x2={k.x} y={771} label="19. Hint unusable" dashed />
      <SeqMsg x1={k.x} x2={s.x} y={794} label="20. Find next free slot (fallback)" />
      <SeqMsg x1={s.x} x2={k.x} y={817} label="21. Return next free slot" dashed />
      <SeqMsg x1={k.x} x2={s.x} y={839} label="22. Assign fallback to thread 1" />

      {/* Messages 23-24 (returns) */}
      <SeqMsg x1={k.x} x2={t1.x} y={886} label="23. Return allocated vCPU ID" dashed accent />
      <SeqMsg x1={k.x} x2={t2.x} y={912} label="24. Return allocated vCPU ID" dashed accent />

      {/* Summary note */}
      <rect
        x={102}
        y={936}
        width={600}
        height={32}
        rx="8"
        fill={v.zoneBg}
        stroke={v.zoneStroke}
      />
      <text
        x={402}
        y={956}
        textAnchor="middle"
        fontSize="10.8"
        fontWeight="500"
        fill={v.secondary}
      >
        HyperKit receives the allocated slot IDs (PR #16 — open, unmerged).
      </text>
    </svg>
  );
}

/* ============================================================
   Portfolio v2 diagrams
   ============================================================ */

export function PortfolioV2ArchitectureDiagram() {
  return (
    <svg
      viewBox="0 0 940 390"
      className="w-full h-auto"
      role="img"
      aria-label="Portfolio v2 full-stack architecture connecting Next.js BFF routes, Go Chi backend, SQLite WAL storage, and external APIs"
    >
      {/* Column 1: Browser */}
      <Zone x={10} y={14} w={156} h={362} label="BROWSER" />
      <Box x={22} y={70} w={132} h={46} label="Bento UI" sub="motion · themes" labelSize={11.5} subSize={9} />
      <Box x={22} y={194} w={132} h={46} label="EventSource" sub="SSE + catch-up" labelSize={11.5} subSize={9} />
      <Box x={22} y={305} w={132} h={46} label="Case Studies" sub="inline SVG · audio" labelSize={11.2} subSize={9} />

      {/* Column 2: Next.js BFF */}
      <Zone x={190} y={14} w={160} h={362} label="NEXT.JS 16 · BFF" />
      <Box x={202} y={70} w={136} h={46} label="JSON Proxy" sub="body cap · status pass" labelSize={11.2} subSize={8.8} />
      <Box x={202} y={194} w={136} h={46} label="SSE Proxy" sub="stream · abort sync" labelSize={11.2} subSize={8.8} />
      <Box x={202} y={305} w={136} h={46} label="App Router SSG" sub="RSC · static pages" labelSize={10.8} subSize={8.8} />

      {/* Column 3: Go API */}
      <Zone x={374} y={14} w={372} h={362} label="GO BACKEND · CHI (:8080)" bgOpacity={0.35} />

      {/* Sub-zone 1: 25s JSON routes */}
      <Zone x={400} y={42} w={332} h={110} label="25S HANDLER TIMEOUT" bg={v.box} bgOpacity={0.45} fontSize={9} />
      <Box x={412} y={70} w={96} h={46} label="/messages" sub="GET · POST" labelSize={10.6} subSize={8.8} />
      <Box x={518} y={70} w={96} h={46} label="/music/*" sub="OAuth · sync" labelSize={10.6} subSize={8.8} />
      <Box x={624} y={70} w={96} h={46} label="/contributions" sub="TTL + SF" labelSize={9.8} subSize={8.8} />
      <text x={566} y={137} textAnchor="middle" fontSize="9.2" fontWeight="500" fill={v.muted}>
        RateLimiter · MaxBytesReader · strict JSON
      </text>

      {/* Sub-zone 2: SSE streams */}
      <Zone x={400} y={166} w={332} h={96} label="NO TIMEOUT · SSE STREAMS" bg={v.box} bgOpacity={0.45} fontSize={9} />
      <Box x={412} y={194} w={148} h={46} label="/messages/stream" sub="fan-out · 25s keepalive" labelSize={10.4} subSize={8.6} accent />
      <Box x={572} y={194} w={148} h={46} label="/music/now-playing" sub="demand poller · npGen" labelSize={10.2} subSize={8.6} accent />
      <text x={566} y={253} textAnchor="middle" fontSize="9.2" fontWeight="500" fill={v.muted}>
        SSEGuard (max 100) · SetWriteDeadline(5s)
      </text>

      {/* Sub-zone 3: Storage & sync */}
      <Zone x={400} y={276} w={332} h={88} label="STORAGE & SYNC" bg={v.box} bgOpacity={0.45} fontSize={9} />
      <Box x={412} y={305} w={142} h={46} label="SQLite (WAL)" sub="sqlc · single conn · no CGO" labelSize={10.6} subSize={8.5} accent />
      <Box x={578} y={305} w={142} h={46} label="Sync Worker" sub="2m tick · preview backfill" labelSize={10.6} subSize={8.5} />
      <ArrowH x1={578} x2={556} y={328} />

      {/* Column 4: External APIs */}
      <Zone x={770} y={14} w={160} h={362} label="EXTERNAL APIS" />
      <Box x={782} y={70} w={136} h={46} label="GitHub GraphQL" sub="contributions" labelSize={10.6} subSize={8.8} />
      <Box x={782} y={194} w={136} h={46} label="Spotify Web API" sub="OAuth2 · playback" labelSize={10.6} subSize={8.8} />
      <Box x={782} y={305} w={136} h={46} label="Deezer API" sub="ISRC · 30s previews" labelSize={10.6} subSize={8.8} />

      {/* Browser <-> Next.js BFF */}
      <ArrowH x1={154} x2={200} y={93} />
      <BiArrowH x1={154} x2={202} y={217} />
      <ArrowH x1={202} x2={156} y={328} dashed />

      {/* Next.js BFF <-> Go API */}
      <ArrowH x1={338} x2={398} y={93} />
      <BiArrowH x1={338} x2={400} y={217} />

      {/* Go API -> External APIs */}
      <ArrowH x1={720} x2={780} y={93} />
      <ArrowH x1={720} x2={780} y={217} accent />
      <ArrowH x1={720} x2={780} y={328} />
      {/* Sync worker also polls Spotify recently-played */}
      <path
        d="M 720 314 H 754 V 231 H 774"
        fill="none"
        stroke={v.arrow}
        strokeWidth="1.4"
        strokeDasharray="4 3"
      />
      <path d="M 780 231 l -7 -3.5 v 7 z" fill={v.arrow} />
    </svg>
  );
}

const NP_SEQ_LIFELINES = [
  { x: 84, w: 104, label: "Browser" },
  { x: 276, w: 138, label: "Spotify Handler" },
  { x: 480, w: 120, label: "SQLite (sqlc)" },
  { x: 666, w: 134, label: "Spotify / Deezer" },
] as const;

export function PortfolioV2NowPlayingSequenceDiagram() {
  const [browser, handler, db, ext] = NP_SEQ_LIFELINES;
  const lineTop = 52;
  const lineBottom = 486;

  return (
    <svg
      viewBox="0 0 760 540"
      className="w-full h-auto"
      role="img"
      aria-label="Sequence diagram of demand-driven Spotify now-playing SSE polling and async Deezer preview resolution"
    >
      {/* Lifelines */}
      {NP_SEQ_LIFELINES.map((ll) => (
        <line
          key={ll.label}
          x1={ll.x}
          y1={lineTop}
          x2={ll.x}
          y2={lineBottom}
          stroke={v.zoneStroke}
          strokeWidth="1.2"
          strokeDasharray="4 4"
        />
      ))}

      {/* Alt frame for preview resolution */}
      <SeqFrame x={20} y={236} w={720} h={176} kind="alt" condition="[Preview missing or expired]" />

      {/* Participant headers */}
      {NP_SEQ_LIFELINES.map((ll) => (
        <Box
          key={ll.label}
          x={ll.x - ll.w / 2}
          y={12}
          w={ll.w}
          h={40}
          label={ll.label}
          labelSize={11.5}
          accent={ll.label === "Spotify Handler"}
        />
      ))}

      <SeqMsg x1={browser.x} x2={handler.x} y={88} label="1. GET /music/now-playing" />
      <SeqSelfMsg x={handler.x} y={108} label="2. SSEGuard.Acquire() · spawn poller if first sub" />
      <SeqMsg x1={handler.x} x2={ext.x} y={158} label="3. Poll currently-playing (10s)" />
      <SeqMsg x1={ext.x} x2={handler.x} y={188} label="4. Track changed (id, ISRC)" dashed />
      <SeqMsg x1={handler.x} x2={db.x} y={218} label="5. GetTrack() [outside npMu]" />

      {/* Inside alt block */}
      <SeqMsg x1={handler.x} x2={browser.x} y={272} label="6. now-playing (metadata)" dashed accent labelBg={v.box} />
      <SeqMsg x1={handler.x} x2={ext.x} y={304} label="7. async Deezer PreviewURL(ISRC)" labelBg={v.box} />
      <SeqMsg x1={ext.x} x2={handler.x} y={334} label="8. signed URL (hdnea=exp=...)" dashed labelBg={v.box} />
      <SeqMsg x1={handler.x} x2={db.x} y={364} label="9. SetPreview(url, exp - 60s)" labelBg={v.box} />
      <SeqMsg x1={handler.x} x2={browser.x} y={396} label="10. push preview if npGen ok" dashed accent labelBg={v.box} />

      {/* Teardown */}
      <SeqMsg x1={browser.x} x2={handler.x} y={444} label="11. Last client disconnects" dashed />
      <SeqSelfMsg x={handler.x} y={462} label="12. cancel poller + in-flight preview lookup" />

      {/* Summary note */}
      <rect x={80} y={498} width={600} height={30} rx="8" fill={v.zoneBg} stroke={v.zoneStroke} />
      <text x={380} y={517} textAnchor="middle" fontSize="10.4" fontWeight="500" fill={v.secondary}>
        Stale preview lookups from skipped tracks are dropped by the npGen generation counter.
      </text>
    </svg>
  );
}

/* ============================================================
   Registry & helpers
   ============================================================ */

const DIAGRAM_MAP: Record<string, () => React.JSX.Element> = {
  "portfolio-v2": PortfolioV2ArchitectureDiagram,
  knocksense: KnockSenseDiagram,
  cardflow: CardFlowDiagram,
  jobswipe: JobSwipeDiagram,
};

const HERO_DIAGRAM_MAP: Record<
  string,
  { full: () => React.JSX.Element; compact?: () => React.JSX.Element }
> = {
  "ryzenhv-docker-reliability": {
    full: RyzenHvArchitectureDiagram,
    compact: RyzenHvCompactDiagram,
  },
};

const ILLUSTRATION_DIAGRAM_MAP = {
  vcpuSequence: RyzenHvVcpuSequenceDiagram,
  nowPlayingSequence: PortfolioV2NowPlayingSequenceDiagram,
} as const;

export type IllustrationDiagramName = keyof typeof ILLUSTRATION_DIAGRAM_MAP;

export function hasProjectDiagram(slug: string): boolean {
  return Boolean(DIAGRAM_MAP[slug]);
}

export function ProjectDiagram({ slug }: { slug: string }) {
  const Diagram = DIAGRAM_MAP[slug];
  if (!Diagram) return null;
  return <Diagram />;
}

export function hasHeroDiagram(slug: string): boolean {
  return Boolean(HERO_DIAGRAM_MAP[slug]);
}

export function ProjectHeroDiagram({
  slug,
  variant = "full",
}: {
  slug: string;
  variant?: "full" | "compact";
}) {
  const entry = HERO_DIAGRAM_MAP[slug];
  if (!entry) return null;
  const Diagram = variant === "compact" && entry.compact ? entry.compact : entry.full;
  return (
    <div className="project-svg-diagram">
      <Diagram />
    </div>
  );
}

export function IllustrationDiagram({
  name,
  label,
}: {
  name: IllustrationDiagramName;
  label?: string;
}) {
  const Diagram = ILLUSTRATION_DIAGRAM_MAP[name];
  if (!Diagram) return null;
  return (
    <div className="project-svg-diagram" aria-label={label}>
      <Diagram />
    </div>
  );
}
