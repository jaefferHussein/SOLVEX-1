import path from "node:path";
import { Document, Font, Page, Path, StyleSheet, Svg, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { LOGO_BOX, LOGO_FILLED, LOGO_LINES } from "./logo";
import type { ReportContent } from "./report";
import { factRows, shownSections, stars } from "./sections";
import { longDate } from "./time";

const dir = path.join(process.cwd(), "assets/fonts");
const family = (name: string, file: string) =>
  Font.register({ family: name, fonts: [400, 700].map((w) => ({ src: path.join(dir, `${file}-${w}-normal.ttf`), fontWeight: w })) });
family("Latin", "noto-sans-latin");
family("LatinExt", "noto-sans-latin-ext");
family("Ethiopic", "noto-sans-ethiopic-ethiopic");
Font.registerHyphenationCallback((word) => [word]);

const ink = "#17292f", muted = "#52666d", line = "#d5dee1", brand = "#0c5468", soft = "#eaf3f6", star = "M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z";
export const styles = StyleSheet.create({
  page: { fontFamily: ["Latin", "Ethiopic", "LatinExt"], fontSize: 10.5, lineHeight: 1.45, color: ink, paddingTop: 44, paddingBottom: 60, paddingHorizontal: 52 },
  band: { backgroundColor: brand, marginTop: -44, marginHorizontal: -52, paddingHorizontal: 52, paddingTop: 20, paddingBottom: 12, marginBottom: 16 },
  sub: { color: "#d3e6ec" },
  title: { fontSize: 16, fontWeight: 700, lineHeight: 1.3 },
  place: { color: muted, marginBottom: 12 },
  facts: { flexDirection: "row", borderTopWidth: 1, borderBottomWidth: 1, borderColor: line, paddingVertical: 7, marginBottom: 12 },
  fact: { flex: 1, paddingRight: 8 },
  small: { fontSize: 9, color: muted },
  value: { fontWeight: 700 },
  summary: { backgroundColor: soft, borderRadius: 5, paddingHorizontal: 14, paddingVertical: 9, marginBottom: 2 },
  heading: { fontSize: 12, fontWeight: 700, color: brand, marginTop: 10, marginBottom: 2 },
  row: { flexDirection: "row", borderBottomWidth: 1, borderColor: line, paddingVertical: 2 },
  label: { width: 220, color: muted },
  footer: { position: "absolute", top: 795, left: 52, right: 52, fontSize: 8.5, lineHeight: 1.2, color: muted, textAlign: "center" },
  draft: { position: "absolute", top: 330, left: 90, fontSize: 120, fontWeight: 700, color: "#e4eaec", transform: "rotate(-30deg)" },
});

const s = styles;

function Body({ k, text }: { k: Parameters<typeof factRows>[0]; text: string }) {
  const rows = factRows(k, text), n = k === "rating" ? stars(text) : 0;
  if (rows) return <View>{rows.map(([l, v]) => <View key={l} style={s.row} wrap={false}><Text style={s.label}>{l}</Text><Text style={[s.value, { flex: 1 }]}>{v}</Text></View>)}</View>;
  if (n) {
    return (
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        {[1, 2, 3, 4, 5].map((i) => <Svg key={i} viewBox="0 0 24 24" style={{ width: 15, height: 15, marginRight: 2 }}><Path d={star} fill={i <= n ? brand : "#d5dee1"} /></Svg>)}
        <Text style={{ marginLeft: 6 }}>{text}</Text>
      </View>
    );
  }
  return <Text>{text}</Text>;
}

export function Band({ sub }: { sub: string }) {
  return (
    <View style={s.band}>
      <Svg viewBox={LOGO_BOX} style={{ width: 112, height: 47, marginBottom: 7 }}>
        {LOGO_FILLED.map((d) => <Path key={d} d={d} fill="#fff" />)}
        {LOGO_LINES.map((d) => <Path key={d} d={d} fill="none" stroke="#fff" strokeWidth={0.85} />)}
      </Svg>
      <Text style={s.sub}>{sub}</Text>
    </View>
  );
}

function ReportPage({ c, draft }: { c: ReportContent; draft: boolean }) {
  const facts = [["Date", longDate(c.date)], ["Visit type", c.visitType]] as const;
  return (
      <Page size="A4" style={s.page}>
        {draft && <Text fixed style={s.draft}>DRAFT</Text>}
        <Band sub="Daily Rollout Report for DHL IROs" />
        <Text style={s.title}>{c.iroName}</Text>
        <Text style={s.place}>{c.location}</Text>
        <View style={s.facts}>{facts.map(([l, v]) => <View key={l} style={s.fact}><Text style={s.small}>{l}</Text><Text style={s.value}>{v}</Text></View>)}</View>
        {shownSections(c.sections).map(([key, title, text]) => key === "summary" ? (
          <View key={key} style={s.summary}><Text style={{ fontWeight: 700, color: brand }}>{title}</Text><Text>{text}</Text></View>
        ) : (
          <View key={key} wrap={text.length > 800}>
            <Text style={s.heading} minPresenceAhead={60}>{title}</Text>
            <Body k={key} text={text} />
          </View>
        ))}
        <Text fixed style={s.footer} render={({ pageNumber, totalPages }) => `${c.iroName}, ${longDate(c.date)}    |    Page ${pageNumber} of ${totalPages}`} />
      </Page>
  );
}

/** One visit, or the whole team's visits in one file. */
export function renderReportPdf(c: ReportContent | ReportContent[], opts: { draft: boolean }): Promise<Buffer> {
  const all = [c].flat();
  const title = all.length === 1 ? `${all[0]!.iroName}, ${longDate(all[0]!.date)}` : "Team rollout report";
  return renderToBuffer(<Document title={title} author="EXM" creator="EXM">{all.map((x, i) => <ReportPage key={i} c={x} draft={opts.draft} />)}</Document>);
}
