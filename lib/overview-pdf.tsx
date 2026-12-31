import { Document, Page, Path, Rect, Svg, Text, View, renderToBuffer, Line } from "@react-pdf/renderer";
import { axisTop, compact, num, SERIES, type Bucket, type Overview } from "./overview";
import { Band, styles as s } from "./pdf";
import { longDate, today } from "./time";

const CHART = "#0080a4", W = 491, H = 96, LEFT = 40;
export const overviewFileName = () => `${today()}_Overall-report.pdf`;

function Chart({ title, unit, of, buckets, k }: { title: string; unit: string; of: string; buckets: Bucket[]; k: (typeof SERIES)[number][0] }) {
  const max = Math.max(...buckets.map((b) => b[k])), top = axisTop(max), peak = max > 0 ? buckets.findIndex((b) => b[k] === max) : -1;
  const slot = (W - LEFT) / buckets.length, w = Math.min(24, slot - 2), every = Math.ceil(buckets.length / 6);
  const y = (v: number) => H - (v / top) * (H - 14);
  return (
    <View wrap={false} style={{ marginTop: 12 }}>
      <Text style={{ ...s.heading, marginTop: 0 }}>{title} per {unit}</Text>
      <View style={{ height: H + 16, position: "relative" }}>
        <Svg viewBox={`0 0 ${W} ${H + 1}`} style={{ width: W, height: H + 1 }}>
          {[0, top / 2, top].map((t) => <Line key={t} x1={LEFT} x2={W} y1={y(t)} y2={y(t)} stroke="#d5dee1" strokeWidth={0.7} />)}
          {buckets.map((b, i) => {
            const v = b[k], x = LEFT + i * slot + (slot - w) / 2, t = Math.min(y(v), H - 2), r = Math.min(3, w / 2, H - t);
            return v > 0 ? <Path key={b.full} fill={CHART} d={`M${x} ${H}V${t + r}Q${x} ${t} ${x + r} ${t}H${x + w - r}Q${x + w} ${t} ${x + w} ${t + r}V${H}z`} /> : <Rect key={b.full} x={x} y={H} width={0} height={0} />;
          })}
        </Svg>
        {[0, top / 2, top].map((t) => <Text key={t} style={{ ...s.small, position: "absolute", left: 0, width: LEFT - 6, textAlign: "right", top: y(t) - 7 }}>{compact(t)}</Text>)}
        {peak >= 0 && <Text style={{ fontSize: 9, fontWeight: 700, position: "absolute", width: 140, top: y(max) - 14, left: Math.max(LEFT, Math.min(W - 140, LEFT + peak * slot + slot / 2 - 70)), textAlign: LEFT + peak * slot + slot / 2 - 70 < LEFT ? "left" : LEFT + peak * slot + slot / 2 + 70 > W ? "right" : "center" }}>{num(max)} {of}</Text>}
        {buckets.map((b, i) => (i % every === 0 && (buckets.length - i > every / 2 || buckets.length <= 6) ? <Text key={b.full} style={{ ...s.small, position: "absolute", top: H + 2, width: 60, textAlign: "center", left: Math.min(W - 60, Math.max(0, LEFT + i * slot + slot / 2 - 30)) }}>{b.label}</Text> : null))}
      </View>
    </View>
  );
}

export function renderOverviewPdf(o: Overview): Promise<Buffer> {
  const totals = [["Transaction value", `${num(o.amount)} birr`], ["Transactions", num(o.transactions)], ["IROs visited", String(o.iros)], ["Using Afropay", o.using.known ? `${o.using.yes} of ${o.using.known}` : "Not known"], ["Average rating", o.rating === null ? "Not known" : `${o.rating.toFixed(1)} of 5`]];
  const cols = [150, 45, 80, 95, 45, 76];
  const cell = (i: number) => ({ width: cols[i], textAlign: (i ? "right" : "left") as "right" | "left" });
  return renderToBuffer(
    <Document title="Overall rollout report" author="EXM" creator="EXM">
      <Page size="A4" style={s.page}>
        <Band sub="Overall Rollout Report for DHL IROs" />
        <Text style={s.title}>Overall report</Text>
        <Text style={s.place}>{o.range}</Text>
        <View style={s.facts}>{totals.map(([l, v]) => <View key={l} style={s.fact}><Text style={s.small}>{l}</Text><Text style={s.value}>{v}</Text></View>)}</View>
        {SERIES.map(([k, title, of]) => <Chart key={k} k={k} title={title} of={of} unit={o.unit} buckets={o.buckets} />)}
        <Text style={{ ...s.heading, marginTop: 16 }} minPresenceAhead={60}>Every IRO</Text>
        <View style={s.row}>{["IRO", "Visits", "Transactions", "Value (birr)", "Rating", "Last visit"].map((h, i) => <Text key={h} style={{ ...s.small, ...cell(i) }}>{h}</Text>)}</View>
        {o.byIro.map((i) => <View key={i.id} style={s.row} wrap={false}>{[i.name, num(i.visits), i.transactions === null ? "-" : num(i.transactions), i.amount === null ? "-" : num(i.amount), i.rating === null ? "-" : i.rating.toFixed(1), i.last.split("-").reverse().join("/")].map((c, n) => <Text key={n} style={{ ...cell(n), fontWeight: n ? 400 : 700 }}>{c}</Text>)}</View>)}
        <Text fixed style={s.footer} render={({ pageNumber, totalPages }) => `Overall report, ${longDate(today())}    |    Page ${pageNumber} of ${totalPages}`} />
      </Page>
    </Document>,
  );
}
